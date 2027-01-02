/**
 * A small backend that lives in the browser, so the site can be shown from one
 * link. It keeps the rules that change what people see. The real rules are in
 * backend/ and nothing here is a source of truth. TypeScript compares every
 * answer with the same schema.d.ts as the site, so a change there shows here.
 */
import type { components } from '../src/schema';
import { inArabic, inEnglish, mariam, others, seif, type Input, type Picture } from './people';
import { termsVersion } from '../src/operator';
import texts from 'virtual:consent-texts';

type Schemas = components['schemas'];
type Plain<T> = Omit<T, '$schema'>;
type Player = Plain<Schemas['Player']>;
type Invitation = Plain<Schemas['Invitation']>;
type Details = Plain<Schemas['InvitationDetails']>;
type Lang = 'ar' | 'en';

const day = 86_400_000;
/** How long the reviewer takes here. On the real site it is a person. */
const review = 5_000;
/** No network has 019, so nobody's phone rings. */
const officialPhone = '+201900000001';
const club = { id: 'club', name: 'نادي المثال', official_phone: officialPhone };
const adultAge = 18;

interface User {
  id: string;
  name: string;
  phone: string;
  coach?: boolean;
  /** A coach's club and role, in their own words. */
  club?: string;
  title?: string;
  /** When the reviewer gets to a new coach, who sees no player until then. */
  due?: number;
  /** Under 18, with an account of their own. */
  player?: Account;
  /** A player of 18 or over, who signed up with this date of birth. */
  adult?: string;
}
interface Account {
  state: 'waiting' | 'open';
  birth_date: string;
  guardian_phone: string;
  guardian?: string;
  relation: Schemas['PlayerAccount']['relation'];
  token: string;
  asked: string;
  agreed_until: string;
  can_correct: boolean;
}
interface Video extends Plain<Schemas['Video']> {
  /** When the reviewer gets to it. */
  due?: number;
}
interface Kept extends Omit<Player, 'adult' | 'shown_to' | 'social_shown' | 'photos' | 'videos' | 'consents'> {
  /** Whoever decides: the guardian, or an adult player. */
  owner: string;
  /** The player's own account. */
  self?: string;
  due?: number;
  consents: Schemas['Consent'][];
  videos: Video[];
  photos: (Schemas['OwnPhoto'] & { due?: number })[];
}
interface Sent {
  id: string;
  coach: string;
  /** As they were, because the coach may erase the account. */
  from: { coach: string; club: string };
  need: string;
  player: string;
  details: Details;
  state: Invitation['state'];
  revision: number;
  share: boolean;
  end_reason: string;
  ended_by?: Invitation['ended_by'];
  updated_at: string;
}
/** What the family reads when a coach presses "interested". `player` is for the guardian. */
export interface Interest {
  coach: string;
  club: string;
  player?: string;
  girl: boolean;
}
interface Data {
  ids: number;
  users: User[];
  players: Kept[];
  needs: (Plain<Schemas['Need']> & { coach: string })[];
  responses: Record<string, Schemas['Response']>;
  invitations: Sent[];
  notices: (Schemas['Notification'] & { to: string; interest?: Interest })[];
  /** Coach and player, once each. */
  interests: string[];
  reports: (Plain<Schemas['MyReport']> & { by: string })[];
  blocks: (Plain<Schemas['Block']> & { by: string; coach: string; club: string })[];
}

/** Something that reaches a person outside the page, such as a WhatsApp message. */
export interface Message {
  to: { user?: string; token?: string };
  kind: 'guardian_asked' | 'account_opened' | 'card_to_decide' | 'published' | 'photo' | 'video' | 'invited' | 'changed' | 'accepted' | 'declined' | 'cancelled' | 'refused' | 'coach_opened' | 'interested';
  name: string;
  path: string;
  /** The player answers for themselves. */
  adult?: boolean;
  girl?: boolean;
  /** Under 18 with an account of their own, so two people were notified. */
  both?: boolean;
}

class Refused extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}
const notFound = () => new Refused(404, 'not_found');

const now = (after = 0) => new Date(Date.now() + after).toISOString();
const cairoDay = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Africa/Cairo' });
const today = () => cairoDay.format(new Date());
function ageOf(birth: string) {
  const t = today();
  return Number(t.slice(0, 4)) - Number(birth.slice(0, 4)) - (t.slice(5) < birth.slice(5) ? 1 : 0);
}
const born = (age: number) => {
  const d = new Date(Date.now() - 100 * day);
  return `${d.getUTCFullYear() - age}-${d.toISOString().slice(5, 7)}-15`;
};
/** The same time of day in Cairo, whatever the clock of the device says. */
function inDays(n: number, hour: number) {
  const noon = new Date(`${cairoDay.format(new Date(Date.now() + n * day))}T12:00Z`);
  const shown = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Cairo' }).format(noon));
  return new Date(noon.getTime() + (hour - shown) * 3_600_000).toISOString();
}
/** As long and as plain as the real ones, which the guardian's page checks. */
const secret = () => Array.from(crypto.getRandomValues(new Uint8Array(43)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');

export const seeded = { coach: 'u-coach', guardian: 'u-guardian', player: 'u-player', adult: 'u-adult', mariam: 'p-mariam', invitation: 'i-first', request: 'u-waiting' };

function start(): Data {
  const data: Data = { ids: 0, users: [], players: [], needs: [], responses: {}, invitations: [], notices: [], interests: [], reports: [], blocks: [] };
  const agreed = (kind: string): Schemas['Consent'] => ({
    kind,
    version: texts.find((t) => t.kind === kind)!.version,
    language: 'ar',
    granted_at: now(-10 * day),
    expires_at: now(170 * day),
    withdrawn_at: null,
  });
  const add = (id: string, person: typeof mariam, owner: string, self?: string) => {
    const moments: Schemas['Moment'][] = [
      { kind: 'with_ball', at_ms: 1_000 },
      { kind: 'shooting', at_ms: 5_200 },
      { kind: 'without_ball', at_ms: 9_000 },
    ];
    data.players.push({
      ...person.card,
      id,
      owner,
      self,
      birth_date: born(person.age),
      height_measured_on: cairoDay.format(new Date(Date.now() - 20 * day)),
      consents: [agreed(person.age >= adultAge ? 'show_own_profile' : 'show_profile'), agreed('ask_previous_club')],
      videos: Array.from({ length: person.clips }, (_, i) => ({
        id: `${id}-v${i}`,
        duration_ms: 12_000,
        jersey: '٧ برتقالي',
        moments: i ? moments.slice(1) : moments,
        recorded_on: cairoDay.format(new Date(Date.now() - 30 * day)),
        setting: i ? 'training' : 'match',
        status: 'approved' as const,
      })),
      photos: person.picture ? [{ id: `${id}-f`, status: 'approved', photo: { small: `picture:${person.picture}`, large: `picture:${person.picture}` } }] : [],
      no_marketing: false,
      own_account: !!self,
      review_note: '',
      revision: 1,
      status: 'published',
      synthetic: true,
    });
  };
  others.forEach((p, i) => {
    const phone = `+2019000001${String(i).padStart(2, '0')}`;
    data.users.push({ id: `u-family${i}`, name: p.age >= adultAge ? p.card.first_name : 'ولي أمر', phone, ...(p.age >= adultAge && { adult: born(p.age) }) });
    add(`p-${i}`, p, `u-family${i}`);
  });
  const account = (birth_date: string, guardian_phone: string, more: Partial<Account>): Account => ({
    state: 'open',
    birth_date,
    guardian_phone,
    relation: 'mother',
    token: secret(),
    asked: now(-2 * 3_600_000),
    agreed_until: now(350 * day),
    can_correct: true,
    ...more,
  });
  data.users.push(
    { id: seeded.coach, name: 'كابتن طارق', phone: '+201900000002', coach: true },
    { id: seeded.guardian, name: 'هالة', phone: '+201900000005' },
    { id: seeded.player, name: 'مريم', phone: '+201900000006', player: account(born(14), '+201900000005', { guardian: seeded.guardian }) },
    { id: seeded.adult, name: 'سيف', phone: '+201900000007', adult: born(seif.age) },
    { id: seeded.request, name: 'ياسين', phone: '+201900000008', player: account(born(13), '+201900000009', { state: 'waiting' }) },
  );
  add('p-seif', seif, seeded.adult);
  add(seeded.mariam, mariam, seeded.guardian, seeded.player);
  data.needs.push(
    { id: 'n-first', coach: seeded.coach, club_id: club.id, category: 'girls', position: 'point_guard', min_age: 12, max_age: 15, min_height_cm: 155, note: '', open: true, created_at: now(-day), reply_by: now(2 * day) },
  );
  data.invitations.push({
    id: seeded.invitation,
    coach: seeded.coach,
    from: { coach: 'كابتن طارق', club: club.name },
    need: 'n-first',
    player: seeded.mariam,
    details: { starts_at: inDays(5, 18), venue: 'الصالة المغطاة، بوابة ٢', handover: 'منى، إدارية السلة', cost_note: 'مفيش' },
    state: 'awaiting_guardian',
    revision: 1,
    share: false,
    end_reason: '',
    updated_at: now(-3_600_000),
  });
  for (const to of [seeded.guardian, seeded.player])
    data.notices.push({ id: `t-${to}`, to, kind: 'invitation_received', created_at: now(-3_600_000), invitation_id: seeded.invitation, player_id: seeded.mariam, read: false });
  return data;
}

/** An older form knows one second position. The list wins where both are sent. */
function otherPositions(b: Input, old?: Kept) {
  const list = b.other_positions ?? (b.second_position ? [b.second_position] : (old?.other_positions ?? [])),
    other_positions = list.filter((x) => x !== b.position);
  return { other_positions, second_position: other_positions[0], social: (b.social ?? old?.social ?? []).filter((s) => s.handle) };
}

type Ask = { method: string; path: string; query: URLSearchParams; body: unknown; lang: Lang };

export class Backend {
  data: Data;
  /** Photos and clips chosen here. They stay in this browser and go when the page closes. */
  private media = new Map<string, string>();
  constructor(
    saved: string | null,
    private pictures: Record<Picture, string>,
    private clip: string,
    private tell: (m: Message) => void,
    private clipOf: (video: string) => Promise<Blob | undefined>,
  ) {
    try {
      this.data = saved ? (JSON.parse(saved) as Data) : start();
    } catch {
      this.data = start();
    }
    // Loading the page again loses the chosen files, so what showed them goes too.
    for (const p of this.data.players) {
      p.photos = p.photos.filter((f) => f.photo?.small.startsWith('picture:'));
      p.videos = p.videos.filter((v) => v.id.startsWith('p-'));
    }
  }

  /**
   * Somebody from the start, with their card, as they were if they were erased or the yes was
   * withdrawn. The list of people and the tour always need them. `ask`: and with an invitation to answer.
   */
  restore(user: string, ask = false) {
    const d = this.data,
      fresh = start();
    if (user === seeded.player) user = seeded.guardian;
    for (const u of fresh.users)
      if ((u.id === user || (user === seeded.guardian && u.id === seeded.player)) && !this.user(u.id)) d.users.push(u);
    for (const p of fresh.players.filter((p) => p.owner === user)) {
      const old = d.players.find((x) => x.id === p.id);
      if (old && (old.status === 'in_review' || this.visible(old))) continue;
      if (old) this.erase(old);
      d.players.push(p);
      this.keepNews(fresh, p.id);
    }
    if (user === seeded.coach) for (const n of fresh.needs) if (!d.needs.some((x) => x.id === n.id)) d.needs.push(n);
    if (!ask) return;
    this.restore(seeded.coach);
    d.blocks = d.blocks.filter((b) => b.by !== seeded.guardian);
    if (d.invitations.some((i) => i.player === seeded.mariam && i.state === 'awaiting_guardian' && i.id === seeded.invitation)) return;
    d.invitations = d.invitations.filter((i) => i.id !== seeded.invitation && !(i.player === seeded.mariam && this.live(i)));
    this.keepNews(fresh, seeded.mariam);
  }
  /** The first invitation of this player, and the notices about it. */
  private keepNews(fresh: Data, player: string) {
    const of = (x: { invitation_id?: string | null }) => x.invitation_id !== seeded.invitation;
    if (player !== seeded.mariam || this.data.invitations.some((i) => i.id === seeded.invitation)) return;
    this.data.invitations.push(...fresh.invitations);
    this.data.notices = [...fresh.notices, ...this.data.notices.filter(of)];
  }
  /** Whether the link of a guardian's message still asks something. */
  asks = (token: string) => this.data.users.some((u) => u.player?.state === 'waiting' && u.player.token === token);

  reset() {
    this.data = start();
    this.media.clear();
  }

  user = (id: string | undefined) => this.data.users.find((u) => u.id === id);
  /** The request that waits for a guardian: the newest one. */
  request = () => this.data.users.findLast((u) => u.player?.state === 'waiting');

  /** The tour needs somebody who waits, also after everybody was answered. */
  askAgain() {
    const old = this.request();
    if (old) return old.player!.token;
    const name = 'ياسين',
      n = ++this.data.ids;
    const player: Account = {
      state: 'waiting',
      birth_date: born(13),
      guardian_phone: `+2019000002${String(n % 100).padStart(2, '0')}`,
      relation: 'other',
      token: secret(),
      asked: now(),
      agreed_until: now(365 * day),
      can_correct: true,
    };
    this.data.users.push({ id: `u${n}`, name, phone: `+2019000003${String(n % 100).padStart(2, '0')}`, player });
    return player.token;
  }

  private id = (kind: string) => `${kind}${++this.data.ids}`;
  private player(id: string) {
    const p = this.data.players.find((x) => x.id === id);
    if (!p) throw notFound();
    return p;
  }

  /** What the reviewer had time for since the last request. Returns whether anything changed. */
  tick() {
    let changed = false;
    const past = (x: { due?: number }) => !!x.due && x.due <= Date.now();
    for (const u of this.data.users.filter(past)) {
      u.due = undefined;
      u.coach = true;
      this.notify([u.id], 'cards_opened');
      this.tell({ to: { user: u.id }, kind: 'coach_opened', name: u.name, path: '/cards' });
      changed = true;
    }
    for (const p of this.data.players) {
      const family = [p.owner, p.self];
      const path = `/players/${p.id}`;
      if (past(p)) {
        p.due = undefined;
        if (p.status === 'in_review') {
          p.status = 'published';
          this.notify(family, 'player_published', { player: p.id });
          this.tell({ to: { user: p.owner }, kind: 'published', name: p.first_name, path });
        }
        changed = true;
      }
      for (const v of p.videos.filter(past)) {
        v.due = undefined;
        v.status = 'approved';
        this.notify(family, 'video_approved', { player: p.id });
        this.tell({ to: { user: p.self ?? p.owner }, kind: 'video', name: p.first_name, path });
        changed = true;
      }
      for (const f of p.photos.filter(past)) {
        f.due = undefined;
        f.status = 'approved';
        p.photos = [f];
        this.notify(family, 'photo_approved', { player: p.id });
        this.tell({ to: { user: p.self ?? p.owner }, kind: 'photo', name: p.first_name, path });
        changed = true;
      }
    }
    return changed;
  }

  private notify(to: (string | undefined)[], kind: string, about: { player?: string; invitation?: string; interest?: Interest } = {}) {
    for (const user of new Set(to))
      if (user)
        this.data.notices.unshift({ id: this.id('t'), to: user, kind, created_at: now(), invitation_id: about.invitation ?? null, player_id: about.player ?? null, read: false, ...(about.interest && { interest: about.interest }) });
  }
  private clubOf = (coach: string) => this.user(coach)?.club ?? club.name;

  // --- What each side may see

  private yes = (p: Kept, kind: string) => p.consents.some((c) => c.kind === kind && !c.withdrawn_at && Date.parse(c.expires_at) > Date.now());
  private adult = (p: Kept) => ageOf(p.birth_date) >= adultAge;
  private visible = (p: Kept) => p.status === 'published' && this.yes(p, this.adult(p) ? 'show_own_profile' : 'show_profile');
  private blocked = (p: Kept, viewer: string) => this.data.blocks.some((b) => b.by === p.owner && (b.coach === viewer || (b.who === 'club' && !!this.user(viewer)?.coach && b.club === this.clubOf(viewer))));
  private seen = (p: Kept, viewer: string) => this.mine(p, viewer) || (this.visible(p) && !this.blocked(p, viewer) && !this.user(viewer)?.due);
  private mine = (p: Kept, viewer: string) => p.owner === viewer || p.self === viewer;

  private address(kept: string): string {
    return kept.startsWith('picture:') ? (this.pictures[kept.slice(8) as Picture] ?? 'gone') : (this.media.get(kept) ?? 'gone');
  }
  private photo(p: Kept): { photo?: Schemas['Photo'] } {
    const x = p.photos.find((f) => f.status === 'approved')?.photo;
    return x ? { photo: { small: this.address(x.small), large: this.address(x.large) } } : {};
  }

  private whole({ owner: _o, self: _s, due: _d, ...p }: Kept): Player {
    const kept = this.player(p.id),
      visible = this.visible(kept);
    return {
      ...p,
      adult: this.adult(kept),
      social: this.social(kept),
      social_shown: this.visible(kept),
      shown_to: visible ? 'everyone' : 'nobody',
      videos: p.videos.map(({ due: _, ...v }) => v),
      photos: p.photos.map(({ due: _, ...f }) => ({ ...f, ...(f.photo && { photo: { small: this.address(f.photo.small), large: this.address(f.photo.large) } }) })),
    };
  }

  /** The addresses lead nowhere, and don't hold what was typed: the name could be somebody's. */
  private social = (p: Kept) => (p.social ?? []).map((s) => ({ ...s, url: `https://example.com/${s.site}` }));
  private plays = (p: Kept, position: string) => p.position === position || !!p.other_positions?.includes(position as Input['position']);

  private card(p: Kept): Schemas['Card'] {
    const clips = p.videos.filter((v) => v.status === 'approved');
    return {
      id: p.id,
      first_name: p.first_name,
      age: ageOf(p.birth_date),
      category: p.category,
      position: p.position,
      other_positions: p.other_positions ?? [],
      second_position: p.other_positions?.[0],
      height_cm: p.height_cm,
      height_measured_in: p.height_measured_on?.slice(0, 7),
      weight_kg: p.weight_kg ?? undefined,
      dominant_hand: p.dominant_hand,
      governorate: p.governorate,
      registration: p.registration,
      strengths: p.strengths ?? [],
      clips: clips.length,
      clips_ms: clips.reduce((sum, v) => sum + v.duration_ms, 0),
      synthetic: true,
      ...this.photo(p),
    };
  }

  private fits = (n: Data['needs'][number], p: Kept) => {
    const age = ageOf(p.birth_date);
    return (
      p.category === n.category &&
      this.plays(p, n.position) &&
      age >= n.min_age &&
      age <= n.max_age &&
      (!n.min_height_cm || p.height_cm === null || p.height_cm >= n.min_height_cm) &&
      this.seen(p, n.coach)
    );
  };

  private candidate(n: Data['needs'][number], p: Kept): Schemas['Candidate'] {
    const w = this.whole(p);
    const { adult, category, clubs, dominant_hand, experience, first_name, governorate, height_cm, height_measured_on, id, improving, information_source } = w;
    const { other_positions, position, registration, second_position, stats, strengths, training_days, travel, weight_kg } = w;
    return {
      ...{ adult, category, clubs, dominant_hand, experience, first_name, governorate, height_cm, height_measured_on, id, improving, information_source },
      ...{ other_positions, position, registration, second_position, stats, strengths, training_days, travel, weight_kg },
      age: ageOf(p.birth_date),
      may_ask_previous_club: this.yes(p, 'ask_previous_club'),
      response: this.data.responses[`${n.id}/${p.id}`] ?? null,
      synthetic: true,
      videos: (w.videos ?? []).filter((v) => v.status === 'approved'),
      ...this.photo(p),
    };
  }

  private shown(i: Sent, viewer: string): Invitation {
    const p = this.player(i.player),
      coach = i.from.coach,
      as = i.coach === viewer ? 'coach' : p.owner === viewer ? 'guardian' : p.self === viewer ? 'player' : undefined;
    if (!as) throw notFound();
    const hidden = as === 'coach' && !this.seen(p, viewer);
    const { id, first_name, category, governorate, height_cm, position, registration } = p;
    return {
      id: i.id,
      as,
      adult: this.adult(p),
      club: { ...club, name: i.from.club },
      coach_name: coach,
      confirmed_by: null,
      details: i.details,
      end_reason: i.end_reason,
      ended_by: i.ended_by,
      guardian_phone: as === 'coach' && i.share && i.state === 'accepted' ? this.user(p.owner)!.phone : null,
      needs_release_check: p.registration !== 'free',
      over: Date.parse(i.details.starts_at) < Date.now(),
      player: hidden ? null : { id, first_name, category, governorate, height_cm, position, registration, age: ageOf(p.birth_date) },
      revision: i.revision,
      state: i.state,
      updated_at: i.updated_at,
    };
  }

  private me(u: User): Schemas['Me'] {
    return {
      id: u.id,
      name: u.name,
      phone: u.phone,
      adult_player: !!u.adult,
      cards: u.due ? 'needs_check' : 'open',
      is_reviewer: false,
      verified: !!u.coach,
      terms_needed: false,
      ...(u.player && { player_account: u.player.state }),
      mandates: u.coach || u.due ? [{ id: 'm', club_id: club.id, club_name: this.clubOf(u.id), kind: 'coach', title: u.title ?? 'مدرب الناشئين', active: !u.due, valid_until: now(200 * day) }] : [],
    };
  }

  private signUpOf(a: Account): Schemas['MySignUp'] {
    return {
      adult: false,
      state: a.state,
      birth_date: a.birth_date,
      can_correct: a.can_correct,
      guardian_phone: a.guardian_phone.slice(0, 3) + '*'.repeat(Math.max(0, a.guardian_phone.length - 6)) + a.guardian_phone.slice(-3),
      guardian_phone_needed: false,
      own_yes_needed: false,
      message_sent_at: a.asked,
      next_message_at: new Date(Date.parse(a.asked) + day).toISOString(),
      expires_at: new Date(Date.parse(a.asked) + 7 * day).toISOString(),
      share_link: `https://example.com/approve#${a.token}`,
    };
  }

  private end(i: Sent, state: Sent['state'], by: Sent['ended_by'], reason = '') {
    Object.assign(i, { state, ended_by: by, end_reason: reason, updated_at: now() });
  }
  private live = (i: Sent) => ['awaiting_guardian', 'accepted'].includes(i.state) && Date.parse(i.details.starts_at) > Date.now();
  private erase(p: Kept) {
    this.data.invitations = this.data.invitations.filter((i) => i.player !== p.id);
    this.data.players = this.data.players.filter((x) => x !== p);
    this.data.notices = this.data.notices.filter((n) => n.player_id !== p.id);
    this.data.interests = this.data.interests.filter((x) => !x.endsWith(`/${p.id}`));
  }
  /** What a coach leaves behind. The invitations stay, closed. */
  private eraseCoach(u: User) {
    if (!u.coach) return u;
    const d = this.data;
    for (const i of d.invitations.filter((i) => i.coach === u.id && this.live(i))) this.end(i, 'cancelled', 'system', 'no_longer_allowed');
    for (const n of d.needs.filter((n) => n.coach === u.id)) for (const key of Object.keys(d.responses)) if (key.startsWith(`${n.id}/`)) delete d.responses[key];
    d.needs = d.needs.filter((n) => n.coach !== u.id);
    d.interests = d.interests.filter((x) => !x.startsWith(`${u.id}/`));
    return u;
  }
  private eraseUser(u: User) {
    for (const p of this.data.players.filter((p) => this.mine(p, u.id))) this.erase(p);
    this.data.users = this.data.users.filter((x) => x !== u && x.player?.guardian !== u.id);
  }
  private toReview(p: Kept) {
    p.status = 'in_review';
    p.due = Date.now() + review;
  }

  // --- Requests

  /** The session is the id of whoever is signed in on one phone. */
  async answer(ask: Ask, session: { user?: string }): Promise<{ status: number; body: unknown }> {
    this.tick();
    try {
      const body = (await this.route({ ...ask, body: ask.lang === 'en' ? inArabic(ask.body) : ask.body }, session)) ?? null;
      return { status: 200, body: ask.lang === 'en' ? inEnglish(body) : body };
    } catch (error) {
      if (error instanceof Refused) return { status: error.status, body: { code: error.code } };
      throw error;
    }
  }

  private code = (): Schemas['CodeSent'] => ({ request_id: crypto.randomUUID(), expires_in_seconds: 600, dev_code: '123456' });
  private check(code: string) {
    if (code !== '123456') throw new Refused(401, 'wrong_code');
  }
  private byToken(token: string) {
    const u = this.data.users.find((x) => x.player?.state === 'waiting' && x.player.token === token);
    if (!u) throw new Refused(410, 'link_over');
    return u as User & { player: Account };
  }

  private async route({ method, path, query, body, lang }: Ask, session: { user?: string }): Promise<unknown> {
    const d = this.data,
      [area = '', id = '', part = '', last = '', more = ''] = path.replace(/^\/v1\//, '').split('/').map(decodeURIComponent);
    const is = (m: string, pattern: string) => {
      if (m !== method) return false;
      const want = pattern.split('/'),
        got = [area, id, part, last, more].filter(Boolean);
      return want.length === got.length && want.every((w, i) => w === '*' || w === got[i]);
    };

    if (is('GET', 'meta'))
      return {
        adult_age: adultAge,
        max_clips: 3,
        max_need_age: 100,
        max_player_seconds: 120,
        max_signup_age: 100,
        max_upload_bytes: 200 << 20,
        min_app_version: '0.1.0',
        min_need_age: 0,
        min_signup_age: 0,
        terms_version: termsVersion,
      } satisfies Schemas['Meta'];
    if (is('GET', 'consent-texts')) return texts;
    if (is('POST', 'auth/code') || is('POST', 'signup/code')) return this.code();
    if (is('POST', 'auth/login')) {
      const b = body as Schemas['LoginRequestBody'];
      this.check(b.code);
      const u = d.users.find((x) => x.phone === b.phone);
      // The real site says 'wrong_code' here too. Youssef took that for a fault, so here the page offers a new account.
      if (!u) throw new Refused(404, 'no_account');
      session.user = u.id;
      return { me: this.me(u) } satisfies Schemas['LoginResultBody'];
    }
    if (is('POST', 'coach-signup')) {
      const b = body as { name: string; club: string; title: string; phone: string; code: string };
      this.check(b.code);
      const old = d.users.find((x) => x.phone === b.phone);
      // As with a player: whoever tries it twice writes the same number twice.
      const alone = old && !old.id.startsWith('u-') && (old.coach || old.due) && !d.players.some((p) => this.mine(p, old.id)) && !d.users.some((x) => x.player?.guardian === old.id);
      if (alone) this.eraseUser(this.eraseCoach(old));
      else if (old) throw new Refused(409, 'phone_taken');
      const u: User = { id: this.id('u'), name: b.name, phone: b.phone, club: b.club, title: b.title, due: Date.now() + review };
      d.users.push(u);
      session.user = u.id;
      return { me: this.me(u) } satisfies Schemas['LoginResultBody'];
    }
    if (is('POST', 'signup')) {
      const b = body as Schemas['SignUpRequestBody'];
      this.check(b.code);
      // Somebody who walks the sign-up twice writes the same number twice, so here a new try replaces the last one.
      const old = d.users.find((x) => x.phone === b.phone);
      if (old && (!(old.player || old.adult) || old.id.startsWith('u-'))) throw new Refused(409, 'phone_taken');
      if (b.guardian_phone === b.phone) throw new Refused(422, 'same_phone');
      if (old) this.eraseUser(old);
      const u: User = { id: this.id('u'), name: b.first_name, phone: b.phone };
      if (ageOf(b.birth_date) >= adultAge) u.adult = b.birth_date;
      else {
        if (!b.guardian_phone) throw new Refused(422, 'guardian_phone_needed');
        u.player = {
          state: 'waiting',
          birth_date: b.birth_date,
          guardian_phone: b.guardian_phone,
          relation: 'other',
          token: secret(),
          asked: now(),
          agreed_until: now(365 * day),
          can_correct: true,
        };
        this.ask(u.name, u.player);
      }
      d.users.push(u);
      session.user = u.id;
      return { me: this.me(u) } satisfies Schemas['LoginResultBody'];
    }

    if (is('POST', 'guardian-requests/open')) {
      const u = this.byToken((body as Schemas['LinkBody']).token);
      return {
        age: ageOf(u.player.birth_date),
        first_name: u.name,
        expires_at: new Date(Date.parse(u.player.asked) + 7 * day).toISOString(),
        text: texts.find((t) => t.kind === 'open_account')!,
      } satisfies Schemas['GuardianQuestion'];
    }
    if (is('POST', 'guardian-requests/code')) {
      this.byToken((body as Schemas['LinkBody']).token);
      return this.code();
    }
    if (is('POST', 'guardian-requests/decline')) {
      const u = this.byToken((body as Schemas['DeclineRequestBody']).token);
      this.tell({ to: { user: u.id }, kind: 'refused', name: u.name, path: '/' });
      this.eraseUser(u);
      return;
    }
    if (is('POST', 'guardian-requests/approve')) {
      const b = body as Schemas['ApproveRequestBody'],
        u = this.byToken(b.token);
      this.check(b.code);
      let g = d.users.find((x) => x.phone === u.player.guardian_phone);
      if (g?.player) throw new Refused(409, 'cannot_be_guardian');
      if (!g) d.users.push((g = { id: this.id('u'), name: b.name, phone: u.player.guardian_phone }));
      Object.assign(u.player, { state: 'open', guardian: g.id, relation: b.relation });
      this.notify([u.id], 'account_opened');
      this.tell({ to: { user: u.id }, kind: 'account_opened', name: u.name, path: '/players' });
      const theirs = !!this.user(session.user)?.player; // The player's own phone signs no guardian in.
      if (!theirs) session.user = g.id;
      return { signed_in: !theirs, ...(!theirs && { me: this.me(g) }) } satisfies Schemas['ApproveResultBody'];
    }

    const me = this.user(session.user);
    if (!me) throw new Refused(401, 'signed_out');
    const own = (player: string) => {
      const p = this.player(player);
      if (!this.mine(p, me.id)) throw notFound();
      return p;
    };
    const guardianOnly = () => {
      if (me.player) throw new Refused(403, 'guardian_only');
    };

    if (is('GET', 'me')) return this.me(me);
    if (is('PUT', 'me/language')) return;
    if (is('POST', 'auth/logout')) return void (session.user = undefined);
    if (is('DELETE', 'me')) {
      this.eraseCoach(me);
      this.eraseUser(me);
      return void (session.user = undefined);
    }
    if (is('GET', 'signup')) {
      if (me.player) return this.signUpOf(me.player);
      if (me.adult) return { adult: true, state: 'open', birth_date: me.adult, can_correct: false, guardian_phone_needed: false, own_yes_needed: false } satisfies Schemas['MySignUp'];
      throw notFound();
    }
    if (is('PUT', 'signup/guardian-phone') && me.player) {
      const { guardian_phone } = body as Schemas['CorrectPhoneRequestBody'];
      if (guardian_phone === me.phone) throw new Refused(422, 'same_phone');
      if (guardian_phone === me.player.guardian_phone) throw new Refused(422, 'same_guardian_phone');
      if (!me.player.can_correct) throw new Refused(409, 'already_corrected');
      Object.assign(me.player, { guardian_phone, can_correct: false, token: secret(), asked: now() });
      this.ask(me.name, me.player);
      return this.signUpOf(me.player);
    }
    if (is('POST', 'signup/resend') && me.player) {
      me.player.asked = now();
      this.ask(me.name, me.player);
      return this.signUpOf(me.player);
    }
    if (is('GET', 'notifications')) return d.notices.filter((n) => n.to === me.id).map(({ to: _, ...n }) => n);
    if (is('POST', 'notifications/read')) return void d.notices.forEach((n) => n.to === me.id && (n.read = true));
    if (is('GET', 'reports')) return d.reports.filter((r) => r.by === me.id).map(({ by: _, ...r }) => r);
    if (is('POST', 'reports')) {
      const b = body as Schemas['ReportInput'];
      const report = { id: this.id('r'), about: b.about, reason: b.reason, note: b.note ?? '', status: 'open' as const, created_at: now() };
      d.reports.unshift({ ...report, by: me.id });
      if (b.block && b.invitation_id) this.block(b.invitation_id, b.block, me.id);
      return report satisfies Plain<Schemas['MyReport']>;
    }
    if (is('GET', 'blocks')) {
      guardianOnly();
      return d.blocks.filter((b) => b.by === me.id).map(({ by: _, coach: __, club: ___, ...b }) => b);
    }
    if (is('POST', 'blocks')) {
      guardianOnly();
      const b = body as Schemas['BlockRequestBody'];
      return this.block(b.invitation_id, b.who, me.id);
    }
    if (is('DELETE', 'blocks/*')) return void (d.blocks = d.blocks.filter((b) => b.id !== id || b.by !== me.id));

    // Everything below needs an open account.
    if (me.player && me.player.state !== 'open') throw new Refused(403, 'guardian_approval_needed');

    if (is('GET', 'player-accounts'))
      return d.users
        .filter((u) => u.player?.state === 'open' && u.player.guardian === me.id)
        .map((u) => this.accountOf(u as User & { player: Account }));
    if (area === 'player-accounts') {
      const u = d.users.find((x) => x.id === id && x.player?.guardian === me.id);
      if (!u?.player) throw notFound();
      if (is('DELETE', 'player-accounts/*')) return this.eraseUser(u);
      if (is('POST', 'player-accounts/*/agree')) return void (u.player.agreed_until = now(365 * day));
      if (is('PUT', 'player-accounts/*/birth-date')) {
        u.player.birth_date = (body as Schemas['BirthDateRequestBody']).birth_date;
        for (const p of d.players.filter((p) => p.self === u.id)) p.birth_date = u.player.birth_date;
        return;
      }
    }

    if (is('GET', 'players')) return d.players.filter((p) => this.mine(p, me.id)).map((p) => this.whole(p));
    if (is('POST', 'players')) {
      const b = body as Input & { birth_date: string };
      if ((me.player || me.adult) && d.players.some((p) => this.mine(p, me.id))) throw new Refused(409, 'card_exists');
      const p: Kept = {
        ...b,
        ...otherPositions(b),
        birth_date: me.player?.birth_date ?? b.birth_date,
        id: this.id('p'),
        owner: me.player?.guardian ?? me.id,
        ...(me.player && { self: me.id }),
        own_account: !!me.player || !!me.adult,
        consents: [],
        videos: [],
        photos: [],
        no_marketing: false,
        review_note: '',
        revision: 1,
        status: 'draft',
        synthetic: true,
      };
      d.players.push(p);
      if (me.player) {
        this.notify([p.owner], 'player_card_added', { player: p.id });
        this.tell({ to: { user: p.owner }, kind: 'card_to_decide', name: p.first_name, path: `/players/${p.id}` });
      }
      return this.whole(p);
    }
    if (area === 'players') {
      const p = own(id);
      if (is('GET', 'players/*')) return this.whole(p);
      if (is('PUT', 'players/*')) {
        Object.assign(p, body, otherPositions(body as Input, p), { birth_date: me.player ? p.birth_date : (body as Schemas['PlayerInput']).birth_date, revision: p.revision + 1 });
        if (p.status === 'published') this.toReview(p);
        return this.whole(p);
      }
      if (is('DELETE', 'players/*/social/*')) return void (p.social = p.social?.filter((s) => s.site !== last));
      if (is('DELETE', 'players/*')) {
        const account = this.user(p.self);
        if (account) this.eraseUser(account);
        return this.erase(p);
      }
      if (is('POST', 'players/*/submit')) {
        if (!this.yes(p, this.adult(p) ? 'show_own_profile' : 'show_profile')) throw new Refused(409, 'consent_needed');
        return this.toReview(p);
      }
      if (is('POST', 'players/*/consents')) {
        guardianOnly();
        const b = body as Schemas['GrantRequestBody'];
        const yes: Schemas['Consent'] = { kind: b.kind, version: b.version, language: b.language ?? 'ar', granted_at: now(), expires_at: now(180 * day), withdrawn_at: null };
        p.consents = [...p.consents.filter((c) => c.kind !== b.kind), yes];
        return yes;
      }
      if (is('DELETE', 'players/*/consents/*')) {
        guardianOnly();
        p.consents = p.consents.filter((c) => c.kind !== last);
        if (last !== 'ask_previous_club') {
          p.videos = [];
          p.photos = [];
          p.status = 'draft';
          for (const i of d.invitations.filter((i) => i.player === p.id && this.live(i))) this.end(i, 'cancelled', 'system', 'no_longer_allowed');
        }
        return;
      }
      if (is('PUT', 'players/*/photo')) {
        const photo = this.id('f');
        this.media.set(photo, URL.createObjectURL(body as Blob));
        const made = { id: photo, status: 'in_review' as const, photo: { small: photo, large: photo } };
        p.photos = [...p.photos.filter((f) => f.status === 'approved'), { ...made, due: Date.now() + review }];
        return made satisfies Schemas['OwnPhoto'];
      }
      if (is('DELETE', 'players/*/photo')) return void (p.photos = []);
      if (is('POST', 'players/*/videos')) {
        const b = body as Schemas['VideoInput'];
        const video = { id: this.id('v'), duration_ms: b.duration_ms, jersey: b.jersey ?? '', moments: b.moments ?? [], recorded_on: b.recorded_on ?? null, setting: b.setting, status: 'uploading' as const };
        p.videos.push(video);
        return this.upload(video.id);
      }
    }
    if (area === 'videos') {
      const p = d.players.find((x) => x.videos.some((v) => v.id === id)),
        v = p?.videos.find((x) => x.id === id);
      if (!p || !v || !this.seen(p, me.id)) throw notFound();
      if (is('GET', 'videos/*/link')) return { url: this.media.get(id) ?? this.clip, expires_at: now(300_000) } satisfies Plain<Schemas['WatchLink']>;
      own(p.id);
      if (is('GET', 'videos/*/upload')) return this.upload(id);
      if (is('POST', 'videos/*/complete')) {
        const clip = await this.clipOf(id);
        if (clip) this.media.set(id, URL.createObjectURL(clip));
        Object.assign(v, { status: 'in_review', due: Date.now() + review });
        return v;
      }
      if (is('DELETE', 'videos/*')) return void (p.videos = p.videos.filter((x) => x !== v));
    }

    if (is('GET', 'cards')) {
      const q = (key: string) => query.get(key) || undefined,
        n = (key: string) => (query.get(key) ? Number(query.get(key)) : undefined);
      const found = d.players
        .filter((p) => this.visible(p) && this.seen(p, me.id) && (!q('position') || this.plays(p, q('position')!)))
        .map((p) => this.card(p))
        .filter(
          (c) =>
            (!q('category') || c.category === q('category')) &&
            (!q('governorate') || c.governorate === q('governorate')) &&
            (!q('dominant_hand') || c.dominant_hand === q('dominant_hand')) &&
            (!q('name') || (lang === 'en' ? inEnglish(c.first_name) : c.first_name).toLowerCase().startsWith(q('name')!.toLowerCase())) &&
            c.age >= (n('min_age') ?? 0) &&
            c.age <= (n('max_age') ?? 200) &&
            (!n('min_height_cm') || c.height_cm === null || c.height_cm >= n('min_height_cm')!),
        );
      return { cards: found.reverse() } satisfies Plain<Schemas['CardPage']>;
    }
    if (is('GET', 'cards/*')) {
      const p = this.player(id);
      if (!this.seen(p, me.id)) throw notFound();
      const wanted = d.needs.some((x) => x.coach === me.id && x.open && this.fits(x, p));
      return {
        ...this.card(p),
        clubs: p.clubs ?? [],
        experience: p.experience,
        mine: this.mine(p, me.id),
        social: this.visible(p) ? this.social(p) : [],
        ...(wanted && { travel: p.travel, training_days: p.training_days }),
        videos: p.videos.filter((v) => v.status === 'approved').map((v) => ({ id: v.id, duration_ms: v.duration_ms, jersey: v.jersey, moments: v.moments, setting: v.setting as 'match' | 'training' })),
        interested: d.interests.includes(`${me.id}/${p.id}`),
      } satisfies Plain<Schemas['WholeCard']> & { interested: boolean };
    }
    if (is('POST', 'cards/*/interest')) {
      const p = this.player(id),
        key = `${me.id}/${id}`;
      if (!me.coach) throw new Refused(403, 'no_mandate');
      if (!this.seen(p, me.id)) throw notFound();
      if (d.interests.includes(key)) return;
      d.interests.push(key);
      // Under 18 the guardian is told as well, and gets the message.
      const interest = { coach: me.name, club: this.clubOf(me.id), girl: p.category === 'girls' },
        adult = this.adult(p);
      this.notify([p.owner], 'coach_interested', { player: p.id, interest: adult ? interest : { ...interest, player: p.first_name } });
      this.notify([p.self], 'coach_interested', { player: p.id, interest });
      return this.tell({ to: { user: p.owner }, kind: 'interested', name: p.first_name, path: '/notices', adult, girl: interest.girl, both: !!p.self });
    }

    if (is('GET', 'needs')) return d.needs.filter((n) => n.coach === me.id).map(({ coach: _, ...n }) => n).reverse();
    if (area === 'needs' && !me.coach) throw new Refused(403, 'no_mandate');
    if (is('POST', 'needs')) {
      const need = { ...(body as Plain<Schemas['NeedInput']>), id: this.id('n'), open: true, created_at: now(), reply_by: now(3 * day) };
      d.needs.push({ ...need, coach: me.id });
      return need satisfies Plain<Schemas['Need']>;
    }
    if (area === 'needs') {
      const n = d.needs.find((x) => x.id === id && x.coach === me.id);
      if (!n) throw notFound();
      if (is('POST', 'needs/*/close')) return void (n.open = false);
      if (is('GET', 'needs/*/players')) return d.players.filter((p) => this.fits(n, p)).map((p) => this.candidate(n, p));
      if (is('PUT', 'needs/*/players/*/response')) return (d.responses[`${id}/${last}`] = { ...(body as Plain<Schemas['ResponseInput']>), updated_at: now() });
    }

    const mineOnly = (i: Sent) => i.coach === me.id || this.mine(this.player(i.player), me.id);
    if (is('GET', 'invitations')) return d.invitations.filter(mineOnly).map((i) => this.shown(i, me.id)).reverse();
    if (is('POST', 'invitations')) {
      const { need_id, player_id, ...details } = body as Plain<Schemas['InviteRequestBody']>,
        p = this.player(player_id);
      if (!me.coach) throw new Refused(403, 'no_mandate');
      if (!this.seen(p, me.id)) throw notFound();
      if (d.invitations.some((i) => i.coach === me.id && i.player === player_id && this.live(i))) throw new Refused(409, 'already_invited');
      const i: Sent = { id: this.id('i'), coach: me.id, from: { coach: me.name, club: this.clubOf(me.id) }, need: need_id, player: player_id, details, state: 'awaiting_guardian', revision: 1, share: false, end_reason: '', updated_at: now() };
      d.invitations.push(i);
      d.responses[`${need_id}/${player_id}`] = { decision: 'trial', updated_at: now() };
      this.news(i, 'invitation_received', 'invited', [p.owner, p.self]);
      return this.shown(i, me.id);
    }
    if (area === 'invitations') {
      const i = d.invitations.find((x) => x.id === id);
      if (!i) throw notFound();
      const before = this.shown(i, me.id), // Refuses strangers.
        p = this.player(i.player);
      if (is('GET', 'invitations/*')) return before;
      if (is('PUT', 'invitations/*/details')) {
        Object.assign(i, { details: body, state: 'awaiting_guardian', revision: i.revision + 1, share: false, updated_at: now() });
        this.news(i, 'invitation_changed', 'changed', [p.owner, p.self]);
      }
      if (is('POST', 'invitations/*/guardian-decision')) {
        const b = body as Schemas['GuardianDecisionRequestBody'];
        if (before.as !== 'guardian') throw new Refused(403, 'guardian_only');
        if (b.revision !== i.revision) throw new Refused(409, 'invitation_changed');
        if (b.accept) Object.assign(i, { state: 'accepted', share: !!b.share_phone, updated_at: now() });
        else this.end(i, 'guardian_declined', 'guardian', b.reason);
        this.news(i, b.accept ? 'invitation_accepted' : 'invitation_guardian_declined', b.accept ? 'accepted' : 'declined', [i.coach, p.self]);
      }
      if (is('POST', 'invitations/*/cancel')) {
        const byCoach = before.as === 'coach';
        this.end(i, 'cancelled', byCoach ? 'coach' : 'guardian', byCoach ? '' : (body as Schemas['CancelRequestBody']).reason);
        this.news(i, 'invitation_cancelled', 'cancelled', byCoach ? [p.owner, p.self] : [i.coach, p.self]);
      }
      return this.shown(i, me.id);
    }
    throw notFound();
  }

  private ask(name: string, a: Account) {
    this.tell({ to: { token: a.token }, kind: 'guardian_asked', name, path: `/approve#${a.token}` });
  }
  /** The first of `to` also gets a message. */
  private news(i: Sent, notice: string, kind: Message['kind'], to: [string, string?]) {
    this.notify(to, notice, { invitation: i.id, player: i.player });
    this.tell({ to: { user: to[0] }, kind, name: this.player(i.player).first_name, path: `/invitations/${i.id}`, adult: this.adult(this.player(i.player)) });
  }
  private upload = (id: string): Plain<Schemas['Upload']> => ({ video_id: id, missing: [], part_size: 5 << 20, expires_at: now(day) });
  private accountOf(u: User & { player: Account }): Schemas['PlayerAccount'] {
    return {
      id: u.id,
      first_name: u.name,
      state: 'open',
      relation: u.player.relation,
      birth_date: u.player.birth_date,
      agreed: texts.find((t) => t.kind === 'open_account')!,
      agreed_in: 'ar',
      agreed_until: u.player.agreed_until,
      player_id: this.data.players.find((p) => p.self === u.id)?.id ?? null,
    };
  }
  private block(invitation: string, who: 'coach' | 'club', by: string) {
    const i = this.data.invitations.find((x) => x.id === invitation);
    if (!i || this.player(i.player).owner !== by) throw notFound();
    const made = { id: this.id('b'), who, name: who === 'club' ? i.from.club : i.from.coach, created_at: now() };
    this.data.blocks.push({ ...made, by, coach: i.coach, club: i.from.club });
    for (const x of this.data.invitations.filter((x) => x.coach === i.coach && this.player(x.player).owner === by && this.live(x))) this.end(x, 'cancelled', 'system', 'no_longer_allowed');
    return made satisfies Plain<Schemas['Block']>;
  }
}
