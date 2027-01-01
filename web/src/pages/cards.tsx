import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Link, useLoaderData, useNavigate, useRevalidator, useSearchParams } from 'react-router';
import { api, ApiError, type Card, type CardPage, type CardSearch, type Invitation, type Need, type WholeCard } from '../api';
import { digits, height, minutes, weight, wireMonth, years } from '../format';
import { t } from '../lang';
import { Court, Face } from '../ui/art';
import { say } from '../ui/ask';
import { useDraft } from '../ui/draft';
import { Icon } from '../ui/icon';
import { NotFound, Page, useSession } from '../ui/page';
import { Act, Box, Empty, Facts, Field, Go, Note, Pick, Select, showFirstProblem, Tag } from '../ui/parts';
import { SocialLinks } from '../ui/social';
import { Watch } from '../ui/watch';
import { by, categories, days, governorateName, governorates, hands, positions, registrationName, skills } from '../words';
import { DetailsForm } from './invitations';

const texts = ['name', 'category', 'position', 'governorate', 'dominant_hand'] as const,
  numbers = ['min_age', 'max_age', 'min_height_cm'] as const;
type Filters = Partial<Record<(typeof texts)[number] | (typeof numbers)[number], string>>;

const known: Partial<Record<keyof Filters, object>> = { category: categories, position: positions, governorate: governorates, dominant_hand: hands },
  most = { min_age: 100, max_age: 100, min_height_cm: 240 };
const isNumber = (value: string, top: number) => /^\d+$/.test(value) && Number(value) <= top;
/** The filters live in the address, so going back from a card finds the same search. What an address says that the form can't is left out. */
export function searchFrom(params: URLSearchParams): CardSearch {
  const filters: Record<string, string> = {};
  for (const key of texts) {
    const value = params.get(key)?.trim(),
      all = known[key];
    if (value && (all ? Object.hasOwn(all, value) : value.length <= 40)) filters[key] = value;
  }
  for (const key of numbers) {
    const value = params.get(key)?.trim();
    if (value && isNumber(value, most[key])) filters[key] = value;
  }
  return filters as unknown as CardSearch;
}
/** There is room for the filters, the list and a card beside each other, as in style.css. */
const roomy = matchMedia('(min-width: 66rem)');
const any = '-';
const withAny = (all: Partial<Record<string, string>>) => ({ [any]: t('الكل', 'Any'), ...all }) as Record<string, string>;
const sortedGovernorates = Object.fromEntries(Object.keys(governorates).map((g) => [g, governorateName(g)]));

function Search({ start }: { start: Filters }) {
  const [, setParams] = useSearchParams();
  const [f, setF] = useState(start),
    [tried, setTried] = useState(false);
  const set = (key: keyof Filters) => (value: string | undefined) => setF((now) => ({ ...now, [key]: value === any ? undefined : value }));
  const tooFar = (value: string | undefined, top: number) => !!value && !isNumber(value, top);
  const wrong = {
    age: (tooFar(f.min_age, most.min_age) || tooFar(f.max_age, most.max_age)) ? t('اكتب السن بالأرقام', 'Write the age in numbers') : !!f.min_age && !!f.max_age && Number(f.min_age) > Number(f.max_age) && t('أكبر سن لازم يكون بعد أصغر سن', 'The oldest age must be after the youngest'),
    height: tooFar(f.min_height_cm, most.min_height_cm) && t('اكتب الطول بالسنتي، لحد ٢٤٠', 'Write the height in cm, up to 240'),
  };
  function send(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (wrong.age || wrong.height) return showFirstProblem();
    setParams(Object.entries(f).filter((pair): pair is [string, string] => !!pair[1]?.trim()));
  }
  return (
    <form className="stack" role="search" onSubmit={send}>
      <Field label={t('الاسم الأول', 'First name')} value={f.name ?? ''} onChange={set('name')} maxLength={40} type="search" />
      <Pick label={t('الفئة', 'Category')} options={withAny(categories)} value={f.category ?? any} onChange={set('category')} />
      <Select label={t('المركز', 'Position')} options={withAny(positions)} value={f.position ?? any} onChange={set('position')} />
      <div className="pair">
        <Field label={t('السن من', 'Age from')} value={f.min_age ?? ''} onChange={set('min_age')} inputMode="numeric" maxLength={3} error={tried && wrong.age} />
        <Field label={t('لـ', 'to')} value={f.max_age ?? ''} onChange={set('max_age')} inputMode="numeric" maxLength={3} />
      </div>
      <Field
        label={t('الطول من (سم)', 'Height from (cm)')}
        value={f.min_height_cm ?? ''}
        onChange={set('min_height_cm')}
        inputMode="numeric"
        maxLength={3}
        error={tried && wrong.height}
        hint={f.min_height_cm ? t('اللي طوله مش معروف هيظهر برضه', "Players whose height isn't known still appear") : undefined}
      />
      <Select label={t('المحافظة', 'Governorate')} options={withAny(sortedGovernorates)} value={f.governorate ?? any} onChange={set('governorate')} />
      <Pick label={t('الإيد الأساسية', 'Main hand')} options={withAny(hands)} value={f.dominant_hand ?? any} onChange={set('dominant_hand')} />
      <button className="btn main wide">
        <Icon name="find" />
        {t('دوّر', 'Search')}
      </button>
      {!!Object.keys(start).length && (
        <Link to="/cards" className="btn text">
          {t('شيل كل الاختيارات', 'Clear all')}
        </Link>
      )}
    </form>
  );
}

const facts = (c: Card): [string, string | false | undefined][] => [
  [t('السن', 'Age'), years(c.age)],
  [t('الطول', 'Height'), height(c.height_cm)],
  [t('الوزن', 'Weight'), !!c.weight_kg && weight(c.weight_kg)],
  [t('الإيد الأساسية', 'Main hand'), c.dominant_hand && hands[c.dominant_hand]],
  [t('القيد', 'Registration'), registrationName(c)],
  [t('المحافظة', 'Governorate'), governorateName(c.governorate)],
  [t('الفيديو', 'Video'), c.clips ? minutes(c.clips_ms) : t('لسه مفيش', 'None yet')],
];

/** The six places of the design. Empty, in words too, so that nobody reads them as zero. */
const Skills = () => (
  <>
    <p className="quiet small">{t('التقييم لسه ما بدأش لأي لاعب.', "Ratings haven't started for any player yet.")}</p>
    <dl className="skills">
      {skills.map((name) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd className="sr">{t('لسه من غير تقييم', 'Not rated yet')}</dd>
        </div>
      ))}
    </dl>
  </>
);

/** The clubs, in the player's own words and order. */
const Career = ({ of }: { of: NonNullable<WholeCard['clubs']> }) => (
  <ul className="career">
    {of.map((club, i) => (
      <li key={i}>
        <strong>{club.name}</strong>
        <p className="quiet">
          {club.to_year === club.from_year
            ? digits(club.from_year)
            : club.to_year
              ? t(`من ${digits(club.from_year)} لـ ${digits(club.to_year)}`, `${club.from_year} to ${club.to_year}`)
              : t(`من ${digits(club.from_year)} لحد دلوقتي`, `Since ${club.from_year}`)}
          {club.team && t(`، ${club.team}`, `, ${club.team}`)}
        </p>
        {club.achievements && <p>{club.achievements}</p>}
      </li>
    ))}
  </ul>
);
/** The player beside the results. It shows what the list already holds, and opens nothing. */
const Beside = ({ of: c, name }: { of: Card; name: RefObject<HTMLHeadingElement | null> }) => (
  <section className="box beside" aria-label={t(`كارت ${c.first_name}`, `${c.first_name}'s card`)}>
    <div className="row">
      <Face of={c.category} photo={c.photo?.small} />
      <div className="grow">
        <h2 ref={name} tabIndex={-1}>
          {c.first_name}
        </h2>
        <span className="pos">{positions[c.position]}</span>
      </div>
    </div>
    <Facts of={facts(c)} />
    <Go to={`/cards/${c.id}`} look="main">
      {t('افتح الكارت كامل', 'Open the full card')}
      <Icon name="go" />
    </Go>
    <Skills />
  </section>
);

/** The last search and the pages added to it, for coming back from a card. The links to the photos stop after five minutes. */
let last = { search: '', cards: [] as Card[], next: undefined as string | undefined, added: false, chosen: undefined as string | undefined, at: 0 };
const backToSearch = () => (last.search ? `/cards?${last.search}` : '/cards');

export function Cards() {
  const first = useLoaderData<CardPage>(),
    { cards: may } = useSession().me!,
    [params] = useSearchParams();
  const search = params.toString();
  const [more, setMore] = useState(() => (last.search === search && Date.now() - last.at < 300_000 ? last : undefined));
  // Pages that were added belong to one search. The first page may have been asked for again meanwhile.
  const added = more?.search === search && more.added ? more : undefined,
    fresh = new Set(first.cards?.map((c) => c.id));
  const list = [...(first.cards ?? []), ...(added?.cards.filter((c) => !fresh.has(c.id)) ?? [])],
    next = added ? added.next : first.next;
  const [chosen, setChosen] = useState(more?.chosen);
  const shown = list.find((c) => c.id === chosen) ?? list[0];
  const name = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    last = { search, cards: added?.cards ?? [], next: added?.next, added: !!added, chosen, at: added?.at ?? Date.now() };
  }, [search, added, chosen]);
  const filters = searchFrom(params) as unknown as Filters,
    many = Object.keys(filters).length;
  // Always open beside the results on a computer. Above them on a phone, where a search closes it.
  const [open, setOpen] = useState(roomy.matches);
  useEffect(() => {
    const fit = () => roomy.matches && setOpen(true);
    setOpen(roomy.matches);
    roomy.addEventListener('change', fit);
    return () => roomy.removeEventListener('change', fit);
  }, [params]);

  async function load() {
    const page = await api.cards({ ...searchFrom(params), before: next });
    setMore({ search, cards: [...(added?.cards ?? []), ...(page.cards ?? [])], next: page.next, added: true, chosen, at: added?.at ?? Date.now() });
  }
  return (
    <Page title={t('اكتشف', 'Discover')} gold={t('اللاعيبة', 'the players')} short={t('اكتشف', 'Discover')} full lead={t('دوّر بالمركز والسن والطول، وافتح الكارت اللي يعجبك.', 'Search by position, age and height, and open the cards you like.')}>
      {may === 'needs_check' && (
        <Note icon="clock" title={t('بنراجع حسابك الأول', 'We check your account first')}>
          <p>
            {t(
              'كروت اللاعيبة فيها ناس صغيرين، فبنراجع حساب أي حد كبير قبل ما يشوفها. هنبعتلك إشعار أول ما نخلّص. دلوقتي بتشوف كروتك إنت بس.',
              'Some of these players are children, so we check every adult before they see the cards. We will notify you when it is done. For now you see only your own.',
            )}
          </p>
        </Note>
      )}
      {may === 'shut' && <Note title={t('كروت اللاعيبة مقفولة لحسابك. لو شايف إن فيه غلط، ابعت لنا بلاغ.', 'Your account can’t see players’ cards. If you think this is a mistake, send us a report.')} />}
      <div className="finder">
        <details className="box filters" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
          <summary>
            <Icon name="find" />
            {t('البحث', 'Search')}
            {!!many && <Tag>{t(`اختيارات: ${digits(many)}`, `${many} chosen`)}</Tag>}
          </summary>
          <Search key={params.toString()} start={filters} />
        </details>
        <div className="stack">
          {!list.length && (
            <Empty title={many ? t('مفيش لاعيبة بالاختيارات دي', 'No players match') : t('لسه مفيش كروت', 'No cards yet')}>
              {!!many && may === 'open' && <p>{t('جرّب توسّع السن، أو تشيل شرط الطول أو المحافظة.', 'Try a wider age range, or remove the height or governorate.')}</p>}
            </Empty>
          )}
          {!!list.length && (
            <ul className="found" aria-label={t('النتايج', 'Results')}>
              {list.map((c) => (
                <li key={c.id} className={c === shown ? 'on' : undefined}>
                  <Face of={c.category} photo={c.photo?.small} />
                  <div>
                    <Link
                      to={`/cards/${c.id}`}
                      aria-current={roomy.matches && c === shown ? 'true' : undefined}
                      onClick={(e) => {
                        // With room beside the list, a press chooses, as in a mail program. A key with it still opens a new tab.
                        if (c === shown || e.ctrlKey || e.metaKey || e.shiftKey || !roomy.matches) return;
                        e.preventDefault();
                        flushSync(() => setChosen(c.id));
                        name.current?.focus({ preventScroll: true });
                      }}
                    >
                      {c.first_name}
                    </Link>
                    <p className="quiet">
                      {[positions[c.position], years(c.age), governorateName(c.governorate)].join(t('، ', ', '))}
                    </p>
                    <p className={c.clips ? 'has-video' : 'has-video quiet'}>
                      <Icon name="vid" />
                      {c.clips ? t(`فيديو ${minutes(c.clips_ms)}`, `Video ${minutes(c.clips_ms)}`) : t('من غير فيديو', 'No video')}
                    </p>
                  </div>
                  <span className="num">
                    {c.height_cm ? (
                      <>
                        {digits(c.height_cm)} <small>{t('سم', 'cm')}</small>
                      </>
                    ) : (
                      <span className="sr">{t('الطول مش معروف', 'Height not known')}</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {next && (
            <Act does={load}>{t('هات كمان', 'Show more')}</Act>
          )}
        </div>
        {shown && <Beside of={shown} name={name} />}
      </div>
    </Page>
  );
}

/** One player, for anybody with an open account. What only a coach may do stays with their needs. */
export function CardDetails() {
  const c = useLoaderData<WholeCard>(),
    { me } = useSession();
  const [open, setOpen] = useState(0);
  const videos = c.videos ?? [],
    video = videos[open] ?? videos[0],
    coach = me!.mandates?.some((m) => m.kind === 'coach');
  return (
    <Page
      title={c.first_name}
      back={backToSearch()}
      own={
        <div className="hero-card">
          <Face of={c.category} photo={c.photo?.large} />
          <div>
            <span className="pos">{positions[c.position]}</span>
            <p className="big" aria-hidden="true">
              {c.first_name}
            </p>
            <p className="quiet">
              {years(c.age)}
              {t('،', ',')} {governorateName(c.governorate)}
              <br />
              {t('القيد:', 'Registration:')} {registrationName(c)}
            </p>
          </div>
          <dl className="sizes">
            <div>
              <dt>{t('الطول', 'Height')}</dt>
              <dd>
                {c.height_cm ? (
                  <>
                    <em className="num">{digits(c.height_cm)}</em> {t('سم', 'cm')}
                  </>
                ) : (
                  t('مش معروف', 'Not known')
                )}
              </dd>
            </div>
            {!!c.weight_kg && (
              <div>
                <dt>{t('الوزن', 'Weight')}</dt>
                <dd>
                  <em className="num">{digits(c.weight_kg)}</em> {t('كجم', 'kg')}
                </dd>
              </div>
            )}
          </dl>
        </div>
      }
      bottom={
        coach && !c.mine ? (
          <Go to={`/cards/${c.id}/invite`} look="main">
            <Icon name="cal" />
            {t(by(c.category, 'ادعيه لتمرينة', 'ادعيها لتمرينة'), 'Invite to a tryout')}
          </Go>
        ) : undefined
      }
      side={
        <>
          {c.mine && (
            <Note icon="eyeoff" title={t('كده الناس اللي عندها حساب بتشوف الكارت.', 'This is how people with an account see the card.')}>
              <Link to={`/players/${c.id}`}>{t('افتح الكارت عشان تعدّله', 'Open the card to edit it')}</Link>
            </Note>
          )}
          <Box title={t('المكان في الملعب', 'Place on the court')}>
            <Court at={c.position} also={c.other_positions ?? []} />
          </Box>
          <Box title={t('المهارات', 'Skills')}>
            <Skills />
          </Box>
          {!!c.social?.length && (
            <Box title={t('السوشيال ميديا', 'Social media')}>
              <SocialLinks of={c.social} />
            </Box>
          )}
          {!c.mine && (
            <Go to={`/cards/${c.id}/report`} look="text bad">
              <Icon name="flag" />
              {t('بلّغ عن مشكلة في الكارت ده', 'Report a problem with this card')}
            </Go>
          )}
          {c.synthetic && <p className="quiet">{t('كارت وهمي للتجربة، مش شخص حقيقي.', 'A made-up card for the pilot, not a real person.')}</p>}
        </>
      }
    >
      {video ? (
        <Watch key={video.id} video={video} />
      ) : (
        <Note icon="vid">
          <p>{t('لسه مفيش فيديو.', 'No video yet.')}</p>
        </Note>
      )}
      {videos.length > 1 && (
        <Pick
          label={t('الفيديوهات', 'Videos')}
          options={Object.fromEntries(
            videos.map((v, i) => [String(i), t(`فيديو ${digits(i + 1)}، ${minutes(v.duration_ms)}`, `Video ${i + 1}, ${minutes(v.duration_ms)}`)]),
          )}
          value={String(videos.indexOf(video!))}
          onChange={(i) => setOpen(Number(i))}
        />
      )}
      <Box title={t('السيرة الذاتية', 'Player CV')}>
        <p className="quiet">{t(
            by(c.category, 'الأرقام والأندية دي كتبها اللاعب أو أهله. احنا ما قسناهاش ولا اتأكدنا منها.', 'الأرقام والأندية دي كتبتها اللاعبة أو أهلها. احنا ما قسناهاش ولا اتأكدنا منها.'),
            'The player or their family wrote these numbers and clubs. We have not measured or checked them.',
          )}</p>
        <Facts
          of={[
            [t('المركز', 'Position'), positions[c.position]],
            [t(by(c.category, 'بيلعب كمان', 'بتلعب كمان'), 'Also plays'), c.other_positions?.map((p) => positions[p]).join(t('، ', ', '))],
            [t('السن', 'Age'), years(c.age)],
            [t('الطول', 'Height'), height(c.height_cm)],
            [t('الوزن', 'Weight'), c.weight_kg ? weight(c.weight_kg) : t('مش مكتوب', 'Not given')],
            [t('الطول اتقاس في', 'Height measured in'), c.height_measured_in && wireMonth(`${c.height_measured_in}-01`)],
            [t('الإيد الأساسية', 'Main hand'), c.dominant_hand && hands[c.dominant_hand]],
            [t('القيد', 'Registration'), registrationName(c)],
            [t('أقوى حاجة', 'Strengths'), c.strengths?.join(t('، ', ', '))],
            [t('السفر لحد', 'Can travel to'), c.travel],
            [t('أيام مناسبة للتمرينة', 'Days that suit a tryout'), c.training_days?.map((d) => (days as Record<string, string>)[d]).join(t('، ', ', '))],
          ]}
        />
        <h3>{t(by(c.category, 'الأندية اللي لعب فيها', 'الأندية اللي لعبت فيها'), 'Clubs played for')}</h3>
        {!!c.clubs?.length && <Career of={c.clubs} />}
        {(c.experience || !c.clubs?.length) && <p>{c.experience || t('لسه مش مكتوبة', 'Not given yet')}</p>}
      </Box>
    </Page>
  );
}

/** A need the coach already has that shows this player. */
const shows = (n: Need, club: string, c: WholeCard) =>
  n.open &&
  n.club_id === club &&
  n.category === c.category &&
  (n.position === c.position || !!c.other_positions?.includes(n.position)) &&
  n.min_age <= c.age &&
  c.age <= n.max_age &&
  (!n.min_height_cm || !c.height_cm || n.min_height_cm <= c.height_cm);

const liveTo = (all: Invitation[], player: string) =>
  all.find((i) => i.as === 'coach' && i.player?.id === player && !i.over && ['awaiting_club', 'awaiting_guardian', 'accepted'].includes(i.state));

/**
 * An invitation straight from the card. The server ties each one to a need, which
 * is what lets the coach see the player, so one is found or made from the card
 * when the invitation is sent, and not before. The answer to a press can be lost,
 * so the next press looks first for what the one before it left behind.
 */
export function InviteFromCard() {
  const { c, needs, invitations } = useLoaderData<{ c: WholeCard; needs: Need[]; invitations: Invitation[] }>(),
    clubs = useSession().me!.mandates?.filter((m) => m.kind === 'coach') ?? [],
    navigate = useNavigate(),
    { revalidate } = useRevalidator(),
    pressed = useRef(false),
    made = useRef<Need[]>([]),
    chosen = useDraft(`invite-club:${c.id}`, { club: clubs[0]?.club_id ?? '' }),
    club = clubs.find((m) => m.club_id === chosen.value.club)?.club_id ?? clubs[0]?.club_id ?? '';
  if (!clubs.length || c.mine) return <NotFound />;
  const live = liveTo(invitations, c.id),
    adult = c.age >= 18;
  return (
    <Page title={t(`دعوة ${c.first_name}`, `Invite ${c.first_name}`)} back={`/cards/${c.id}`} full docked={!live}>
      {live ? (
        <Note icon="cal" title={t('دعوتك موجودة', 'You have already invited them')}>
          <Link to={`/invitations/${live.id}`}>{t('افتح الدعوة', 'Open the invitation')}</Link>
        </Note>
      ) : (
        <>
          {clubs.length > 1 && (
            <Box>
              <Select label={t('النادي', 'Club')} options={Object.fromEntries(clubs.map((m) => [m.club_id, m.club_name]))} value={club} onChange={(club) => chosen.setValue({ club })} />
            </Box>
          )}
          <DetailsForm
            name={`invite-card:${c.id}`}
            adult={adult}
            send={async (details) => {
              const before = pressed.current && liveTo(await api.invitations(), c.id);
              pressed.current = true;
              if (before) {
                chosen.forget();
                say(t('دعوتك كانت وصلت من أول مرة. راجع تفاصيلها.', 'Your first try had already gone through. Check its details.'));
                return navigate(`/invitations/${before.id}`, { replace: true });
              }
              let need = [...made.current, ...needs].find((n) => shows(n, club, c));
              if (!need) {
                need = await api.createNeed({ club_id: club, category: c.category, position: c.position, min_age: c.age, max_age: c.age, note: '' });
                made.current.push(need);
              }
              let sent;
              try {
                sent = await api.invite(need.id, c.id, details);
              } catch (e) {
                if (!(e instanceof ApiError) || e.status !== 404) throw e;
                made.current = []; // The player or the need changed meanwhile.
                await revalidate();
                throw new ApiError(404, 'cannot_invite');
              }
              chosen.forget();
              say(adult ? t(by(c.category, 'الدعوة راحت للاعب', 'الدعوة راحت للاعبة'), 'The invitation went to the player') : t('الدعوة راحت لولي الأمر', 'The invitation went to the guardian'));
              await navigate(`/invitations/${sent.id}`, { replace: true });
            }}
          >
            {t('ابعت الدعوة', 'Send the invitation')}
          </DetailsForm>
        </>
      )}
    </Page>
  );
}
