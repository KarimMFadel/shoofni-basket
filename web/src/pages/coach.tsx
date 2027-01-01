import { useState } from 'react';
import { Link, useLoaderData, useNavigate, useParams, useRevalidator } from 'react-router';
import { api, type Candidate, type Decision, type Need, type NeedInput } from '../api';
import { digits, height, minutes, remaining, wireMonth, years } from '../format';
import { t } from '../lang';
import { Court, CourtPick, Face } from '../ui/art';
import { askText, say, sure } from '../ui/ask';
import { useDraft } from '../ui/draft';
import { Icon, type IconName } from '../ui/icon';
import { NotFound, Page, useSession } from '../ui/page';
import { Act, Box, CardFacts, Check, Empty, Field, Form, Go, Note, Pick, Select, showFirstProblem, Submit, Tag } from '../ui/parts';
import { Watch } from '../ui/watch';
import { by, categories, decisionName, decisions, decisionTones, governorateName, positions, registrationName } from '../words';
import { DetailsForm } from './invitations';

const Answer = ({ of: c }: { of: Candidate }) => c.response && <Tag tone={decisionTones[c.response.decision]}>{decisionName(c.response.decision, c.category)}</Tag>;
/** With 0, this means all ages. */
const oldest = 100;
const ages = (n: Need) =>
  n.min_age === 0 && n.max_age === oldest
    ? t('كل الأعمار', 'All ages')
    : n.min_age === n.max_age
      ? years(n.min_age)
      : t(`من ${digits(n.min_age)} لـ ${digits(n.max_age)} سنة`, `${digits(n.min_age)} to ${digits(n.max_age)} years old`);

/** What the coach is looking for. */
export function Needs() {
  const needs = useLoaderData<Need[]>();
  if (!needs.length)
    return (
      <Page title={t('احتياجاتي', 'My needs')}>
        <Empty title={t('محتاج لاعب في مركز إيه؟', 'Which position do you need?')}>
          <p>{t('اكتب المركز والسن، وهتشوف اللاعيبة المناسبين بس.', 'Write the position and age, and see only the players who fit.')}</p>
          <Go to="/needs/new" look="main">
            {t('اكتب احتياج', 'Post a need')}
          </Go>
        </Empty>
      </Page>
    );
  return (
    <Page
      title={t('احتياجاتي', 'My needs')}
      full
      end={
        <Go to="/needs/new" look="main">
          <Icon name="plus" />
          {t('احتياج جديد', 'New need')}
        </Go>
      }
    >
      <div className="g3">
        {needs.map((n) => {
          const inside = (
            <>
              <span className="pos">{positions[n.position]}</span>
              <h2>{ages(n)}</h2>
              <p>
                {[categories[n.category], n.min_height_cm && t(`من ${height(n.min_height_cm)}`, `${height(n.min_height_cm)} or taller`)]
                  .filter(Boolean)
                  .join(t('، ', ', '))}
              </p>
              {n.note && <p className="quiet">{n.note}</p>}
              {n.open ? <Left of={n} /> : <Tag>{t('اتقفل', 'Closed')}</Tag>}
            </>
          );
          return n.open ? (
            <Link key={n.id} to={`/needs/${n.id}`} className="box">
              {inside}
            </Link>
          ) : (
            <div key={n.id} className="box closed">
              {inside}
            </div>
          );
        })}
      </div>
    </Page>
  );
}

export function NewNeed() {
  const coaching = useSession().me!.mandates?.filter((m) => m.kind === 'coach') ?? [],
    navigate = useNavigate();
  const draft = useDraft('need', {
    club_id: coaching[0]?.club_id ?? '',
    category: undefined as NeedInput['category'] | undefined,
    position: undefined as NeedInput['position'] | undefined,
    allAges: true,
    min_age: '',
    max_age: '',
    height: '',
    note: '',
  });
  const { value: f, setValue: setF } = draft;
  const [tried, setTried] = useState(false);
  const at = <K extends keyof typeof f>(key: K) => ({
    value: f[key],
    onChange: (value: (typeof f)[K]) => setF((now) => ({ ...now, [key]: value })),
  });
  const least = Number(f.height),
    from = Number(f.min_age || 0),
    to = Number(f.max_age || oldest),
    isAge = (n: number) => Number.isInteger(n) && n >= 0 && n <= oldest;
  const wrong = {
    position: !f.position && t('اختار المركز', 'Choose the position'),
    category: !f.category && t('اختار بنين ولا بنات', 'Choose boys or girls'),
    min_age: !f.allAges && !isAge(from) && t('اكتب السن بالأرقام', 'Write the age in numbers'),
    max_age:
      !f.allAges && !isAge(to)
        ? t('اكتب السن بالأرقام', 'Write the age in numbers')
        : !f.allAges && from > to && t('أكبر سن لازم يكون بعد أصغر سن', 'The oldest age must be after the youngest'),
    height: !!f.height && !(Number.isInteger(least) && least >= 50 && least <= 240) && t('اكتب الطول بالسنتي، من ٥٠ لـ ٢٤٠', 'Write the height in cm, from 50 to 240'),
  };
  const shown: Partial<typeof wrong> = tried ? wrong : {};

  async function save() {
    setTried(true);
    if (Object.values(wrong).some(Boolean)) return showFirstProblem();
    const need = await api.createNeed({
      club_id: f.club_id,
      category: f.category!,
      position: f.position!,
      min_age: f.allAges ? 0 : from,
      max_age: f.allAges ? oldest : to,
      min_height_cm: f.height ? least : undefined,
      note: f.note.trim(),
    });
    draft.forget();
    await navigate(`/needs/${need.id}`, { replace: true });
  }
  return (
    <Page title={t('احتياج جديد', 'New need')} back="/needs" full docked>
      {draft.note}
      <Form does={save} className="cols two">
        {(busy) => (
          <>
            <Box title={t('المركز', 'Position')}>
              <CourtPick label={t('المركز', 'Position')} error={shown.position} {...at('position')} />
            </Box>
            <div className="side">
              <Box>
                {coaching.length > 1 && (
                  <Select label={t('النادي', 'Club')} options={Object.fromEntries(coaching.map((m) => [m.club_id, m.club_name]))} {...at('club_id')} />
                )}
                <Pick label={t('الفئة', 'Category')} options={categories} error={shown.category} {...at('category')} />
                <Check checked={f.allAges} onChange={at('allAges').onChange}>
                  {t('كل الأعمار', 'All ages')}
                </Check>
                {!f.allAges && (
                  <div className="stack fields">
                    <Field label={t('أصغر سن', 'Youngest age')} inputMode="numeric" maxLength={3} error={shown.min_age} {...at('min_age')} />
                    <Field label={t('أكبر سن', 'Oldest age')} inputMode="numeric" maxLength={3} error={shown.max_age} {...at('max_age')} />
                  </div>
                )}
              </Box>
              <Box title={t('اختياري', 'Optional')}>
                <Field
                  label={t('أقل طول بالسنتي', 'Minimum height in cm')}
                  inputMode="numeric"
                  maxLength={3}
                  hint={t('اللي طوله مش معروف هيظهر برضه', "Players whose height isn't known still appear")}
                  error={shown.height}
                  {...at('height')}
                />
                <Field label={t('ملاحظة ليك', 'A note for you')} hint={t('إنت بس اللي بتشوفها', 'Only you see it')} lines={2} maxLength={500} {...at('note')} />
              </Box>
              <div className="dock">
                <Submit busy={busy}>{t('شوف اللاعيبة المناسبين', 'See players who fit')}</Submit>
              </div>
            </div>
          </>
        )}
      </Form>
    </Page>
  );
}

interface Data {
  need: Need;
  candidates: Candidate[];
}

/** What the title says about how many fit. */
function fits(n: number, category: Need['category']): [title: string, gold?: string] {
  const yours = t('لاحتياجك', 'your need');
  if (!n) return [t('المناسبين', 'Players who fit'), yours];
  if (n === 1) return [t(by(category, 'لاعب واحد مناسب', 'لاعبة واحدة مناسبة'), '1 player fits'), yours];
  if (n === 2) return [t('اتنين مناسبين', '2 players fit'), yours];
  return [t(n <= 10 ? `${digits(n)} مناسبين` : `${digits(n)} ${by(category, 'لاعب مناسب', 'لاعبة مناسبة')}`, `${n} players fit`), yours];
}
const wanted = (n: Need) =>
  [positions[n.position], categories[n.category], ages(n), n.min_height_cm && t(`من ${height(n.min_height_cm)}`, `${height(n.min_height_cm)} or taller`)]
    .filter(Boolean)
    .join(t('، ', ', '));
const Left = ({ of: n }: { of: Need }) => <Tag tone={Date.parse(n.reply_by) < Date.now() ? 'bad' : 'wait'}>{remaining(n.reply_by)}</Tag>;
const length = (c: Candidate) => c.videos?.length && minutes(c.videos.reduce((sum, v) => sum + v.duration_ms, 0));

function PlayerCard({ of: c, to }: { of: Candidate; to: string }) {
  const clip = length(c);
  return (
    <article className="pc">
      <div className="im">
        <Face of={c.category} photo={c.photo?.large} />
        <span className="pos">{positions[c.position]}</span>
        {clip && (
          <span className="clip" aria-hidden="true">
            <Icon name="play" />
            {clip}
          </span>
        )}
        <div className="name">
          <h3>{c.first_name}</h3>
          <span className="city">
            <Icon name="pin" />
            {governorateName(c.governorate)}
          </span>
        </div>
      </div>
      <dl>
        <div>
          <dt>{t('السن', 'Age')}</dt>
          <dd>{digits(c.age)}</dd>
        </div>
        <div>
          <dt>{t('الطول', 'Height')}</dt>
          <dd>{height(c.height_cm)}</dd>
        </div>
      </dl>
      <div className="foot">
        <span className="quiet">
          {t('القيد:', 'Registration:')} <b>{registrationName(c)}</b>
          <br />
          {t('الفيديو:', 'Video:')} <b>{clip || t('لسه مفيش', 'None yet')}</b>
        </span>
        <Answer of={c} />
        <Link to={to} className="open">
          {t('افتح الكارت', 'Open card')}
          <span className="sr">
            {' '}
            {t('بتاع', 'for')} {c.first_name}
          </span>
        </Link>
      </div>
    </article>
  );
}

/** Players who fit one need. The unanswered ones come first. */
export function Candidates() {
  const { need, candidates } = useLoaderData<Data>(),
    navigate = useNavigate();
  const waiting = candidates.filter((c) => !c.response),
    answered = candidates.filter((c) => c.response);
  const [title, gold] = fits(candidates.length, need.category);
  const cards = (list: Candidate[]) => (
    <div className="g3">
      {list.map((c) => (
        <PlayerCard key={c.id} of={c} to={`/needs/${need.id}/players/${c.id}`} />
      ))}
    </div>
  );
  return (
    <Page
      title={title}
      gold={gold}
      short={t('المناسبين', 'Players who fit')}
      back="/needs"
      full
      lead={wanted(need)}
      end={
        <div className="wrap">
          <Left of={need} />
          <Act
            look="text bad"
            does={async () => {
              if (
                !(await sure(
                  t('تقفل الاحتياج؟', 'Close the need?'),
                  t('مش هتشوف لاعيبته تاني. الدعوات اللي بعتها هتفضل زي ما هي.', "You won't see its players again. The invitations you sent stay as they are."),
                  t('اقفله', 'Close it'),
                ))
              )
                return;
              await api.closeNeed(need.id);
              await navigate('/needs', { replace: true });
            }}
          >
            {t('اقفل الاحتياج', 'Close the need')}
          </Act>
        </div>
      }
    >
      {!candidates.length && (
        <Empty title={t('مفيش لاعيبة مناسبين دلوقتي', 'No players fit right now')}>
          <p>{t('جرّب توسّع السن أو تشيل شرط الطول في احتياج جديد.', 'Try a wider age range or no minimum height in a new need.')}</p>
        </Empty>
      )}
      {!!waiting.length && (
        <>
          <h2>
            {t('مستنيين ردك:', 'Waiting for your answer:')} {digits(waiting.length)}
          </h2>
          {cards(waiting)}
        </>
      )}
      {!!answered.length && (
        <>
          <h2>
            {t('رديت عليهم:', 'Answered:')} {digits(answered.length)}
          </h2>
          {cards(answered)}
        </>
      )}
    </Page>
  );
}

function useCandidate() {
  const { need, candidates } = useLoaderData<Data>(),
    { player } = useParams();
  return { need, candidates, c: candidates.find((c) => c.id === player), here: `/needs/${need.id}/players/${player}` };
}

const share = (value: number, low: number, high: number) => `${((value - low) / (high - low)) * 100}%`;

/** The height in large, on a ruler beside what the coach asked for. */
function Height({ of: c, least }: { of: Candidate; least?: number | null }) {
  const tall = c.height_cm;
  if (!tall)
    return (
      <div className="tall">
        <p className="num unknown">{t('الطول مش معروف', 'Height not known')}</p>
      </div>
    );
  // From 15 below what is needed to 20 above it, or wider when the player is outside that.
  const low = Math.min(tall - 5, (least ?? tall) - 15),
    high = Math.max(tall + 5, (least ?? tall) + 20);
  return (
    <div className="tall">
      <p className="num">
        <em>{digits(tall)}</em> <small>{t('سم', 'cm')}</small>
      </p>
      {!!least && (
        <div
          className="ruler"
          role="img"
          aria-label={t(`الطول ${digits(tall)}، والمطلوب ${digits(least)} أو أكتر`, `Height ${digits(tall)}, needed ${digits(least)} or taller`)}
        >
          <i style={{ width: share(tall, low, high) }} />
          <u style={{ insetInlineStart: share(least, low, high) }}>
            <span>
              {t('المطلوب', 'Needed')} {digits(least)}
            </span>
          </u>
        </div>
      )}
      {c.height_measured_on && (
        <p className="quiet">
          {t('اتقاس في', 'Measured in')} {wireMonth(c.height_measured_on)}
        </p>
      )}
    </div>
  );
}

const answerIcons: Record<Decision, IconName> = { trial: 'cal', question: 'ask', save: 'save', decline: 'no' };

/** One player as the coach sees them, with the four answers always in reach. */
export function CandidatePage() {
  const { need, candidates, c, here } = useCandidate(),
    navigate = useNavigate(),
    { revalidate } = useRevalidator();
  const [open, setOpen] = useState(0);
  if (!c) return <NotFound />;
  const videos = c.videos ?? [],
    video = videos[open] ?? videos[0],
    mine = c.response;
  const others = candidates.filter((x) => x.id !== c.id && !x.response).slice(0, 3);

  async function answer(decision: Decision) {
    if (decision === 'trial') return navigate(`${here}/invite`);
    const old = mine?.note ?? '';
    const note =
      decision === 'question'
        ? await askText({
            title: t('محتاج تعرف إيه؟', 'What do you need to know?'),
            body: t('دي ملاحظة ليك إنت، ومش بتتبعت لحد.', 'This is a note for you. Nobody is sent it.'),
            yes: t('احفظ', 'Save'),
            text: {
              hint: t(by(c!.category, 'مثال: عايز أشوف دفاعه', 'مثال: عايز أشوف دفاعها'), 'Example: I want to see more defence'),
              start: old,
              needed: true,
              max: 500,
            },
          })
        : decision === 'decline'
          ? await askText({
              title: t(by(c!.category, 'ليه مش مناسب؟ (اختياري)', 'ليه مش مناسبة؟ (اختياري)'), 'Why not? (optional)'),
              yes: decisionName('decline', c!.category),
              text: { hint: t('إنت بس اللي هتقرا ده', 'Only you will read this'), start: old, max: 500 },
            })
          : old;
    if (note === null) return;
    await api.respond(need.id, c!.id, decision, note);
    await revalidate();
  }
  return (
    <Page
      key={c.id}
      title={c.first_name}
      back={`/needs/${need.id}`}
      strip={
        <>
          <span>
            {t('احتياجك:', 'Your need:')} {wanted(need)}
          </span>
          <Left of={need} />
        </>
      }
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
          <Height of={c} least={need.min_height_cm} />
        </div>
      }
      bottom={
        <div className="answers" role="group" aria-label={t('ردك', 'Your answer')}>
          {(Object.keys(decisions) as Decision[]).map((d) => (
            <Act key={d} look={d === 'trial' && mine?.decision !== d ? 'main' : ''} aria-pressed={mine?.decision === d} does={async () => answer(d)}>
              <Icon name={answerIcons[d]} />
              {decisionName(d, c.category)}
            </Act>
          ))}
        </div>
      }
      side={
        <>
          {mine && (
            <div className="stack tight">
              <Answer of={c} />
              {mine.note && (
                <p>
                  {t('ملاحظتك:', 'Your note:')} {mine.note}
                </p>
              )}
            </div>
          )}
          <p className="quiet">
            {c.adult
              ? t('ردك بيتحفظ عندك إنت. اللاعب بيوصله الدعوة بس.', 'Your answer stays with you. The player only gets an invitation, if you send one.')
              : t('ردك بيتحفظ عندك إنت. ولي الأمر بيوصله الدعوة بس.', 'Your answer stays with you. The guardian only gets an invitation, if you send one.')}
          </p>
          <Box title={t('المكان في الملعب', 'Place on the court')}>
            <Court at={c.position} />
          </Box>
          {!!others.length && <h2>{t('كمان مناسبين لاحتياجك', 'Also fit your need')}</h2>}
          {others.map((o) => (
            <Link key={o.id} to={`/needs/${need.id}/players/${o.id}`} className="box other">
              <Face of={o.category} photo={o.photo?.small} />
              <span>
                <b>{o.first_name}</b>
                <br />
                <span className="quiet">
                  {years(o.age)}
                  {t('،', ',')} {positions[o.position]}
                </span>
              </span>
              <span className="num">{o.height_cm && digits(o.height_cm)}</span>
            </Link>
          ))}
          <Go to={`${here}/report`} look="text bad">
            <Icon name="flag" />
            {t('بلّغ عن مشكلة في الكارت ده', 'Report a problem with this card')}
          </Go>
          {c.synthetic && <p className="quiet">{t('كارت وهمي للتجربة، مش شخص حقيقي.', 'A made-up card for the pilot, not a real person.')}</p>}
        </>
      }
    >
      {video ? (
        <Watch key={video.id} video={video} />
      ) : (
        <Note icon="vid">
          <p>{t('لسه مفيش فيديو. تقدر تحفظه لبعدين وترجع له.', 'No video yet. You can save the player for later and come back.')}</p>
        </Note>
      )}
      {videos.length > 1 && (
        <Pick
          label={t('الفيديوهات', 'Videos')}
          options={Object.fromEntries(
            videos.map((v, i) => [String(i), t(`فيديو ${digits(i + 1)}، ${minutes(v.duration_ms)}`, `Video ${digits(i + 1)}, ${minutes(v.duration_ms)}`)]),
          )}
          value={String(videos.indexOf(video!))}
          onChange={(i) => setOpen(Number(i))}
        />
      )}
      <Box title={t(`عن ${c.first_name}`, `About ${c.first_name}`)}>
        <CardFacts
          of={c}
          more={[
            [
              t('النادي السابق', 'Previous club'),
              c.adult
                ? c.may_ask_previous_club
                  ? t('اللاعب موافق إنك تسأل هناك', 'The player agrees that you can ask there')
                  : t('اللاعب لسه ما وافقش إنك تسأل هناك', "The player hasn't agreed to you asking there")
                : c.may_ask_previous_club
                  ? t('ولي الأمر موافق إنك تسأل هناك', 'The guardian agrees that you can ask there')
                  : t('ولي الأمر لسه ما وافقش إنك تسأل هناك', "The guardian hasn't agreed to you asking there"),
            ],
          ]}
        />
      </Box>
    </Page>
  );
}

export function Invite() {
  const { need, c, here } = useCandidate(),
    navigate = useNavigate();
  if (!c) return <NotFound />;
  return (
    <Page title={t(`دعوة ${c.first_name}`, `Invite ${c.first_name}`)} back={here} full docked>
      <DetailsForm
        name={`invite:${need.id}:${c.id}`}
        adult={c.adult}
        send={async (details) => {
          await api.invite(need.id, c.id, details);
          say(c.adult ? t('الدعوة راحت للاعب', 'The invitation went to the player') : t('الدعوة راحت لولي الأمر', 'The invitation went to the guardian'));
          await navigate(here, { replace: true });
        }}
      >
        {t('ابعت الدعوة', 'Send the invitation')}
      </DetailsForm>
    </Page>
  );
}
