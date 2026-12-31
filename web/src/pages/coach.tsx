import { useState } from 'react';
import { Link, useLoaderData, useNavigate, useParams, useRevalidator } from 'react-router';
import { api, type Candidate, type Decision, type Need, type NeedInput } from '../api';
import { digits, height, minutes, remaining, wireDay, years } from '../format';
import { t } from '../lang';
import { Court, CourtPick, Face } from '../ui/art';
import { askText, say, sure } from '../ui/ask';
import { Icon, type IconName } from '../ui/icon';
import { NotFound, Page, useSession } from '../ui/page';
import { Act, Box, CardFacts, Empty, Field, Form, Go, Note, Pick, Select, showFirstProblem, Submit, Tag } from '../ui/parts';
import { Watch } from '../ui/watch';
import { categories, decisions, decisionTones, governorateName, positions, registrations } from '../words';
import { DetailsForm } from './invitations';

const Answer = ({ of }: { of: Decision }) => <Tag tone={decisionTones[of]}>{decisions[of]}</Tag>;
const ages = (n: Need) => (n.min_age === n.max_age ? years(n.min_age) : t(`من ${digits(n.min_age)} لـ ${digits(n.max_age)} سنة`, `${digits(n.min_age)} to ${digits(n.max_age)} years old`));

/** What the coach is looking for. */
export function Needs() {
  const needs = useLoaderData<Need[]>();
  if (!needs.length)
    return (
      <Page title={t('احتياجاتي', 'My needs')}>
        <Empty title={t('محتاج لاعب في مركز إيه؟', 'Which position do you need?')}>
          <p>{t('اكتب المركز والسن، وهتشوف اللاعيبة المناسبين بس.', 'Write the position and age, and see only the players who fit.')}</p>
          <Go to="/needs/new" look="main">
            {t('اكتب احتياج', 'Write a need')}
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
              <p>{[categories[n.category], n.min_height_cm && t(`من ${height(n.min_height_cm)}`, `${height(n.min_height_cm)} or taller`)].filter(Boolean).join(t('، ', ', '))}</p>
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

const ageOptions = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 6), years(i + 6)]));

export function NewNeed() {
  const coaching = useSession().me!.mandates?.filter((m) => m.kind === 'coach') ?? [],
    navigate = useNavigate();
  const [f, setF] = useState({
    club_id: coaching[0]?.club_id ?? '',
    category: undefined as NeedInput['category'] | undefined,
    position: undefined as NeedInput['position'] | undefined,
    min_age: '14',
    max_age: '16',
    height: '',
    note: '',
  });
  const [tried, setTried] = useState(false);
  const at = <K extends keyof typeof f>(key: K) => ({
    value: f[key],
    onChange: (value: (typeof f)[K]) => setF((now) => ({ ...now, [key]: value })),
  });
  const least = Number(f.height);
  const wrong = {
    position: !f.position && t('اختار المركز', 'Choose the position'),
    category: !f.category && t('اختار بنين ولا بنات', 'Choose boys or girls'),
    max_age: Number(f.min_age) > Number(f.max_age) && t('أكبر سن لازم يكون بعد أصغر سن', 'The oldest age must be after the youngest'),
    height: !!f.height && !(Number.isInteger(least) && least >= 100 && least <= 240) && t('اكتب الطول بالسنتي، من ١٠٠ لـ ٢٤٠', 'Write the height in cm, from 100 to 240'),
  };
  const shown: Partial<typeof wrong> = tried ? wrong : {};

  async function save() {
    setTried(true);
    if (Object.values(wrong).some(Boolean)) return showFirstProblem();
    const need = await api.createNeed({
      club_id: f.club_id,
      category: f.category!,
      position: f.position!,
      min_age: Number(f.min_age),
      max_age: Number(f.max_age),
      min_height_cm: f.height ? least : undefined,
      note: f.note.trim(),
    });
    await navigate(`/needs/${need.id}`, { replace: true });
  }
  return (
    <Page title={t('احتياج جديد', 'New need')} back="/needs" full docked>
      <Form does={save} className="cols two">
        {(busy) => (
          <>
            <Box title={t('المركز', 'Position')}>
              <CourtPick label={t('اللاعب هيلعب فين؟', 'Where will the player play?')} error={shown.position} {...at('position')} />
            </Box>
            <div className="side">
              <Box>
                {coaching.length > 1 && <Select label={t('النادي', 'Club')} options={Object.fromEntries(coaching.map((m) => [m.club_id, m.club_name]))} {...at('club_id')} />}
                <Pick label={t('الفئة', 'Category')} options={categories} error={shown.category} {...at('category')} />
                <div className="pair">
                  <Select label={t('أصغر سن', 'Youngest age')} options={ageOptions} {...at('min_age')} />
                  <Select label={t('أكبر سن', 'Oldest age')} options={ageOptions} error={shown.max_age} {...at('max_age')} />
                </div>
              </Box>
              <Box title={t('اختياري', 'Optional')}>
                <Field label={t('أقل طول بالسنتي', 'Least height in cm')} inputMode="numeric" maxLength={3} hint={t('اللي طوله مش معروف هيظهر برضه', "Players whose height isn't known still show")} error={shown.height} {...at('height')} />
                <Field label={t('ملاحظة ليك', 'Note to yourself')} lines={2} maxLength={500} {...at('note')} />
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
function fits(n: number): [title: string, gold?: string] {
  if (!n) return [t('المناسبين', 'Players who fit'), t('لاحتياجك', 'your need')];
  if (n === 1) return [t('لاعب واحد مناسب', '1 player fits'), t('لاحتياجك', 'your need')];
  if (n === 2) return [t('اتنين مناسبين', '2 players fit'), t('لاحتياجك', 'your need')];
  return [n <= 10 ? t(`${digits(n)} مناسبين`, `${digits(n)} players fit`) : t(`${digits(n)} لاعب مناسب`, `${digits(n)} players fit`), t('لاحتياجك', 'your need')];
}
const wanted = (n: Need) => [positions[n.position], categories[n.category], ages(n), n.min_height_cm && t(`من ${height(n.min_height_cm)}`, `${height(n.min_height_cm)} or taller`)].filter(Boolean).join(t('، ', ', '));
const Left = ({ of: n }: { of: Need }) => <Tag tone={Date.parse(n.reply_by) < Date.now() ? 'bad' : 'wait'}>{remaining(n.reply_by)}</Tag>;
const length = (c: Candidate) => c.videos?.length && minutes(c.videos.reduce((sum, v) => sum + v.duration_ms, 0));

function PlayerCard({ of: c, to }: { of: Candidate; to: string }) {
  const clip = length(c);
  return (
    <article className="pc">
      <div className="im">
        <Face of={c.category} />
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
          {t('القيد:', 'Registration:')} <b>{registrations[c.registration]}</b>
          <br />
          {t('الفيديو:', 'Video:')} <b>{clip || t('لسه مفيش', 'None yet')}</b>
        </span>
        {c.response && <Answer of={c.response.decision} />}
        <Link to={to} className="open">
          {t('افتح الكارت', 'Open card')}<span className="sr"> {t('بتاع', 'for')} {c.first_name}</span>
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
  const [title, gold] = fits(candidates.length);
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
              if (!(await sure(t('تقفل الاحتياج؟', 'Close the need?'), t('مش هتشوف لاعيبته تاني. الدعوات اللي بعتها هتفضل زي ما هي.', "You won't see its players again. The invitations you sent stay as they are."), t('اقفله', 'Close it')))) return;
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
          <p>{t('جرّب توسّع السن أو تشيل شرط الطول في احتياج جديد.', 'Try a wider age, or leave out the height, in a new need.')}</p>
        </Empty>
      )}
      {!!waiting.length && (
        <>
          <h2>{t('مستنيين ردك:', 'Waiting for your answer:')} {digits(waiting.length)}</h2>
          {cards(waiting)}
        </>
      )}
      {!!answered.length && (
        <>
          <h2>{t('رديت عليهم:', 'Answered:')} {digits(answered.length)}</h2>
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
        <p className="when">{t('الطول مش معروف', 'Height not known')}</p>
      </div>
    );
  const low = Math.min(tall, least ?? tall) - 20,
    high = Math.max(tall, least ?? tall) + 15;
  return (
    <div className="tall">
      <p className="num">
        <em>{digits(tall)}</em> <small>{t('سم', 'cm')}</small>
      </p>
      <div className="ruler" role="img" aria-label={least ? t(`الطول ${digits(tall)}، والمطلوب من ${digits(least)}`, `Height ${digits(tall)}, needed ${digits(least)} or more`) : t(`الطول ${digits(tall)}`, `Height ${digits(tall)}`)}>
        <i style={{ width: share(tall, low, high) }} />
        {!!least && (
          <u style={{ insetInlineStart: share(least, low, high) }}>
            <span>{t('المطلوب', 'Needed')} {digits(least)}</span>
          </u>
        )}
      </div>
      {c.height_measured_on && <p className="quiet">{t('ولي الأمر كتبه، واتقاس', 'Written by the guardian, measured')} {wireDay(c.height_measured_on)}</p>}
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
        ? await askText({ title: t('محتاج تعرف إيه؟', 'What do you need to know?'), yes: t('احفظ', 'Save'), text: { hint: t('مثال: عايز أشوف دفاعه', "Example: I'd like to see their defence"), start: old, needed: true, max: 500 } })
        : decision === 'decline'
          ? await askText({ title: t('ليه مش مناسب؟ (اختياري)', 'Why not? (optional)'), yes: t('مش مناسب', 'Not a fit'), text: { hint: t('إنت بس اللي هتقرا ده', 'Only you will read this'), start: old, max: 500 } })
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
          <span>{t('احتياجك:', 'Your need:')} {wanted(need)}</span>
          <Left of={need} />
        </>
      }
      own={
        <div className="hero-card">
          <Face of={c.category} />
          <div>
            <span className="pos">{positions[c.position]}</span>
            <p className="big" aria-hidden="true">
              {c.first_name}
            </p>
            <p className="quiet">
              {years(c.age)}{t('،', ',')} {governorateName(c.governorate)}
              <br />
              {t('القيد:', 'Registration:')} {registrations[c.registration]}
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
              {decisions[d]}
            </Act>
          ))}
        </div>
      }
      side={
        <>
          {mine && (
            <div className="stack tight">
              <Answer of={mine.decision} />
              {mine.note && <p>{t('ملاحظتك:', 'Your note:')} {mine.note}</p>}
            </div>
          )}
          <p className="quiet">{t('الدعوة بتروح للنادي يأكدها، وبعدها ولي الأمر يقرر.', 'The invitation goes to the club to confirm, then the guardian decides.')}</p>
          <Box title={t('المكان في الملعب', 'Place on the court')}>
            <Court at={c.position} />
          </Box>
          {!!others.length && <h2>{t('كمان مناسبين لاحتياجك', 'Also fit your need')}</h2>}
          {others.map((o) => (
            <Link key={o.id} to={`/needs/${need.id}/players/${o.id}`} className="box other">
              <Face of={o.category} />
              <span>
                <b>{o.first_name}</b>
                <br />
                <span className="quiet">
                  {years(o.age)}{t('،', ',')} {positions[o.position]}
                </span>
              </span>
              <span className="num">{o.height_cm && digits(o.height_cm)}</span>
            </Link>
          ))}
          <Go to={`${here}/report`} look="text bad">
            <Icon name="flag" />
            {t('بلّغ عن مشكلة في الكارت ده', 'Report a problem with this card')}
          </Go>
          {c.synthetic && <p className="quiet">{t('لاعب وهمي للتجربة، مش شخص حقيقي.', 'A made-up player for the trial, not a real person.')}</p>}
        </>
      }
    >
      {video ? (
        <Watch key={video.id} video={video} />
      ) : (
        <Note icon="vid">
          <p>{t('مفيش فيديو للاعب ده. لو محتاج تشوفه، اختار «محتاج معلومة».', 'This player has no video. If you need to see them, choose "Need more info".')}</p>
        </Note>
      )}
      {videos.length > 1 && (
        <Pick
          label={t('الفيديوهات', 'Videos')}
          options={Object.fromEntries(videos.map((v, i) => [String(i), t(`فيديو ${digits(i + 1)}، ${minutes(v.duration_ms)}`, `Video ${digits(i + 1)}, ${minutes(v.duration_ms)}`)]))}
          value={String(videos.indexOf(video!))}
          onChange={(i) => setOpen(Number(i))}
        />
      )}
      <Box title={t(`عن ${c.first_name}`, `About ${c.first_name}`)}>
        <CardFacts of={c} more={[[t('ناديه السابق', 'Previous club'), c.may_ask_previous_club ? t('ولي الأمر موافق إنك تسأل عنه', 'The guardian agreed that you ask about them') : t('ولي الأمر لسه ما وافقش إنك تسأل عنه', "The guardian hasn't agreed that you ask about them")]]} />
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
        send={async (details) => {
          await api.invite(need.id, c.id, details);
          say(t('الدعوة راحت لإداري النادي يأكدها', 'The invitation went to the club officer to confirm'));
          await navigate(here, { replace: true });
        }}
      >
        {t('ابعت الدعوة للنادي', 'Send the invitation to the club')}
      </DetailsForm>
    </Page>
  );
}
