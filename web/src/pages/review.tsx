import { useState } from 'react';
import { Link, useLoaderData, useNavigate, useParams, useRevalidator } from 'react-router';
import { api, ApiError, consentOf, type AuditEntry, type Club, type MandateInput, type Person, type Player, type Report, type VideoToReview } from '../api';
import { addMonths, ageOn, ar, dayAndTime, height, phoneToWire, shortDate, wireDate, wireDay, years } from '../format';
import { askText, say, sure } from '../ui/ask';
import { Icon } from '../ui/icon';
import { NotFound, Page, useSession } from '../ui/page';
import { Act, Box, CardFacts, Empty, Facts, Field, Form, Go, Line, Phone, Pick, PlayerLine, Select, showFirstProblem, Submit, Tag } from '../ui/parts';
import { Watch } from '../ui/watch';
import { auditWords, categories, consentTitles, governorates, invitationStates, mandateKinds, reportAbout, reportOutcomes, reportReasons, type Words } from '../words';

/** Yes and no under one card or clip. A no always says why, because the guardian has to fix it. */
function Decide({ what, yes, no, send }: { what: string; yes: string; no: string; send: (approve: boolean, reason?: string) => Promise<unknown> }) {
  const { revalidate } = useRevalidator();
  async function step(approve: boolean, reason?: string) {
    try {
      await send(approve, reason);
    } finally {
      await revalidate();
    }
  }
  return (
    <div className="pair">
      <Act look="main" aria-label={`${yes}: ${what}`} does={() => step(true)}>
        {yes}
      </Act>
      <Act
        look="bad"
        aria-label={`${no}: ${what}`}
        does={async () => {
          const reason = await askText({ title: `${no}: ليه؟`, yes: no, bad: true, text: { hint: 'ولي الأمر هيقرا ده، فاكتب يصلّح إيه', needed: true } });
          if (reason) await step(false, reason);
        }}
      >
        {no}
      </Act>
    </div>
  );
}

const Clip = ({ v, of }: { v: VideoToReview; of: string }) => (
  <>
    <Watch video={v} />
    <Decide what={`فيديو ${of}`} yes="اقبل الفيديو" no="ارفض الفيديو" send={(ok, why) => api.reviewVideo(v.id, ok, why)} />
  </>
);

/** Cards and clips waiting for a decision. A card's own clips are inside it. */
export function Queue() {
  const { players, videos, open_reports } = useLoaderData<{ players: Player[]; videos: VideoToReview[]; open_reports: number }>();
  const alone = videos.filter((v) => !players.some((p) => p.id === v.player_id));
  return (
    <Page title="المراجعة">
      <Go to="/review/reports" look={open_reports ? 'bad' : ''}><Icon name="flag" />{open_reports ? `بلاغات مفتوحة: ${ar(open_reports)}` : 'البلاغات'}</Go>
      {!players.length && !videos.length && (
        <Empty title="مفيش حاجة مستنية">
          <p>أي كارت أو فيديو جديد هيظهر هنا.</p>
        </Empty>
      )}
      {!!players.length && <h2>كروت: {ar(players.length)}</h2>}
      {players.map((p) => (
        <Box key={p.id}>
          <PlayerLine of={p} facts={[years(ageOn(p.birth_date)), height(p.height_cm), categories[p.category]]} />
          <CardFacts
            of={p}
            more={[
              ['تاريخ الميلاد', wireDay(p.birth_date)],
              ['موافق على', (Object.keys(consentTitles) as (keyof typeof consentTitles)[]).filter((kind) => consentOf(p, kind)).map((kind) => consentTitles[kind]).join('، ')],
            ]}
          />
          <Link to={`/history/${p.id}`}>سجل الكارت</Link>
          <Decide what={`كارت ${p.first_name}`} yes="انشر الكارت" no="رجّعه للتعديل" send={(ok, why) => api.reviewPlayer(p.id, ok, why)} />
          {videos
            .filter((v) => v.player_id === p.id)
            .map((v) => (
              <Clip key={v.id} v={v} of={p.first_name} />
            ))}
        </Box>
      ))}
      {!!alone.length && <h2>فيديوهات لكروت اتراجعت قبل كده: {ar(alone.length)}</h2>}
      {alone.map((v) => (
        <Box key={v.id} title={`${v.first_name}، ${years(v.age)}`}>
          <Clip v={v} of={v.first_name} />
        </Box>
      ))}
    </Page>
  );
}

const Who = ({ of: p, name }: { of: Person | null; name?: string }) =>
  // An erased account has no page any more.
  p?.id && p.name ? (
    <>
      <Link to={`/people/${p.id}`}>{p.name}</Link> <Phone>{ar(p.phone)}</Phone>
      {p.suspended && <> <Tag tone="bad">موقوف</Tag></>}
    </>
  ) : (
    name
  );

/** Reports, open ones first. The reviewer acts on the account, the card or the invitation, then closes the report. */
export function Reports() {
  const list = useLoaderData<Report[]>(), { revalidate } = useRevalidator();
  /** What the reviewer writes here is read by the people concerned, who must not learn of the report. */
  async function act(title: string, yes: string, done: string, work: (reason: string) => Promise<unknown>, already: Words = {}) {
    const reason = await askText({
      title, yes, bad: true,
      body: 'السبب هيظهر لأصحاب الشأن، فما تكتبش إن فيه بلاغ ولا مين بلّغ.',
      text: { hint: 'السبب', needed: true },
    });
    if (!reason) return;
    try {
      await work(reason);
      say(done);
    } catch (error) {
      if (!(error instanceof ApiError && already[error.code])) throw error;
      say(already[error.code]!);
    }
    await revalidate();
  }
  async function close(r: Report, outcome: 'acted' | 'no_action') {
    const note = await askText({ title: `تقفل البلاغ ${reportOutcomes[outcome]}؟`, yes: 'اقفل البلاغ', text: { hint: 'عملت إيه وليه. المراجعين بس اللي بيقروه', needed: true, max: 1000 } });
    if (!note) return;
    try {
      await api.closeReport(r.id, outcome, note);
    } finally {
      await revalidate();
    }
  }
  return (
    <Page title="البلاغات" back="/review">
      {!list.length && <Empty title="مفيش بلاغات" />}
      {list.map((r) => {
        const i = r.invitation, open = r.status === 'open', { invitation_id, player_id } = r;
        return (
          <Box key={r.id} title={reportReasons[r.reason]} end={<Tag tone={open ? 'wait' : 'quiet'}>{open ? 'مفتوح' : 'اتقفل'}</Tag>}>
            {r.note && <p>«{r.note}»</p>}
            <Facts
              of={[
                ['عن', reportAbout[r.about]],
                ['مين', r.about !== 'invitation' && <Who of={r.reported} name={r.reported_name} />],
                ['اللي بلّغ', <Who of={r.reporter} />],
                ['وصل', dayAndTime(r.created_at)],
                ['اتقفل', r.closed_at && `${dayAndTime(r.closed_at)}، ${r.outcome ? reportOutcomes[r.outcome] : ''}`],
                ['ملاحظة القفل', r.outcome_note],
              ]}
            />
            {i && (
              <>
                <h3>الدعوة وقت البلاغ</h3>
                <Facts
                  of={[
                    ['الحالة', invitationStates[i.state]],
                    ['النادي', i.club_name],
                    ['المدرب', i.coach_name],
                    ['الإداري', i.officer_name],
                    ['الميعاد', dayAndTime(i.starts_at)],
                    ['المكان', i.venue],
                    ['الاستلام', i.handover],
                    ['التكلفة', i.cost_note],
                  ]}
                />
              </>
            )}
            {open && (
              <>
                {r.reported?.id && <p className="quiet">عشان توقف حساب أو تسحب تفويض، افتح صفحة الشخص.</p>}
                {invitation_id && (
                  <Act look="bad" does={() => act('تلغي الدعوة دي؟', 'الغي الدعوة', 'الدعوة اتلغت.', (reason) => api.callOff(invitation_id, reason), { invitation_changed: 'الدعوة دي خلصت أو اتلغت قبل كده.' })}>
                    الغي الدعوة
                  </Act>
                )}
                {player_id && (
                  <Act look="bad" does={() => act('تخفي كارت اللاعب؟', 'اخفي الكارت', 'الكارت اتخفى عن المدربين.', (reason) => api.hidePlayer(player_id, reason))}>
                    اخفي كارت اللاعب
                  </Act>
                )}
                <div className="pair">
                  <Act look="main" does={() => close(r, 'acted')}>اتصرفت، اقفله</Act>
                  <Act does={() => close(r, 'no_action')}>مش محتاج إجراء</Act>
                </div>
              </>
            )}
          </Box>
        );
      })}
    </Page>
  );
}

function PersonTags({ of: p }: { of: Person }) {
  return (
    <div className="wrap">
      {p.suspended && <Tag tone="bad">موقوف</Tag>}
      {p.is_reviewer && <Tag>مراجع</Tag>}
      {p.verified ? <Tag tone="good">هويته اتراجعت</Tag> : <Tag tone="wait">هويته لسه</Tag>}
      {p.mandates?.map((m) => (
        <Tag key={m.id}>
          {mandateKinds[m.kind]} في {m.club_name}
        </Tag>
      ))}
    </div>
  );
}

export function People() {
  const people = useLoaderData<Person[]>(), [query, setQuery] = useState('');
  const wanted = query.trim(), digits = wanted.replace(/^\+?2?0/, '');
  const found = people.filter((p) => !wanted || p.name.includes(wanted) || (/^\d+$/.test(digits) && p.phone.includes(digits)));
  return (
    <Page title="الحسابات" full end={<Go to="/people/new" look="main"><Icon name="plus" />حساب جديد</Go>}>
      <Field label="دوّر بالاسم أو الموبايل" type="search" inputMode="search" value={query} onChange={setQuery} />
      {!found.length && <Empty title="مفيش حساب بالكلام ده" />}
      <div className="g2">
      {found.map((p) => (
        <Link key={p.id} to={`/people/${p.id}`} className="box">
          <h2>{p.name}</h2>
          <p>
            <Phone>{ar(p.phone)}</Phone>
          </p>
          <PersonTags of={p} />
        </Link>
      ))}
      </div>
    </Page>
  );
}

export function NewPerson() {
  const navigate = useNavigate();
  const [name, setName] = useState(''), [phone, setPhone] = useState(''), [tried, setTried] = useState(false);
  const wire = phoneToWire(phone);
  return (
    <Page title="حساب جديد" back="/people">
      <p>التجربة بالدعوة بس، فالحساب بيتعمل من هنا. ولي الأمر محتاج حساب بس. المدرب والإداري محتاجين كمان مراجعة هوية وتفويض من النادي.</p>
      <Form
        does={async () => {
          setTried(true);
          if (!name.trim() || !wire) return showFirstProblem();
          const person = await api.createPerson(name.trim(), wire);
          await navigate(`/people/${person.id}`, { replace: true });
        }}
      >
        {(busy) => (
          <>
            <Field label="الاسم" maxLength={80} value={name} onChange={setName} error={tried && !name.trim() && 'اكتب الاسم'} />
            <Field label="رقم الموبايل" type="tel" inputMode="tel" dir="ltr" value={phone} onChange={setPhone} error={tried && !wire && 'اكتب رقم الموبايل كامل، مثال ٠١٠١٢٣٤٥٦٧٨'} />
            <Submit busy={busy}>ضيف الحساب</Submit>
          </>
        )}
      </Form>
    </Page>
  );
}

export function PersonPage() {
  const { people, clubs } = useLoaderData<{ people: Person[]; clubs: Club[] }>(), { id } = useParams();
  const { revalidate } = useRevalidator(), me = useSession().me!;
  const p = people.find((x) => x.id === id);
  if (!p) return <NotFound />;
  const then = async (work: Promise<unknown>) => {
    await work;
    await revalidate();
  };
  return (
    <Page title={p.name} back="/people">
      <Box>
        <Facts of={[['الموبايل', <Phone>{ar(p.phone)}</Phone>]]} />
        <PersonTags of={p} />
        {!p.verified && (
          <Act
            does={async () => {
              const yes = await askText({ title: `راجعت هوية ${p.name}؟`, body: 'أكّد بس لو شفت إثبات الشخصية بنفسك. ده بيتسجل باسمك.', yes: 'أيوه، راجعتها' });
              if (yes !== null) await then(api.verifyPerson(p.id));
            }}
          >
            سجّل إن هويته اتراجعت
          </Act>
        )}
        <Go to={`/history/${p.id}`}>سجل الحساب</Go>
      </Box>

      {p.mandates?.map((m) => (
        <Box key={m.id} title={m.club_name} end={<Tag tone={m.active ? 'good' : 'wait'}>{m.active ? 'ساري' : 'مستني مراجعة الهوية'}</Tag>}>
          <Facts
            of={[
              ['الصفة', `${mandateKinds[m.kind]}، ${m.title}`],
              ['لحد', shortDate(m.valid_until)],
            ]}
          />
          <Act
            look="bad"
            does={async () => {
              if (await sure('تسحب التفويض؟', `${p.name} مش هيقدر يتصرف باسم ${m.club_name} على أي جهاز، والدعوات اللي معتمدة على التفويض هتتأثر.`, 'اسحب التفويض'))
                await then(api.revokeMandate(m.id));
            }}
          >
            اسحب التفويض
          </Act>
        </Box>
      ))}
      {!p.suspended && <NewMandate key={p.mandates?.length} person={p} clubs={clubs} done={revalidate} />}

      {p.suspended ? (
        <Act does={() => then(api.unsuspendPerson(p.id))}>رجّع الحساب</Act>
      ) : (
        p.id !== me.id && (
          <Act
            look="bad"
            does={async () => {
              if (await sure(`توقف حساب ${p.name}؟`, 'هيخرج من كل أجهزته فورًا، ومش هيقدر يدخل لحد ما ترجّعه.', 'وقّف الحساب')) await then(api.suspendPerson(p.id));
            }}
          >
            وقّف الحساب
          </Act>
        )
      )}
    </Page>
  );
}

function NewMandate({ person, clubs, done }: { person: Person; clubs: Club[]; done: () => Promise<void> }) {
  const today = new Date();
  const [f, setF] = useState({ club_id: '', kind: undefined as MandateInput['kind'] | undefined, title: '', until: wireDate(addMonths(today, 6)) });
  const [open, setOpen] = useState(false), [tried, setTried] = useState(false);
  const at = <K extends keyof typeof f>(key: K) => ({
    value: f[key],
    onChange: (value: (typeof f)[K]) => setF((now) => ({ ...now, [key]: value })),
  });
  if (!open)
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        تفويض من نادي
      </button>
    );
  if (!clubs.length)
    return (
      <Box title="تفويض من نادي">
        <p>لازم تضيف النادي الأول.</p>
        <Go to="/clubs">الأندية</Go>
      </Box>
    );
  const last = wireDate(addMonths(today, 12));
  const wrong = {
    club_id: !f.club_id && 'اختار النادي',
    kind: !f.kind && 'اختار مدرب ولا إداري',
    title: !f.title.trim() && 'اكتب الصفة',
    until: !(f.until > wireDate(today) && f.until <= last) && 'اختار يوم خلال سنة من النهارده',
  };
  const shown: Partial<typeof wrong> = tried ? wrong : {};
  return (
    <Box title="تفويض من نادي">
      <p>اتأكد من النادي نفسه على رقمه الرسمي إن {person.name} بيمثّله.</p>
      <Form
        does={async () => {
          setTried(true);
          if (Object.values(wrong).some(Boolean)) return showFirstProblem();
          await api.createMandate({
            user_id: person.id,
            club_id: f.club_id,
            kind: f.kind!,
            title: f.title.trim(),
            valid_until: new Date(`${f.until}T23:59`).toISOString(),
          });
          await done();
        }}
      >
        {(busy) => (
          <>
            <Select label="النادي" options={Object.fromEntries(clubs.map((c) => [c.id, `${c.name}، ${c.governorate}`]))} error={shown.club_id} {...at('club_id')} />
            <Pick label="بيعمل إيه" options={mandateKinds} error={shown.kind} {...at('kind')} />
            <Field label="الصفة" maxLength={80} placeholder="مثال: مدرب الناشئين" error={shown.title} {...at('title')} />
            <Field label="لحد يوم" type="date" min={wireDate(today)} max={last} error={shown.until} {...at('until')} />
            <Submit busy={busy}>ضيف التفويض</Submit>
          </>
        )}
      </Form>
    </Box>
  );
}

export function Clubs() {
  const clubs = useLoaderData<Club[]>(), { revalidate } = useRevalidator();
  return (
    <Page title="الأندية" side={<NewClub key={clubs.length} done={revalidate} />}>
      {clubs.map((c) => (
        <Box key={c.id} title={c.name}>
          <Facts
            of={[
              ['المحافظة', c.governorate],
              ['الرقم الرسمي', <Phone>{ar(c.official_phone)}</Phone>],
            ]}
          />
        </Box>
      ))}
    </Page>
  );
}

function NewClub({ done }: { done: () => Promise<void> }) {
  const [f, setF] = useState({ name: '', governorate: '', official_phone: '' }), [tried, setTried] = useState(false);
  const at = (key: keyof typeof f) => ({ value: f[key], onChange: (value: string) => setF((now) => ({ ...now, [key]: value })) });
  const phone = f.official_phone.replace(/[\s()-]/g, '');
  const wrong = {
    name: !f.name.trim() && 'اكتب اسم النادي',
    governorate: !f.governorate && 'اختار المحافظة',
    official_phone: !/^\+?\d{3,19}$/.test(phone) && 'اكتب الرقم، أرقام بس',
  };
  const shown: Partial<typeof wrong> = tried ? wrong : {};
  return (
    <Box title="نادي جديد">
      <Form
        does={async () => {
          setTried(true);
          if (Object.values(wrong).some(Boolean)) return showFirstProblem();
          await api.createClub({ name: f.name.trim(), governorate: f.governorate, official_phone: phone });
          await done();
        }}
      >
        {(busy) => (
          <>
            <Field label="الاسم" maxLength={80} error={shown.name} {...at('name')} />
            <Select label="المحافظة" options={Object.fromEntries(governorates.map((g) => [g, g]))} error={shown.governorate} {...at('governorate')} />
            <Field
              label="الرقم الرسمي"
              type="tel"
              inputMode="tel"
              dir="ltr"
              hint="من مصدر رسمي زي موقع النادي، مش من المدرب. ولي الأمر هيتأكد من الدعوة عليه."
              error={shown.official_phone}
              {...at('official_phone')}
            />
            <Submit busy={busy}>ضيف النادي</Submit>
          </>
        )}
      </Form>
    </Box>
  );
}

/** Who changed one person or card, and when. The values themselves are never recorded. */
export function History() {
  const { entries, people } = useLoaderData<{ entries: AuditEntry[]; people: Person[] }>();
  const word = (w: string) => auditWords[w] ?? w;
  const names = new Map(people.map((p) => [p.id, p.name]));
  return (
    <Page title="السجل" back="/">
      <p className="quiet">بيسجل مين غيّر إيه وإمتى، من غير القيم نفسها.</p>
      {!entries.length && <Empty title="مفيش تغييرات مسجلة" />}
      {!!entries.length && (
        <Box>
          <div>
            {entries.map((e, i) => (
              <Line key={i} icon="clock" title={`${word(e.entity)}: ${word(e.action)}${e.changed?.length ? ` (${e.changed.map(word).join('، ')})` : ''}`}>
                {dayAndTime(e.at)}، {e.actor_id ? (names.get(e.actor_id) ?? 'حساب قديم') : 'النظام'}
              </Line>
            ))}
          </div>
        </Box>
      )}
    </Page>
  );
}
