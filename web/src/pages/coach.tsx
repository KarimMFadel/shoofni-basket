import { useState } from 'react';
import { Link, useLoaderData, useNavigate, useParams, useRevalidator } from 'react-router';
import { api, type Candidate, type Decision, type Need, type NeedInput } from '../api';
import { ar, height, minutes, remaining, wireDay, years } from '../format';
import { Court, CourtPick, Face } from '../ui/art';
import { askText, say, sure } from '../ui/ask';
import { Icon, type IconName } from '../ui/icon';
import { NotFound, Page, useSession } from '../ui/page';
import { Act, Box, CardFacts, Empty, Field, Form, Go, Note, Pick, Select, showFirstProblem, Submit, Tag } from '../ui/parts';
import { Watch } from '../ui/watch';
import { categories, decisions, decisionTones, positions, registrations } from '../words';
import { DetailsForm } from './invitations';

const Answer = ({ of }: { of: Decision }) => <Tag tone={decisionTones[of]}>{decisions[of]}</Tag>;
const ages = (n: Need) => (n.min_age === n.max_age ? years(n.min_age) : `من ${ar(n.min_age)} لـ ${ar(n.max_age)} سنة`);

/** What the coach is looking for. */
export function Needs() {
  const needs = useLoaderData<Need[]>();
  if (!needs.length)
    return (
      <Page title="احتياجاتي">
        <Empty title="محتاج لاعب في مركز إيه؟">
          <p>اكتب المركز والسن، وهتشوف اللاعيبة المناسبين بس.</p>
          <Go to="/needs/new" look="main">
            اكتب احتياج
          </Go>
        </Empty>
      </Page>
    );
  return (
    <Page
      title="احتياجاتي"
      full
      end={
        <Go to="/needs/new" look="main">
          <Icon name="plus" />
          احتياج جديد
        </Go>
      }
    >
      <div className="g3">
        {needs.map((n) => {
          const inside = (
            <>
              <span className="pos">{positions[n.position]}</span>
              <h2>{ages(n)}</h2>
              <p>{[categories[n.category], n.min_height_cm && `من ${height(n.min_height_cm)}`].filter(Boolean).join('، ')}</p>
              {n.note && <p className="quiet">{n.note}</p>}
              {n.open ? <Left of={n} /> : <Tag>اتقفل</Tag>}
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
    position: !f.position && 'اختار المركز',
    category: !f.category && 'اختار بنين ولا بنات',
    max_age: Number(f.min_age) > Number(f.max_age) && 'أكبر سن لازم يكون بعد أصغر سن',
    height: !!f.height && !(Number.isInteger(least) && least >= 100 && least <= 240) && 'اكتب الطول بالسنتي، من ١٠٠ لـ ٢٤٠',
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
    <Page title="احتياج جديد" back="/needs" full docked>
      <Form does={save} className="cols two">
        {(busy) => (
          <>
            <Box title="المركز">
              <CourtPick label="اللاعب هيلعب فين؟" error={shown.position} {...at('position')} />
            </Box>
            <div className="side">
              <Box>
                {coaching.length > 1 && <Select label="النادي" options={Object.fromEntries(coaching.map((m) => [m.club_id, m.club_name]))} {...at('club_id')} />}
                <Pick label="الفئة" options={categories} error={shown.category} {...at('category')} />
                <div className="pair">
                  <Select label="أصغر سن" options={ageOptions} {...at('min_age')} />
                  <Select label="أكبر سن" options={ageOptions} error={shown.max_age} {...at('max_age')} />
                </div>
              </Box>
              <Box title="اختياري">
                <Field label="أقل طول بالسنتي" inputMode="numeric" maxLength={3} hint="اللي طوله مش معروف هيظهر برضه" error={shown.height} {...at('height')} />
                <Field label="ملاحظة ليك" lines={2} maxLength={500} {...at('note')} />
              </Box>
              <div className="dock">
                <Submit busy={busy}>شوف اللاعيبة المناسبين</Submit>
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
  if (!n) return ['المناسبين', 'لاحتياجك'];
  if (n === 1) return ['لاعب واحد مناسب', 'لاحتياجك'];
  if (n === 2) return ['اتنين مناسبين', 'لاحتياجك'];
  return [n <= 10 ? `${ar(n)} مناسبين` : `${ar(n)} لاعب مناسب`, 'لاحتياجك'];
}
const wanted = (n: Need) => [positions[n.position], categories[n.category], ages(n), n.min_height_cm && `من ${height(n.min_height_cm)}`].filter(Boolean).join('، ');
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
            {c.governorate}
          </span>
        </div>
      </div>
      <dl>
        <div>
          <dt>السن</dt>
          <dd>{ar(c.age)}</dd>
        </div>
        <div>
          <dt>الطول</dt>
          <dd>{height(c.height_cm)}</dd>
        </div>
      </dl>
      <div className="foot">
        <span className="quiet">
          القيد: <b>{registrations[c.registration]}</b>
          <br />
          الفيديو: <b>{clip || 'لسه مفيش'}</b>
        </span>
        {c.response && <Answer of={c.response.decision} />}
        <Link to={to} className="open">
          افتح الكارت<span className="sr"> بتاع {c.first_name}</span>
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
      short="المناسبين"
      back="/needs"
      full
      lead={wanted(need)}
      end={
        <div className="wrap">
          <Left of={need} />
          <Act
            look="text bad"
            does={async () => {
              if (!(await sure('تقفل الاحتياج؟', 'مش هتشوف لاعيبته تاني. الدعوات اللي بعتها هتفضل زي ما هي.', 'اقفله'))) return;
              await api.closeNeed(need.id);
              await navigate('/needs', { replace: true });
            }}
          >
            اقفل الاحتياج
          </Act>
        </div>
      }
    >
      {!candidates.length && (
        <Empty title="مفيش لاعيبة مناسبين دلوقتي">
          <p>جرّب توسّع السن أو تشيل شرط الطول في احتياج جديد.</p>
        </Empty>
      )}
      {!!waiting.length && (
        <>
          <h2>مستنيين ردك: {ar(waiting.length)}</h2>
          {cards(waiting)}
        </>
      )}
      {!!answered.length && (
        <>
          <h2>رديت عليهم: {ar(answered.length)}</h2>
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
        <p className="when">الطول مش معروف</p>
      </div>
    );
  const low = Math.min(tall, least ?? tall) - 20,
    high = Math.max(tall, least ?? tall) + 15;
  return (
    <div className="tall">
      <p className="num">
        <em>{ar(tall)}</em> <small>سم</small>
      </p>
      <div className="ruler" role="img" aria-label={least ? `الطول ${ar(tall)}، والمطلوب من ${ar(least)}` : `الطول ${ar(tall)}`}>
        <i style={{ width: share(tall, low, high) }} />
        {!!least && (
          <u style={{ insetInlineStart: share(least, low, high) }}>
            <span>المطلوب {ar(least)}</span>
          </u>
        )}
      </div>
      {c.height_measured_on && <p className="quiet">ولي الأمر كتبه، واتقاس {wireDay(c.height_measured_on)}</p>}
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
        ? await askText({ title: 'محتاج تعرف إيه؟', yes: 'احفظ', text: { hint: 'مثال: عايز أشوف دفاعه', start: old, needed: true, max: 500 } })
        : decision === 'decline'
          ? await askText({ title: 'ليه مش مناسب؟ (اختياري)', yes: 'مش مناسب', text: { hint: 'إنت بس اللي هتقرا ده', start: old, max: 500 } })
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
          <span>احتياجك: {wanted(need)}</span>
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
              {years(c.age)}، {c.governorate}
              <br />
              القيد: {registrations[c.registration]}
            </p>
          </div>
          <Height of={c} least={need.min_height_cm} />
        </div>
      }
      bottom={
        <div className="answers" role="group" aria-label="ردك">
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
              {mine.note && <p>ملاحظتك: {mine.note}</p>}
            </div>
          )}
          <p className="quiet">الدعوة بتروح للنادي يأكدها، وبعدها ولي الأمر يقرر.</p>
          <Box title="المكان في الملعب">
            <Court at={c.position} />
          </Box>
          {!!others.length && <h2>كمان مناسبين لاحتياجك</h2>}
          {others.map((o) => (
            <Link key={o.id} to={`/needs/${need.id}/players/${o.id}`} className="box other">
              <Face of={o.category} />
              <span>
                <b>{o.first_name}</b>
                <br />
                <span className="quiet">
                  {years(o.age)}، {positions[o.position]}
                </span>
              </span>
              <span className="num">{o.height_cm && ar(o.height_cm)}</span>
            </Link>
          ))}
          <Go to={`${here}/report`} look="text bad">
            <Icon name="flag" />
            بلّغ عن مشكلة في الكارت ده
          </Go>
          {c.synthetic && <p className="quiet">لاعب وهمي للتجربة، مش شخص حقيقي.</p>}
        </>
      }
    >
      {video ? (
        <Watch key={video.id} video={video} />
      ) : (
        <Note icon="vid">
          <p>مفيش فيديو للاعب ده. لو محتاج تشوفه، اختار «محتاج معلومة».</p>
        </Note>
      )}
      {videos.length > 1 && (
        <Pick
          label="الفيديوهات"
          options={Object.fromEntries(videos.map((v, i) => [String(i), `فيديو ${ar(i + 1)}، ${minutes(v.duration_ms)}`]))}
          value={String(videos.indexOf(video!))}
          onChange={(i) => setOpen(Number(i))}
        />
      )}
      <Box title={`عن ${c.first_name}`}>
        <CardFacts of={c} more={[['ناديه السابق', c.may_ask_previous_club ? 'ولي الأمر موافق إنك تسأل عنه' : 'ولي الأمر لسه ما وافقش إنك تسأل عنه']]} />
      </Box>
    </Page>
  );
}

export function Invite() {
  const { need, c, here } = useCandidate(),
    navigate = useNavigate();
  if (!c) return <NotFound />;
  return (
    <Page title={`دعوة ${c.first_name}`} back={here} full docked>
      <DetailsForm
        send={async (details) => {
          await api.invite(need.id, c.id, details);
          say('الدعوة راحت لإداري النادي يأكدها');
          await navigate(here, { replace: true });
        }}
      >
        ابعت الدعوة للنادي
      </DetailsForm>
    </Page>
  );
}
