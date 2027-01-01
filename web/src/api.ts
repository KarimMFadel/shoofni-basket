/**
 * The backend's API. Paths, fields and allowed values come from schema.d.ts,
 * which is generated from backend/openapi.yaml, so a change there that breaks
 * the site fails `npm run check`. The app can't do this, because old versions of
 * it stay on phones. The site is always as new as the server that sends it.
 */
import type { Lang } from './lang';
import type { components, paths } from './schema';

type Schemas = components['schemas'];
type Method = 'get' | 'post' | 'put' | 'delete';
type PathsWith<M extends Method> = {
  [P in keyof paths]: paths[P][M] extends { responses: unknown } ? P : never;
}[keyof paths];

type Answer<O> = O extends { responses: { 200: { content: { 'application/json': infer B } } } } ? B : void;
type Options<O> = (O extends { parameters: { path: infer P } } ? { path: P } : { path?: never }) &
  (O extends { parameters: { query?: infer Q } } ? { query?: Q } : { query?: never }) &
  (O extends { parameters: { header?: infer H } } ? { header?: H } : { header?: never }) &
  (O extends { requestBody: { content: { 'application/json': infer B } } }
    ? { body: Omit<B, '$schema'> }
    : O extends { requestBody: { content: { 'application/octet-stream': unknown } } }
      ? { body: Blob }
      : { body?: never });
type Args<O> = Record<string, never> extends Options<O> ? [Options<O>?] : [Options<O>];

/** An answer from the server that isn't a success. `code` is stable. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`${status} ${code}`);
  }
}

/** The server could not be reached. */
export class Offline extends Error {}

/** What is being made right now. Asking again for the same thing after a lost answer must not make it twice. */
const making = new Map<string, string>();

/** For whatever makes something new. The server gives the same key the same answer. */
async function once<T>(what: string, body: unknown, make: (key: { 'Idempotency-Key': string }) => Promise<T>): Promise<T> {
  const id = `${what} ${JSON.stringify(body)}`,
    key = making.get(id) ?? crypto.randomUUID();
  making.set(id, key);
  try {
    const made = await make({ 'Idempotency-Key': key });
    making.delete(id);
    return made;
  } catch (error) {
    // Without an answer, or with trouble on the server, it may have been made.
    if (error instanceof ApiError && error.status < 500) making.delete(id);
    throw error;
  }
}

async function call<M extends Method, P extends PathsWith<M>>(method: M, path: P, ...options: Args<paths[P][M]>) {
  const [{ path: ids, query, body, header } = {}] = options as [{ path?: object; query?: Record<string, string>; body?: unknown; header?: object }?];
  let url: string = path;
  for (const [name, value] of Object.entries(ids ?? {})) url = url.replace(`{${name}}`, encodeURIComponent(String(value)));
  if (query) url += `?${new URLSearchParams(query)}`;

  const file = body instanceof Blob;
  let response: Response, text: string;
  try {
    response = await fetch(url, {
      method: method.toUpperCase(),
      headers: { ...(body === undefined ? {} : { 'Content-Type': file ? 'application/octet-stream' : 'application/json' }), ...header },
      body: body === undefined || file ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(file ? 60_000 : 20_000),
    });
    text = await response.text();
  } catch {
    throw new Offline();
  }
  let answer: unknown;
  try {
    answer = text ? JSON.parse(text) : undefined;
  } catch {
    throw new Offline(); // Not our server: a proxy, or the login page of a public network.
  }
  if (!response.ok) throw new ApiError(response.status, (answer as { code?: string } | undefined)?.code ?? 'internal');
  return answer as Answer<paths[P][M]>;
}

export type Meta = Schemas['Meta'];
export type Me = Schemas['Me'];
export type Mandate = Schemas['Mandate'];
export type Notice = Schemas['Notification'];
export type Player = Schemas['Player'];
export type PlayerInput = Omit<Schemas['PlayerInput'], '$schema'>;
export type Consent = Schemas['Consent'];
export type ConsentText = Schemas['ConsentText'];
export type ConsentKind = Schemas['GrantRequestBody']['kind'];
export type Photo = Schemas['Photo'];
export type PlayedFor = Schemas['PlayedFor'];
export type PhotoToReview = Schemas['PhotoToReview'];
export type Video = Schemas['Video'];
export type VideoInput = Omit<Schemas['VideoInput'], '$schema'>;
export type Moment = Schemas['Moment'];
export type Upload = Schemas['Upload'];
export type UploadPart = Schemas['UploadPart'];
export type Need = Schemas['Need'];
export type NeedInput = Omit<Schemas['NeedInput'], '$schema'>;
/** The spec can't say "or null" about a named type, so these say it here. */
export type Candidate = Omit<Schemas['Candidate'], 'response'> & { response: Schemas['Response'] | null };
export type Invitation = Omit<Schemas['Invitation'], 'details' | 'confirmed_by' | 'player'> & {
  /** Null on the club's side once the family withdrew or blocked them. */
  player: (Omit<Schemas['InvitedPlayer'], 'position'> & Pick<Player, 'position'>) | null;
  details: Schemas['InvitationDetails'] | null;
  confirmed_by: Schemas['Officer'] | null;
};
export type InvitationToFollow = Omit<Schemas['InvitationToFollow'], '$schema'>;
export type Details = Omit<Schemas['InvitationDetails'], '$schema'>;
export type Decision = Schemas['ResponseInput']['decision'];
export type Club = Schemas['Club'];
export type ClubInput = Omit<Schemas['ClubInput'], '$schema'>;
export type MandateInput = Omit<Schemas['MandateRequestBody'], '$schema'>;
export type AuditEntry = Schemas['AuditEntry'];
export type Person = Schemas['Person'];
export type VideoToReview = Schemas['VideoToReview'];

export type Passkey = Schemas['Passkey'];
export type ReportInput = Omit<Schemas['ReportInput'], '$schema'>;
export type ReportAbout = ReportInput['about'];
export type ReportReason = ReportInput['reason'];
/** The spec leaves these as plain text in answers, but they are what ReportInput allows. */
type Typed<T> = Omit<T, 'about' | 'reason'> & { about: ReportAbout; reason: ReportReason };
export type MyReport = Typed<Schemas['MyReport']>;
export type NeedNumbers = Schemas['NeedNumbers'];
export type Report = Omit<Typed<Schemas['Report']>, 'reported' | 'invitation'> & {
  reported: Person | null;
  invitation: (Omit<Schemas['ReportedInvitation'], 'state'> & Pick<Invitation, 'state'>) | null;
};
export type Block = Schemas['Block'];

/** What everyone with an open account may read of a player. */
export type Card = Schemas['Card'];
export type CardPage = Schemas['CardPage'];
export type Social = Schemas['Social'];
export type WholeCard = Schemas['WholeCard'];
export type CardSearch = NonNullable<paths['/v1/cards']['get']['parameters']['query']>;

export type MySignUp = Schemas['MySignUp'];
export type GuardianQuestion = Schemas['GuardianQuestion'];
export type PlayerAccount = Schemas['PlayerAccount'];
export type Relation = PlayerAccount['relation'];
export type HeldApproval = Schemas['HeldApproval'];
export type PersonDetails = Omit<Schemas['PersonDetails'], '$schema'>;
/** The spec can't say it has the card's own fields too. */
export type PlayerToReview = Schemas['PlayerToReview'];

const all = async <T>(list: Promise<T[] | null | void>) => (await list) ?? [];
const invitation = async (answer: Promise<Schemas['Invitation']>) => (await answer) as Invitation;

export const api = {
  meta: () => call('get', '/v1/meta'),
  /** `dev_code` is the code itself, in development only. */
  requestCode: (phone: string) => call('post', '/v1/auth/code', { body: { phone } }),
  login: (phone: string, code: string, request_id: string) => call('post', '/v1/auth/login', { body: { phone, code, request_id, client: 'web' } }),
  logout: (everywhere: boolean) => call('post', '/v1/auth/logout', { body: { everywhere } }),
  me: () => call('get', '/v1/me'),
  setLanguage: (language: Lang) => call('put', '/v1/me/language', { body: { language } }),
  deleteMe: () => call('delete', '/v1/me'),
  notices: () => all(call('get', '/v1/notifications')),
  readNotices: () => call('post', '/v1/notifications/read'),

  passkeys: () => all(call('get', '/v1/passkeys')),
  enrolOptions: async (code?: string) => (await call('post', '/v1/passkeys/enrol/options', { body: { code } })).publicKey,
  enrolPasskey: (name: string, credential: Record<string, unknown>) => call('post', '/v1/passkeys/enrol', { body: { name, credential } }),
  verifyOptions: async () => (await call('post', '/v1/passkeys/verify/options')).publicKey,
  verifyPasskey: (credential: Record<string, unknown>) => call('post', '/v1/passkeys/verify', { body: { credential } }),
  deletePasskey: (id: string) => call('delete', '/v1/passkeys/{id}', { path: { id } }),

  reports: async () => (await all(call('get', '/v1/reports'))) as MyReport[],
  report: (body: ReportInput) => once('report', body, (header) => call('post', '/v1/reports', { body, header })),
  blocks: () => all(call('get', '/v1/blocks')),
  block: (invitation_id: string, who: Block['who']) => call('post', '/v1/blocks', { body: { invitation_id, who } }),
  unblock: (id: string) => call('delete', '/v1/blocks/{id}', { path: { id } }),

  acceptTerms: (version: number, language: Lang) => call('post', '/v1/terms/accept', { body: { version, language } }),

  /** The player's side of the sign-up. `mySignUp` gives null once nobody can answer any more. */
  signUpCode: (phone: string, language: Lang) => call('post', '/v1/signup/code', { body: { phone, language } }),
  signUp: (body: Omit<Schemas['SignUpRequestBody'], '$schema'>) => call('post', '/v1/signup', { body }),
  mySignUp: () =>
    call('get', '/v1/signup').catch((error: unknown) => {
      if (error instanceof ApiError && error.code === 'not_found') return null;
      throw error;
    }),
  correctGuardianPhone: (guardian_phone: string) => call('put', '/v1/signup/guardian-phone', { body: { guardian_phone } }),
  resend: () => call('post', '/v1/signup/resend'),
  agreeMyself: (version: number, terms_version: number, language: Lang) => call('post', '/v1/signup/agree', { body: { version, terms_version, language } }),

  /** The guardian's side, by the secret in the link. */
  openRequest: (token: string) => call('post', '/v1/guardian-requests/open', { body: { token } }),
  decline: (token: string, not_my_child: boolean) => call('post', '/v1/guardian-requests/decline', { body: { token, not_my_child } }),
  approvalCode: (token: string) => call('post', '/v1/guardian-requests/code', { body: { token } }),
  approve: (body: Omit<Schemas['ApproveRequestBody'], '$schema'>) => call('post', '/v1/guardian-requests/approve', { body }),

  playerAccounts: () => all(call('get', '/v1/player-accounts')),
  agreeAgain: (id: string, version: number, language: Lang) => call('post', '/v1/player-accounts/{id}/agree', { path: { id }, body: { version, language } }),
  setBirthDate: (id: string, birth_date: string) => call('put', '/v1/player-accounts/{id}/birth-date', { path: { id }, body: { birth_date } }),
  deletePlayerAccount: (id: string) => call('delete', '/v1/player-accounts/{id}', { path: { id } }),

  players: () => all(call('get', '/v1/players')),
  player: (id: string) => call('get', '/v1/players/{id}', { path: { id } }),
  createPlayer: (body: PlayerInput) => once('player', body, (header) => call('post', '/v1/players', { body, header })),
  changePlayer: (id: string, body: PlayerInput) => call('put', '/v1/players/{id}', { path: { id }, body }),
  deletePlayer: (id: string) => call('delete', '/v1/players/{id}', { path: { id } }),
  submitPlayer: (id: string) => call('post', '/v1/players/{id}/submit', { path: { id } }),
  putPhoto: (id: string, photo: Blob) => call('put', '/v1/players/{id}/photo', { path: { id }, body: photo }),
  deleteSocial: (id: string, site: Social['site']) => call('delete', '/v1/players/{id}/social/{site}', { path: { id, site } }),
  deletePhoto: (id: string) => call('delete', '/v1/players/{id}/photo', { path: { id } }),
  consentTexts: () => all(call('get', '/v1/consent-texts')),
  grantConsent: (id: string, kind: ConsentKind, version: number, language: Lang) =>
    call('post', '/v1/players/{id}/consents', { path: { id }, body: { kind, version, language } }),
  withdrawConsent: (id: string, kind: ConsentKind) => call('delete', '/v1/players/{id}/consents/{kind}', { path: { id, kind } }),

  startVideo: (player: string, body: VideoInput) =>
    once(`video ${player}`, body, (header) => call('post', '/v1/players/{id}/videos', { path: { id: player }, body, header })),
  upload: (id: string) => call('get', '/v1/videos/{id}/upload', { path: { id } }),
  completeVideo: (id: string) => call('post', '/v1/videos/{id}/complete', { path: { id } }),
  deleteVideo: (id: string) => call('delete', '/v1/videos/{id}', { path: { id } }),
  watchLink: async (id: string, quality: '480' | '720') => (await call('get', '/v1/videos/{id}/link', { path: { id }, query: { quality } })).url,

  cards: (query: CardSearch) => call('get', '/v1/cards', { query: JSON.parse(JSON.stringify(query)) as CardSearch }), // Leaves out what is undefined.
  card: (id: string) => call('get', '/v1/cards/{id}', { path: { id } }),

  needs: () => all(call('get', '/v1/needs')),
  createNeed: (body: NeedInput) => once('need', body, (header) => call('post', '/v1/needs', { body, header })),
  closeNeed: (id: string) => call('post', '/v1/needs/{id}/close', { path: { id } }),
  candidates: async (id: string) => (await all(call('get', '/v1/needs/{id}/players', { path: { id } }))) as Candidate[],
  respond: (id: string, player_id: string, decision: Decision, note: string) =>
    call('put', '/v1/needs/{id}/players/{player_id}/response', { path: { id, player_id }, body: { decision, note } }),

  invitations: async () => (await all(call('get', '/v1/invitations'))) as Invitation[],
  invitation: (id: string) => invitation(call('get', '/v1/invitations/{id}', { path: { id } })),
  invite: (need_id: string, player_id: string, details: Details) =>
    invitation(once('invitation', { need_id, player_id, ...details }, (header) => call('post', '/v1/invitations', { body: { need_id, player_id, ...details }, header }))),
  changeInvitation: (id: string, body: Details) => invitation(call('put', '/v1/invitations/{id}/details', { path: { id }, body })),
  guardianDecision: (i: Invitation, accept: boolean, { reason = '', share_phone = false } = {}) =>
    invitation(
      call('post', '/v1/invitations/{id}/guardian-decision', {
        path: { id: i.id },
        body: { revision: i.revision, accept, share_phone, reason },
      }),
    ),
  cancelInvitation: (id: string, reason: string) => invitation(call('post', '/v1/invitations/{id}/cancel', { path: { id }, body: { reason } })),

  queue: async () => {
    const { players, videos, photos, adults_to_check, ...counts } = await call('get', '/v1/review/queue');
    return { ...counts, players: players ?? [], videos: videos ?? [], photos: photos ?? [], adults_to_check: adults_to_check ?? [] };
  },
  /** Names the revision that was on the screen, so an edit since then is refused. */
  reviewPlayer: (p: Player, approve: boolean, reason = '') =>
    call('post', '/v1/review/players/{id}', { path: { id: p.id }, body: { revision: p.revision, approve, reason } }),
  heldApprovals: () => all(call('get', '/v1/review/approvals')),
  decideHeld: (id: string, approve: boolean, called = false) => call('post', '/v1/review/approvals/{id}', { path: { id }, body: { approve, called } }),
  allowCards: (id: string, allow: boolean) => call('put', '/v1/review/people/{id}/cards', { path: { id }, body: { allow } }),
  needsGuardian: (id: string, birth_date: string, note: string) => call('post', '/v1/review/people/{id}/needs-guardian', { path: { id }, body: { birth_date, note } }),
  correctBirthDate: (id: string, birth_date: string, note: string) => call('put', '/v1/review/people/{id}/birth-date', { path: { id }, body: { birth_date, note } }),
  reviewVideo: (id: string, approve: boolean, reason = '') => call('post', '/v1/review/videos/{id}', { path: { id }, body: { approve, reason } }),
  reviewPhoto: (id: string, approve: boolean, reason = '') => call('post', '/v1/review/photos/{id}', { path: { id }, body: { approve, reason } }),
  invitationsToFollow: () => all(call('get', '/v1/review/invitations')),
  followInvitation: (id: string) => call('get', '/v1/review/invitations/{id}', { path: { id } }),
  setMarketing: (player: string, allowed: boolean) => call('put', '/v1/review/players/{id}/marketing', { path: { id: player }, body: { allowed } }),
  trial: () => all(call('get', '/v1/review/trial')),
  reportsToReview: async () => (await all(call('get', '/v1/review/reports'))) as Report[],
  closeReport: (id: string, outcome: 'acted' | 'no_action', note: string) => call('post', '/v1/review/reports/{id}/close', { path: { id }, body: { outcome, note } }),
  callOff: (invitation: string, reason: string) => call('post', '/v1/review/invitations/{id}/cancel', { path: { id: invitation }, body: { reason } }),
  hidePlayer: (id: string, reason: string) => call('post', '/v1/review/players/{id}/hide', { path: { id }, body: { reason } }),
  people: () => all(call('get', '/v1/review/people')),
  person: (id: string) => call('get', '/v1/review/people/{id}', { path: { id } }),
  createPerson: (name: string, phone: string) => call('post', '/v1/review/people', { body: { name, phone } }),
  guardianCalled: (player: string, revision: number) => call('post', '/v1/review/players/{id}/guardian-called', { path: { id: player }, body: { revision } }),
  erasePerson: (id: string) => call('delete', '/v1/review/people/{id}', { path: { id } }),
  verifyPerson: (id: string) => call('post', '/v1/review/people/{id}/verify', { path: { id } }),
  suspendPerson: (id: string) => call('post', '/v1/review/people/{id}/suspend', { path: { id } }),
  unsuspendPerson: (id: string) => call('post', '/v1/review/people/{id}/unsuspend', { path: { id } }),
  clubs: () => all(call('get', '/v1/review/clubs')),
  createClub: (body: ClubInput) => call('post', '/v1/review/clubs', { body }),
  createMandate: (body: MandateInput) => call('post', '/v1/review/mandates', { body }),
  revokeMandate: (id: string) => call('post', '/v1/review/mandates/{id}/revoke', { path: { id } }),
  history: (id: string) => all(call('get', '/v1/review/history/{id}', { path: { id } })),
};

/** Still going: nobody ended it, and its time has not passed. */
export const live = (i: Invitation) => !i.over && ['awaiting_club', 'awaiting_guardian', 'accepted'].includes(i.state);

/** Whether the next step belongs to the signed-in person. */
export const waitsForMe = (i: Invitation) => live(i) && i.state === 'awaiting_guardian' && i.as === 'guardian';

/** The yes that shows a card: the guardian's, or an adult player's own. */
export const showKind = (p: Player): ConsentKind => (p.adult ? 'show_own_profile' : 'show_profile');
export const kindsOf = (p: Player): ConsentKind[] => [showKind(p), 'ask_previous_club'];

/** The yes that counts right now, if there is one. */
export const consentOf = (p: Player, kind: ConsentKind): Consent | undefined =>
  p.consents?.find((c) => c.kind === kind && !c.withdrawn_at && Date.parse(c.expires_at) > Date.now());

export const playable = (v: Pick<Video, 'status'>) => v.status === 'in_review' || v.status === 'approved';

/** Failed and refused clips don't use up the player's time. */
export const counts = (v: Video) => v.status !== 'failed' && v.status !== 'rejected';

/** Milliseconds of video this player may still add. */
export const roomLeft = (p: Player, meta: Meta) => meta.max_player_seconds * 1000 - (p.videos ?? []).filter(counts).reduce((sum, v) => sum + v.duration_ms, 0);
