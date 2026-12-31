import { useEffect, useState } from 'react';
import { useLoaderData, useNavigate, useParams, useRevalidator, useSearchParams } from 'react-router';
import {
  api,
  ApiError,
  consentOf,
  counts,
  live,
  playable,
  roomLeft,
  waitsForMe,
  type ConsentKind,
  type ConsentText,
  type Invitation,
  type Player,
  type PlayerInput,
  type Video,
} from '../api';
import { ageOn, ar, dayAndTime, height, minutes, shortDate, wireDate, years } from '../format';
import { uploads, type UploadState } from '../uploads';
import { sure } from '../ui/ask';
import { CourtPick, Face } from '../ui/art';
import { Icon } from '../ui/icon';
import { Page, useSession } from '../ui/page';
import { Act, Box, CardFacts, Check, Empty, Field, Form, Go, Note, Pick, PlayerLine, Select, showFirstProblem, Submit, Tag } from '../ui/parts';
import { Watch } from '../ui/watch';
import {
  categories,
  consentTitles,
  days,
  governorates,
  hands,
  playerStatuses,
  playerTones,
  positions,
  registrations,
  settings,
  sources,
  videoFailureText,
  videoStatuses,
} from '../words';

const facts = (p: Player) => [years(ageOn(p.birth_date)), height(p.height_cm)];
const Status = ({ of }: { of: Player }) => <Tag tone={playerTones[of.status]}>{playerStatuses[of.status]}</Tag>;

export function Players() {
  const { players, invitations } = useLoaderData<{ players: Player[]; invitations: Invitation[] }>();
  if (!players.length)
    return (
      <Page title="لاعيبتي">
        <Empty title="لسه مفيش لاعيبة">
          <p>ضيف كارت اللاعب: مركزه وطوله ولعب فين. هتاخد حوالي ٣ دقايق.</p>
          <Go to="/players/new" look="main">
            ضيف لاعب
          </Go>
        </Empty>
      </Page>
    );
  const waiting = invitations.filter(waitsForMe);
  return (
    <Page
      title="لاعيبتي"
      full
      lead={waiting.length === 1 ? `${waiting[0]!.player.first_name}: فيه دعوة مستنية ردك.` : waiting.length > 1 && `فيه ${ar(waiting.length)} دعوات مستنيين ردك.`}
      end={
        <Go to="/players/new">
          <Icon name="plus" />
          ضيف لاعب
        </Go>
      }
    >
      <div className="g2">
        {players.map((p) => {
          const own = invitations.filter((i) => i.player.id === p.id && live(i));
          const next = own.find(waitsForMe) ?? own[0];
          return (
            <article key={p.id} className="box person">
              <Face of={p.category} />
              <PlayerLine of={p} facts={facts(p)}>
                <Status of={p} />
                {next && <b>{next.details ? `دعوة: ${dayAndTime(next.details.starts_at)}` : 'فيه دعوة، والنادي لسه بيأكدها'}</b>}
              </PlayerLine>
              <div className="do">
                {next && (
                  <Go to={`/invitations/${next.id}`} look={waitsForMe(next) ? 'small main' : 'small'}>
                    شوف الدعوة
                  </Go>
                )}
                <Go to={`/players/${p.id}`} look="small">
                  افتح الكارت
                  <span className="sr"> بتاع {p.first_name}</span>
                </Go>
              </div>
            </article>
          );
        })}
      </div>
    </Page>
  );
}

/** One player, for the guardian: what is done, what is left, and the clips. */
export function PlayerPage() {
  const p = useLoaderData<Player>(),
    { meta } = useSession();
  const { revalidate } = useRevalidator(),
    navigate = useNavigate();
  const here = `/players/${p.id}`,
    videos = p.videos ?? [];
  const agreed = !!consentOf(p, 'show_profile');
  const left = roomLeft(p, meta),
    limit = meta.max_player_seconds * 1000;
  const room = videos.filter(counts).length < meta.max_clips && left >= 1000;

  useEffect(() => uploads.onFinished(() => void revalidate()), [revalidate]);
  // Preparing a clip takes the server under a minute, so look again until it's done.
  const preparing = videos.some((v) => v.status === 'processing');
  useEffect(() => {
    if (!preparing) return;
    const timer = setInterval(() => void revalidate(), 4000);
    return () => clearInterval(timer);
  }, [preparing, revalidate]);

  async function withdraw(kind: ConsentKind) {
    const show = kind === 'show_profile';
    const yes = await sure(
      'تسحب الموافقة؟',
      show ? 'الكارت هيختفي من عند المدربين فورًا، والدعوات هتتلغي، والفيديوهات هتتمسح نهائي.' : `المدرب مش هيقدر يسأل عن ${p.first_name} في ناديه السابق.`,
      'اسحب الموافقة',
    );
    if (!yes) return;
    await api.withdrawConsent(p.id, kind);
    if (show) await Promise.all(videos.map((v) => uploads.cancel(v.id)));
    await revalidate();
  }

  return (
    <Page
      title={`كارت ${p.first_name}`}
      back="/players"
      bottom={
        (p.status === 'draft' || p.status === 'rejected') &&
        (agreed ? (
          <Act
            look="main wide"
            does={async () => {
              await api.submitPlayer(p.id);
              await revalidate();
            }}
          >
            ابعت الكارت للمراجعة
          </Act>
        ) : (
          <Go to={`${here}/consent/show_profile?then=submit`} look="main wide">
            ابعت الكارت للمراجعة
          </Go>
        ))
      }
      side={
        <>
          <Box title="موافقتك">
            {(Object.keys(consentTitles) as ConsentKind[]).map((kind) => {
              const yes = consentOf(p, kind);
              return (
                <div key={kind} className="row line">
                  <div className="grow">
                    <p>{consentTitles[kind]}</p>
                    <p className="quiet">{yes ? `موافق لحد ${shortDate(yes.expires_at)}` : 'مش موافق'}</p>
                  </div>
                  {yes ? (
                    <Act look="text bad" does={() => withdraw(kind)}>
                      اسحب
                    </Act>
                  ) : (
                    <Go to={`${here}/consent/${kind}`} look="text">
                      اقرا ووافق
                    </Go>
                  )}
                </div>
              );
            })}
          </Box>

          <Act
            look="text bad"
            does={async () => {
              const yes = await sure(`تمسح كارت ${p.first_name}؟`, 'الكارت والفيديوهات والدعوات هيتمسحوا نهائي، ومفيش رجوع.', 'امسح الكارت');
              if (!yes) return;
              await api.deletePlayer(p.id);
              await Promise.all(videos.map((v) => uploads.cancel(v.id)));
              await navigate('/players', { replace: true });
            }}
          >
            امسح الكارت
          </Act>
        </>
      }
    >
      <section className="box person">
        <Face of={p.category} />
        <PlayerLine of={p} facts={facts(p)}>
          <Status of={p} />
        </PlayerLine>
      </section>
      {p.status === 'rejected' && p.review_note && (
        <Note tone="bad">
          <p>المراجع كتب: {p.review_note}</p>
        </Note>
      )}
      {p.status === 'draft' && (
        <Note icon="id">
          <p>المدربين مش شايفين الكارت لسه. راجعه، وضيف فيديو لو عندك، وابعته.</p>
        </Note>
      )}

      <Box title="الفيديو" end={<span className="quiet">{`${minutes(limit - left)} من ${minutes(limit)}`}</span>}>
        <progress value={limit - left} max={limit} aria-label="المستخدم من وقت الفيديو" />
        {!videos.length && (
          <p>
            لحد {ar(meta.max_clips)} فيديوهات، مجموعهم {minutes(limit)} دقيقة. أحسن فيديو من ماتش، ورقم القميص باين.
          </p>
        )}
        <Clips of={videos} />
        {room && (
          <Go to={agreed ? `${here}/clip` : `${here}/consent/show_profile?then=clip`}>
            <Icon name="plus" />
            ضيف فيديو
          </Go>
        )}
      </Box>

      <Box
        title="الكارت"
        end={
          <Go to={`${here}/edit`} look="text">
            عدّل
          </Go>
        }
      >
        <CardFacts of={p} />
      </Box>
    </Page>
  );
}

function clipNote(v: Video, sending: UploadState | undefined) {
  if (v.status === 'uploading') {
    if (!sending) return 'الرفع بدأ من جهاز أو صفحة تانية، أو الملف اتمسح. كمّله من هناك، أو امسحه وارفع تاني.';
    if (sending.problem === 'waiting') return 'النت واقف. هيكمّل لوحده من مكانه، سيب الصفحة مفتوحة.';
    if (sending.problem === 'signed_out') return 'سجّل دخولك من تاني عشان يكمّل';
    return sending.progress >= 0.99 ? 'اترفع، وبنتأكد منه' : `بنرفع ${ar(Math.round(sending.progress * 100))}٪. سيب الصفحة مفتوحة.`;
  }
  if (v.status === 'failed') return videoFailureText(v.failure ?? '');
  if (v.status === 'rejected' && v.failure) return `المراجع كتب: ${v.failure}`;
  return videoStatuses[v.status];
}

function Clips({ of }: { of: Video[] }) {
  const sending = uploads.use(),
    { revalidate } = useRevalidator();
  const [open, setOpen] = useState<string>();
  return of.map((v) => {
    const up = v.status === 'uploading' ? sending[v.id] : undefined;
    const name = `${(settings as Record<string, string>)[v.setting] ?? 'فيديو'}، ${minutes(v.duration_ms)}`;
    return (
      <div key={v.id} className="stack">
        <div className="row">
          <div className="grow">
            <p>{name}</p>
            {up && <progress value={up.progress} aria-label="الرفع" />}
            <p className="quiet">{clipNote(v, up)}</p>
          </div>
          {playable(v) && (
            <button type="button" className="btn text" aria-expanded={open === v.id} onClick={() => setOpen(open === v.id ? undefined : v.id)}>
              {open === v.id ? 'اقفله' : 'شغّله'}
            </button>
          )}
          <Act
            look="text bad"
            aria-label={`امسح فيديو ${name}`}
            does={async () => {
              if (!(await sure('تمسح الفيديو؟', 'هيتمسح من عندنا نهائي.', 'امسح'))) return;
              await api.deleteVideo(v.id);
              await uploads.cancel(v.id);
              await revalidate();
            }}
          >
            امسح
          </Act>
        </div>
        {open === v.id && playable(v) && <Watch video={v} />}
      </div>
    );
  });
}

/** The whole text comes first, and the yes is a separate act under it. */
export function ConsentPage() {
  const { player, texts } = useLoaderData<{ player: Player; texts: ConsentText[] }>();
  const { kind } = useParams<{ kind: ConsentKind }>(),
    [query] = useSearchParams();
  const navigate = useNavigate(),
    { revalidate } = useRevalidator();
  const text = texts.find((t) => t.kind === kind),
    here = `/players/${player.id}`,
    then = query.get('then');
  if (!text || !kind)
    return (
      <Page title="الموافقة" back={here}>
        النص ده مش موجود.
      </Page>
    );

  async function agree() {
    try {
      await api.grantConsent(player.id, kind!, text!.version);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'consent_text_changed') await revalidate();
      throw error;
    }
    if (then === 'submit') await api.submitPlayer(player.id);
    await navigate(then === 'clip' ? `${here}/clip` : here, { replace: true });
  }
  return (
    <Page
      title={consentTitles[kind]}
      back={here}
      bottom={
        <Act look="main wide" does={agree}>
          {then === 'submit' ? 'قريت وموافق، ابعت الكارت' : 'قريت وموافق'}
        </Act>
      }
    >
      <Box title={`بالنيابة عن ${player.first_name}`}>
        <p className="lines">{text.body}</p>
      </Box>
      <p className="quiet">الموافقة سارية {ar(text.valid_days)} يوم، وتقدر تسحبها في أي وقت من كارت اللاعب.</p>
    </Page>
  );
}

export const NewPlayer = () => <PlayerForm />;
export function EditPlayer() {
  const player = useLoaderData<Player>();
  return <PlayerForm key={player.id} old={player} />;
}

function PlayerForm({ old }: { old?: Player }) {
  const navigate = useNavigate(),
    today = new Date();
  const [f, setF] = useState({
    first_name: old?.first_name ?? '',
    birth_date: old?.birth_date ?? '',
    category: old?.category,
    position: old?.position,
    second_position: old?.second_position,
    height: old?.height_cm ? String(old.height_cm) : '',
    heightUnknown: !!old && old.height_cm === null,
    dominant_hand: old?.dominant_hand,
    experience: old?.experience ?? '',
    registration: old?.registration,
    strength1: old?.strengths?.[0] ?? '',
    strength2: old?.strengths?.[1] ?? '',
    improving: old?.improving ?? '',
    stats: old?.stats ?? '',
    information_source: old?.information_source ?? 'player',
    governorate: old?.governorate ?? '',
    travel: old?.travel ?? '',
    training_days: old?.training_days ?? [],
  });
  const [tried, setTried] = useState(false);
  /** Follows one answer: `{...at('stats')}` gives a field its value and its onChange. */
  const at = <K extends keyof typeof f>(key: K) => ({
    value: f[key],
    onChange: (value: (typeof f)[K]) => setF((now) => ({ ...now, [key]: value })),
  });

  const age = f.birth_date ? ageOn(f.birth_date) : -1,
    tall = Number(f.height);
  const wrong = {
    first_name: !f.first_name.trim() && 'اكتب الاسم الأول',
    birth_date: !f.birth_date ? 'اختار تاريخ الميلاد' : (age < 6 || age > 17) && 'السن لازم يكون من ٦ لـ ١٧ سنة',
    category: !f.category && 'اختار بنين ولا بنات',
    position: !f.position && 'اختار المركز',
    height: !f.heightUnknown && !(Number.isInteger(tall) && tall >= 100 && tall <= 240) && 'اكتب الطول بالسنتي، من ١٠٠ لـ ٢٤٠',
    experience: !f.experience.trim() && 'اكتب لعب فين، ولو أول مرة اكتب كده',
    registration: !f.registration && 'اختار حالة القيد',
    governorate: !f.governorate && 'اختار المحافظة',
  };
  const shown: Partial<typeof wrong> = tried ? wrong : {};

  async function save() {
    setTried(true);
    if (Object.values(wrong).some(Boolean)) return showFirstProblem();
    const height_cm = f.heightUnknown ? null : tall;
    const card: PlayerInput = {
      first_name: f.first_name.trim(),
      birth_date: f.birth_date,
      category: f.category!,
      position: f.position!,
      second_position: f.second_position === f.position ? undefined : f.second_position,
      height_cm,
      // Measuring again starts today; an unchanged height keeps its old date.
      height_measured_on: height_cm === null ? undefined : (height_cm === old?.height_cm && old.height_measured_on) || wireDate(new Date()),
      dominant_hand: f.dominant_hand,
      experience: f.experience.trim(),
      registration: f.registration!,
      governorate: f.governorate,
      travel: f.travel.trim(),
      training_days: f.training_days,
      strengths: [f.strength1, f.strength2].map((s) => s.trim()).filter(Boolean),
      improving: f.improving.trim(),
      stats: f.stats.trim(),
      information_source: f.information_source,
    };
    const saved = await (old ? api.changePlayer(old.id, card) : api.createPlayer(card));
    await navigate(`/players/${saved.id}`, { replace: true });
  }

  const { [f.position ?? 'none']: _, ...others } = positions as Record<string, string>;
  return (
    <Page title={old ? 'تعديل الكارت' : 'كارت لاعب جديد'} back={old ? `/players/${old.id}` : '/players'} full docked>
      {old?.status === 'published' && (
        <Note>
          <p>أي تعديل بيرجّع الكارت للمراجع قبل ما يظهر تاني</p>
        </Note>
      )}
      <Form does={save} className="cols two">
        {(busy) => (
          <>
            <div className="stack">
              <Box title="اللاعب">
                <div className="stack fields">
                  <Field label="الاسم الأول" maxLength={40} hint="الاسم الأول بس. اسم العيلة ما بيتكتبش." error={shown.first_name} {...at('first_name')} />
                  <Field
                    label="تاريخ الميلاد"
                    type="date"
                    min={`${today.getFullYear() - 18}-01-01`}
                    max={wireDate(today)}
                    hint="المدرب بيشوف السن بس، مش تاريخ الميلاد."
                    error={shown.birth_date}
                    {...at('birth_date')}
                  />
                </div>
                <Pick label="الفئة" options={categories} error={shown.category} {...at('category')} />
              </Box>
              <Box title="المركز">
                <CourtPick label="المركز الأساسي" error={shown.position} {...at('position')} />
                <Pick label="مركز تاني" optional options={others as Partial<typeof positions>} {...at('second_position')} />
              </Box>
              <Box title="الجسم">
                {!f.heightUnknown && (
                  <Field label="الطول بالسنتي" inputMode="numeric" maxLength={3} hint="قيسه النهارده من غير جزمة" error={shown.height} {...at('height')} />
                )}
                <Check checked={f.heightUnknown} onChange={at('heightUnknown').onChange}>
                  مش عارف الطول
                </Check>
                <Pick label="الإيد الأساسية" optional options={hands} {...at('dominant_hand')} />
              </Box>
              <Box title="اللعب">
                <Field label="لعب فين وفي أنهي مواسم" lines={2} maxLength={500} placeholder="مثال: أكاديمية موسمين" error={shown.experience} {...at('experience')} />
                <Pick label="القيد في الاتحاد" options={registrations} error={shown.registration} {...at('registration')} />
                <div className="stack fields">
                  <Field label="أقوى حاجة عنده" maxLength={100} {...at('strength1')} />
                  <Field label="تاني أقوى حاجة" maxLength={100} {...at('strength2')} />
                </div>
                <Field label="حاجة بيشتغل على تحسينها" maxLength={200} {...at('improving')} />
                <Field label="إحصائيات (اختياري)" maxLength={500} placeholder="الرقم والموسم ومين حسبه" {...at('stats')} />
                <Pick label="المعلومات دي من" options={sources} value={f.information_source} onChange={(v) => v && at('information_source').onChange(v)} />
              </Box>
            </div>
            <div className="side">
              <Box title="المكان والمواعيد">
                <Select label="المحافظة" options={Object.fromEntries(governorates.map((g) => [g, g]))} error={shown.governorate} {...at('governorate')} />
                <Field label="يقدر يسافر لحد فين" maxLength={200} {...at('travel')} />
                <fieldset className="pick">
                  <legend>الأيام المناسبة للتمرينة</legend>
                  <div className="wrap">
                    {(Object.keys(days) as (keyof typeof days)[]).map((d) => (
                      <label key={d} className="choice">
                        <input
                          type="checkbox"
                          checked={f.training_days.includes(d)}
                          onChange={() => at('training_days').onChange(f.training_days.includes(d) ? f.training_days.filter((x) => x !== d) : [...f.training_days, d])}
                        />
                        <span>{days[d]}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              </Box>
              <div className="dock">
                <Submit busy={busy}>احفظ الكارت</Submit>
              </div>
            </div>
          </>
        )}
      </Form>
    </Page>
  );
}
