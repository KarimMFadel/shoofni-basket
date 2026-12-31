import { useState } from 'react';
import { Link, useLoaderData, useNavigate, useParams, useRevalidator } from 'react-router';
import { api, type Candidate, type Decision, type Need, type NeedInput } from '../api';
import { ar, height, minutes, remaining, years } from '../format';
import { askText, say, sure } from '../ui/ask';
import { NotFound, Page, useSession } from '../ui/page';
import { Act, Box, CardFacts, Empty, Field, Form, Go, Pick, PlayerLine, Select, showFirstProblem, Submit, Tag } from '../ui/parts';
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
    <Page title="احتياجاتي" bottom={<Go to="/needs/new" look="main wide">احتياج جديد</Go>}>
      {needs.map((n) => {
        const inside = (
          <>
            <h2>
              {positions[n.position]}، {ages(n)}
            </h2>
            <p>{[categories[n.category], n.min_height_cm && `من ${height(n.min_height_cm)}`].filter(Boolean).join('، ')}</p>
            {n.note && <p className="quiet">{n.note}</p>}
            {n.open ? <Tag tone={Date.parse(n.reply_by) < Date.now() ? 'bad' : 'wait'}>{remaining(n.reply_by)}</Tag> : <Tag>اتقفل</Tag>}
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
    </Page>
  );
}

const ageOptions = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 6), years(i + 6)]));

export function NewNeed() {
  const coaching = useSession().me!.mandates?.filter((m) => m.kind === 'coach') ?? [], navigate = useNavigate();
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
    <Page title="احتياج جديد" back="/needs">
      <Form does={save}>
        {(busy) => (
          <>
            <Box>
              {coaching.length > 1 && <Select label="النادي" options={Object.fromEntries(coaching.map((m) => [m.club_id, m.club_name]))} {...at('club_id')} />}
              <Pick label="المركز" options={positions} error={shown.position} {...at('position')} />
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
            <Submit busy={busy}>شوف اللاعيبة المناسبين</Submit>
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

/** Players who fit one need. The unanswered ones come first. */
export function Candidates() {
  const { need, candidates } = useLoaderData<Data>(), navigate = useNavigate();
  const waiting = candidates.filter((c) => !c.response), answered = candidates.filter((c) => c.response);
  const row = (c: Candidate) => (
    <Link key={c.id} to={`/needs/${need.id}/players/${c.id}`} className="box">
      <PlayerLine of={c} facts={[years(c.age), height(c.height_cm), c.governorate]}>
        {c.response && <Answer of={c.response.decision} />}
        <Tag>{c.videos?.length ? `فيديو ${minutes(c.videos.reduce((sum, v) => sum + v.duration_ms, 0))}` : 'مفيش فيديو'}</Tag>
        {c.registration !== 'free' && <Tag tone="wait">{registrations[c.registration]}</Tag>}
      </PlayerLine>
    </Link>
  );
  return (
    <Page
      title={`${positions[need.position]}، ${ages(need)}`}
      back="/needs"
      end={
        <Act
          look="text bad"
          does={async () => {
            if (!(await sure('تقفل الاحتياج؟', 'مش هتشوف لاعيبته تاني. الدعوات اللي بعتها هتفضل زي ما هي.', 'اقفله'))) return;
            await api.closeNeed(need.id);
            await navigate('/needs', { replace: true });
          }}
        >
          اقفله
        </Act>
      }
    >
      {!candidates.length && (
        <Empty title="مفيش لاعيبة مناسبين دلوقتي">
          <p>جرّب توسّع السن أو تشيل شرط الطول في احتياج جديد.</p>
        </Empty>
      )}
      {!!waiting.length && (
        <h2>
          مستنيين ردك: {ar(waiting.length)} ({remaining(need.reply_by)})
        </h2>
      )}
      {waiting.map(row)}
      {!!answered.length && <h2>رديت عليهم: {ar(answered.length)}</h2>}
      {answered.map(row)}
    </Page>
  );
}

function useCandidate() {
  const { need, candidates } = useLoaderData<Data>(), { player } = useParams();
  return { need, c: candidates.find((c) => c.id === player), here: `/needs/${need.id}/players/${player}` };
}

/** One player as the coach sees them, with the four answers always in reach. */
export function CandidatePage() {
  const { need, c, here } = useCandidate(), navigate = useNavigate(), { revalidate } = useRevalidator();
  const [open, setOpen] = useState(0);
  if (!c) return <NotFound />;
  const videos = c.videos ?? [], video = videos[open] ?? videos[0], mine = c.response;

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
      title={c.first_name}
      back={`/needs/${need.id}`}
      bottom={
        <div className="answers" role="group" aria-label="ردك">
          {(Object.keys(decisions) as Decision[]).map((d) => (
            <Act key={d} aria-pressed={mine?.decision === d} does={async () => answer(d)}>
              {decisions[d]}
            </Act>
          ))}
        </div>
      }
    >
      {video ? <Watch key={video.id} video={video} /> : <Box>مفيش فيديو للاعب ده. لو محتاج تشوفه، اختار «محتاج معلومة».</Box>}
      {videos.length > 1 && (
        <Pick
          label="الفيديوهات"
          options={Object.fromEntries(videos.map((v, i) => [String(i), `فيديو ${ar(i + 1)}، ${minutes(v.duration_ms)}`]))}
          value={String(videos.indexOf(video!))}
          onChange={(i) => setOpen(Number(i))}
        />
      )}
      <Box>
        <PlayerLine of={c} facts={[years(c.age), height(c.height_cm)]}>
          {mine && <Answer of={mine.decision} />}
        </PlayerLine>
        {mine?.note && <p>ملاحظتك: {mine.note}</p>}
      </Box>
      <Box title="البطاقة">
        <CardFacts of={c} more={[['ناديه السابق', c.may_ask_previous_club ? 'ولي الأمر موافق إنك تسأل عنه' : 'ولي الأمر لسه ما وافقش إنك تسأل عنه']]} />
      </Box>
      <Go to={`${here}/report`} look="text bad">بلّغ عن البطاقة</Go>
      {c.synthetic && <p className="quiet">لاعب وهمي للتجربة، مش شخص حقيقي.</p>}
    </Page>
  );
}

export function Invite() {
  const { need, c, here } = useCandidate(), navigate = useNavigate();
  if (!c) return <NotFound />;
  return (
    <Page title={`دعوة ${c.first_name}`} back={here}>
      <p>الدعوة بتروح لإداري النادي الأول. لما يأكدها، ولي الأمر يشوفها ويقرر.</p>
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
