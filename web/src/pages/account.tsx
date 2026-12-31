import { useEffect, useState } from 'react';
import { Link, Navigate, useLoaderData, useRevalidator, useSearchParams } from 'react-router';
import { api, type Notice } from '../api';
import { ar, dayAndTime, phoneToWire, safeNext, shortDate } from '../format';
import { mode, setMode } from '../mode';
import { uploads } from '../uploads';
import { sure } from '../ui/ask';
import { Page, sectionsOf, useSession } from '../ui/page';
import { Act, Box, Empty, Facts, Field, Form, Go, Phone, Pick, Submit, Tag } from '../ui/parts';
import { mandateKinds, modes, notices, siteName } from '../words';

const whatItIs = 'ملف واضح لكل لاعب، ودعوة لتمرينة بتأكيد النادي وموافقة ولي الأمر.';

export function Home() {
  const { me } = useSession();
  if (me) return <Navigate to={sectionsOf(me)[0]![0]} replace />;
  return (
    <Page title={siteName}>
      <p>{whatItIs}</p>
      <Box title="ولي الأمر">
        <p>تعمل بطاقة للاعب وترفع فيديو قصير، وإنت اللي توافق على كل خطوة وتقدر تسحب موافقتك في أي وقت.</p>
      </Box>
      <Box title="المدرب">
        <p>تكتب محتاج لاعب في مركز إيه وسنه كام، وتشوف المناسبين بس، وترد على كل واحد.</p>
      </Box>
      <Box title="النادي">
        <p>إداري النادي يأكد كل دعوة قبل ما توصل لولي الأمر.</p>
      </Box>
      <Go to="/login" look="main">
        دخول
      </Go>
    </Page>
  );
}

export function Login() {
  const { me } = useSession(), { revalidate } = useRevalidator(), [query] = useSearchParams();
  const [phone, setPhone] = useState(''), [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState<string>(), [devCode, setDevCode] = useState<string>();
  const [problem, setProblem] = useState('');

  if (me) return <Navigate to={safeNext(query.get('next'))} replace />;

  async function send() {
    const wire = phoneToWire(phone);
    setProblem(wire ? '' : 'اكتب رقم الموبايل كامل، مثال ٠١٠١٢٣٤٥٦٧٨');
    if (!wire) return;
    setDevCode(await api.requestCode(wire));
    setSentTo(wire);
    setCode('');
  }
  async function enter() {
    await api.login(sentTo!, code);
    await revalidate();
  }

  return (
    <Page title="دخول" back="/">
      <p>{whatItIs}</p>
      {!sentTo ? (
        <Form key="phone" does={send}>
          {(busy) => (
            <>
              <Field label="رقم الموبايل" type="tel" inputMode="tel" autoComplete="tel" dir="ltr" value={phone} onChange={setPhone} hint="هنبعتلك كود من ٦ أرقام" error={problem} />
              <Submit busy={busy}>ابعت الكود</Submit>
              <p className="quiet">الحسابات بالدعوة بس دلوقتي. لو معندكش حساب، كلّم اللي دعاك للتجربة.</p>
            </>
          )}
        </Form>
      ) : (
        <Form key="code" does={enter}>
          {(busy) => (
            <>
              <p>
                كتبنالك كود على <Phone>{ar(sentTo)}</Phone>
              </p>
              {devCode && <p className="note">نسخة تطوير، الكود: {ar(devCode)}</p>}
              <Field label="الكود" autoFocus inputMode="numeric" autoComplete="one-time-code" dir="ltr" className="input code" maxLength={6} value={code} onChange={(v) => setCode(v.replace(/\D/g, ''))} />
              <Submit busy={busy} disabled={code.length !== 6}>
                دخول
              </Submit>
              <button type="button" className="btn text" onClick={() => setSentTo(undefined)}>
                غيّر الرقم أو اطلب كود جديد
              </button>
            </>
          )}
        </Form>
      )}
    </Page>
  );
}

export function Account() {
  const me = useSession().me!, { revalidate } = useRevalidator(), look = mode.use();
  async function leave(work: () => Promise<unknown>) {
    await work();
    await uploads.cancelAll();
    await revalidate();
  }
  return (
    <Page title="حسابي">
      <Box title={me.name}>
        <Facts of={[['الموبايل', <Phone>{ar(me.phone)}</Phone>]]} />
      </Box>
      {me.mandates?.map((m) => (
        <Box key={m.id} title={m.club_name} end={<Tag tone={m.active ? 'good' : 'wait'}>{m.active ? 'ساري' : 'مستني مراجعة الهوية'}</Tag>}>
          <Facts
            of={[
              ['الصفة', `${mandateKinds[m.kind]}، ${m.title}`],
              ['لحد', shortDate(m.valid_until)],
            ]}
          />
        </Box>
      ))}
      <Box>
        <Pick label="شكل الموقع" options={modes} value={look} onChange={(m) => m && setMode(m)} />
      </Box>
      <Go to="/reports">بلاغاتي والحظر</Go>
      {me.reviewer_step === 'done' && <Go to="/passkeys">مفاتيح الدخول</Go>}
      <Act does={() => leave(() => api.logout(false))}>خروج</Act>
      <Act does={() => leave(() => api.logout(true))}>خروج من كل الأجهزة</Act>
      <Act
        look="bad"
        does={async () => {
          const yes = await sure(
            'تمسح حسابك؟',
            'هنمسح حسابك وبطاقات اللاعيبة وفيديوهاتهم، ودعواتهم هتتلغي. مفيش رجوع بعد كده.',
            'امسح كل حاجة',
          );
          if (yes) await leave(api.deleteMe);
        }}
      >
        امسح حسابي
      </Act>
    </Page>
  );
}

export function Notices() {
  const list = useLoaderData<Notice[]>();
  useEffect(() => {
    if (list.some((n) => !n.read)) api.readNotices().catch(() => {});
  }, [list]);
  return (
    <Page title="الإشعارات" back="/">
      {!list.length && <Empty title="مفيش إشعارات لسه" />}
      {list.map((n) => {
        const to = n.kind === 'report_opened' ? '/review/reports' : n.kind === 'report_closed' ? '/reports' : n.invitation_id ? `/invitations/${n.invitation_id}` : n.player_id && `/players/${n.player_id}`;
        const inside = (
          <>
            <p>
              {!n.read && <Tag tone="wait">جديد</Tag>} {notices[n.kind] ?? 'فيه جديد في حسابك'}
            </p>
            <p className="quiet">{dayAndTime(n.created_at)}</p>
          </>
        );
        return to ? (
          <Link key={n.id} to={to} className="box">
            {inside}
          </Link>
        ) : (
          <Box key={n.id}>{inside}</Box>
        );
      })}
    </Page>
  );
}
