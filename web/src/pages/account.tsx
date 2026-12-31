import { useEffect, useState } from 'react';
import { Link, Navigate, useLoaderData, useRevalidator, useSearchParams } from 'react-router';
import { api, type Notice } from '../api';
import { ar, dayAndTime, phoneToWire, safeNext, shortDate } from '../format';
import { mode, setMode } from '../mode';
import { uploads } from '../uploads';
import { sure } from '../ui/ask';
import { Icon, type IconName } from '../ui/icon';
import { Brand, Open, Page, useSession } from '../ui/page';
import { Act, Box, Empty, Facts, Field, Form, Line, Note, Phone, Pick, Submit, Tag } from '../ui/parts';
import { mandateKinds, modes, notices } from '../words';
import { siteName } from '../name';

export function Login() {
  const { me } = useSession(),
    { revalidate } = useRevalidator(),
    [query] = useSearchParams();
  const [phone, setPhone] = useState(''),
    [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState<string>(),
    [devCode, setDevCode] = useState<string>();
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
    <Open
      title={`دخول • ${siteName}`}
      start={
        <Link to="/" className="btn text plain">
          <Icon name="back" />
          الرئيسية
        </Link>
      }
    >
      <div className="in">
        <div className="auth">
          <Brand />
          <div className="box">
            <div>
              <h1>أهلًا بيك</h1>
              <p className="quiet">
                {sentTo ? (
                  <>
                    كتبنالك كود على <Phone>{ar(sentTo)}</Phone>
                  </>
                ) : (
                  'اكتب رقم موبايلك، وهنبعتلك كود من ٦ أرقام.'
                )}
              </p>
            </div>
            {!sentTo ? (
              <Form key="phone" does={send}>
                {(busy) => (
                  <>
                    <Field
                      label="رقم الموبايل"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      dir="ltr"
                      value={phone}
                      onChange={setPhone}
                      hint="رقمك مش بيظهر لحد من غير موافقتك"
                      error={problem}
                    />
                    <Submit busy={busy}>ابعت الكود</Submit>
                  </>
                )}
              </Form>
            ) : (
              <Form key="code" does={enter}>
                {(busy) => (
                  <>
                    {devCode && (
                      <Note icon="lock">
                        <p>نسخة تطوير، الكود: {ar(devCode)}</p>
                      </Note>
                    )}
                    <Field
                      label="الكود"
                      autoFocus
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      dir="ltr"
                      className="input code"
                      maxLength={6}
                      value={code}
                      onChange={(v) => setCode(v.replace(/\D/g, ''))}
                    />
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
          </div>
          <p className="quiet center">الحسابات بالدعوة بس دلوقتي. لو معندكش حساب، كلّم اللي دعاك للتجربة.</p>
        </div>
      </div>
    </Open>
  );
}

export function Account() {
  const me = useSession().me!,
    { revalidate } = useRevalidator(),
    look = mode.use();
  async function leave(work: () => Promise<unknown>) {
    await work();
    await uploads.cancelAll();
    await revalidate();
  }
  return (
    <Page
      title="حسابي"
      side={
        <>
          <Box title="الدخول والخروج">
            <Act look="wide" does={() => leave(() => api.logout(false))}>
              خروج
            </Act>
            <Act look="wide" does={() => leave(() => api.logout(true))}>
              خروج من كل الأجهزة
            </Act>
            <Act
              look="text bad"
              does={async () => {
                const yes = await sure('تمسح حسابك؟', 'هنمسح حسابك وكروت اللاعيبة وفيديوهاتهم، ودعواتهم هتتلغي. مفيش رجوع بعد كده.', 'امسح كل حاجة');
                if (yes) await leave(api.deleteMe);
              }}
            >
              امسح حسابي
            </Act>
          </Box>
        </>
      }
    >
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
      <Box>
        <div>
          <Line to="/reports" icon="flag" title="بلاغاتي والحظر">
            اللي بلّغت عنه واللي حظرته
          </Line>
          {me.reviewer_step === 'done' && (
            <Line to="/passkeys" icon="lock" title="مفاتيح الدخول">
              الأجهزة اللي بتفتح صفحات المراجع
            </Line>
          )}
        </div>
      </Box>
    </Page>
  );
}

const noticeIcon = (kind: string): IconName => (kind.startsWith('report') ? 'flag' : kind.startsWith('invitation') ? 'cal' : kind.startsWith('video') ? 'vid' : 'id');

export function Notices() {
  const list = useLoaderData<Notice[]>();
  useEffect(() => {
    if (list.some((n) => !n.read)) api.readNotices().catch(() => {});
  }, [list]);
  return (
    <Page title="الإشعارات" back="/">
      {!list.length && <Empty title="مفيش إشعارات لسه" />}
      {!!list.length && (
        <Box>
          <div>
            {list.map((n) => (
              <Line
                key={n.id}
                icon={noticeIcon(n.kind)}
                isNew={!n.read}
                title={notices[n.kind] ?? 'فيه جديد في حسابك'}
                to={
                  n.kind === 'report_opened'
                    ? '/review/reports'
                    : n.kind === 'report_closed'
                      ? '/reports'
                      : n.invitation_id
                        ? `/invitations/${n.invitation_id}`
                        : (n.player_id && `/players/${n.player_id}`) || undefined
                }
              >
                {dayAndTime(n.created_at)}
              </Line>
            ))}
          </div>
        </Box>
      )}
    </Page>
  );
}
