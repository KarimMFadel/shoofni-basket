import { useEffect, useState } from 'react';
import { Link, Navigate, useLoaderData, useRevalidator, useSearchParams } from 'react-router';
import { api, type Notice } from '../api';
import { digits, dayAndTime, phoneToWire, safeNext, shortDate } from '../format';
import { lang, setLang, t } from '../lang';
import { mode, setMode } from '../mode';
import { uploads } from '../uploads';
import { say, sure } from '../ui/ask';
import { Icon, type IconName } from '../ui/icon';
import { Brand, Open, Page, useSession } from '../ui/page';
import { Act, Box, Empty, Facts, Field, Form, Line, Note, Phone, Pick, Submit, Tag } from '../ui/parts';
import { errorText, mandateKinds, modes, notices } from '../words';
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
    setProblem(wire ? '' : t('اكتب رقم الموبايل كامل، مثال ٠١٠١٢٣٤٥٦٧٨', 'Write the full mobile number, for example 01012345678'));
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
      title={t(`دخول • ${siteName}`, `Sign in • ${siteName}`)}
      start={
        <Link to="/" className="btn text plain">
          <Icon name="back" />
          {t('الرئيسية', 'Home')}
        </Link>
      }
    >
      <div className="in">
        <div className="auth">
          <Brand />
          <div className="box">
            <div>
              <h1>{t('أهلًا بيك', 'Welcome')}</h1>
              <p className="quiet">
                {sentTo ? (
                  <>
                    {t('كتبنالك كود على', 'We sent a code to')} <Phone>{digits(sentTo)}</Phone>
                  </>
                ) : (
                  t('اكتب رقم موبايلك، وهنبعتلك كود من ٦ أرقام.', "Write your mobile number, and we'll send you a 6-digit code.")
                )}
              </p>
            </div>
            {!sentTo ? (
              <Form key="phone" does={send}>
                {(busy) => (
                  <>
                    <Field
                      label={t('رقم الموبايل', 'Mobile number')}
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      dir="ltr"
                      value={phone}
                      onChange={setPhone}
                      hint={t('رقمك مش بيظهر لحد من غير موافقتك', 'Nobody sees your number unless you agree')}
                      error={problem}
                    />
                    <Submit busy={busy}>{t('ابعت الكود', 'Send the code')}</Submit>
                  </>
                )}
              </Form>
            ) : (
              <Form key="code" does={enter}>
                {(busy) => (
                  <>
                    {devCode && (
                      <Note icon="lock">
                        <p>
                          {t('نسخة تطوير، الكود:', 'Development version, the code is:')} {digits(devCode)}
                        </p>
                      </Note>
                    )}
                    <Field
                      label={t('الكود', 'Code')}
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
                      {t('دخول', 'Sign in')}
                    </Submit>
                    <button type="button" className="btn text" onClick={() => setSentTo(undefined)}>
                      {t('غيّر الرقم أو اطلب كود جديد', 'Change the number or ask for a new code')}
                    </button>
                  </>
                )}
              </Form>
            )}
          </div>
          <p className="quiet center">
            {t(
              'الحسابات بالدعوة بس دلوقتي. لو معندكش حساب، كلّم اللي دعاك للتجربة.',
              "Accounts are by invitation for now. If you don't have one, contact whoever invited you.",
            )}
          </p>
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
      title={t('حسابي', 'Account')}
      side={
        <>
          <Box title={t('الدخول والخروج', 'Signing in and out')}>
            <Act look="wide" does={() => leave(() => api.logout(false))}>
              {t('خروج', 'Sign out')}
            </Act>
            <Act look="wide" does={() => leave(() => api.logout(true))}>
              {t('خروج من كل الأجهزة', 'Sign out of all devices')}
            </Act>
            <Act
              look="text bad"
              does={async () => {
                const yes = await sure(
                  t('تمسح حسابك؟', 'Delete your account?'),
                  t(
                    'هنمسح حسابك وكروت اللاعيبة وفيديوهاتهم، ودعواتهم هتتلغي. مفيش رجوع بعد كده.',
                    "We'll delete your account, the players' cards and their videos, and cancel their invitations. This can't be undone.",
                  ),
                  t('امسح كل حاجة', 'Delete everything'),
                );
                if (yes) await leave(api.deleteMe);
              }}
            >
              {t('امسح حسابي', 'Delete my account')}
            </Act>
          </Box>
        </>
      }
    >
      <Box title={me.name}>
        <Facts of={[[t('الموبايل', 'Mobile'), <Phone>{digits(me.phone)}</Phone>]]} />
      </Box>
      {me.mandates?.map((m) => (
        <Box
          key={m.id}
          title={m.club_name}
          end={<Tag tone={m.active ? 'good' : 'wait'}>{m.active ? t('ساري', 'Current') : t('مستني مراجعة الهوية', 'Waiting for the identity check')}</Tag>}
        >
          <Facts
            of={[
              [t('الصفة', 'Role'), t(`${mandateKinds[m.kind]}، ${m.title}`, `${mandateKinds[m.kind]}, ${m.title}`)],
              [t('لحد', 'Until'), shortDate(m.valid_until)],
            ]}
          />
        </Box>
      ))}
      <Box>
        <Pick
          label={t('اللغة (Language)', 'Language (اللغة)')}
          options={{ ar: 'العربية', en: 'English' }}
          value={lang}
          onChange={async (l) => {
            if (!l || l === lang) return;
            try {
              await api.setLanguage(l);
              setLang(l);
            } catch (error) {
              say(errorText(error));
            }
          }}
        />
        <Pick label={t('شكل الموقع', 'Look of the site')} options={modes} value={look} onChange={(m) => m && setMode(m)} />
      </Box>
      <Box>
        <div>
          <Line to="/reports" icon="flag" title={t('بلاغاتي والحظر', 'My reports and blocks')}>
            {t('اللي بلّغت عنه واللي حظرته', 'What you reported and who you blocked')}
          </Line>
          {me.reviewer_step === 'done' && (
            <Line to="/passkeys" icon="lock" title={t('مفاتيح الدخول', 'Passkeys')}>
              {t('الأجهزة اللي بتفتح صفحات المراجع', "The devices that open the reviewer's pages")}
            </Line>
          )}
        </div>
      </Box>
    </Page>
  );
}

const noticeIcon = (kind: string): IconName =>
  kind.startsWith('report') ? 'flag' : kind === 'answers_due' ? 'clock' : kind.startsWith('invitation') ? 'cal' : kind.startsWith('video') ? 'vid' : 'id';

export function Notices() {
  const list = useLoaderData<Notice[]>();
  useEffect(() => {
    if (list.some((n) => !n.read)) api.readNotices().catch(() => {});
  }, [list]);
  return (
    <Page title={t('الإشعارات', 'Notifications')} back="/">
      {!list.length && <Empty title={t('مفيش إشعارات لسه', 'No notifications yet')} />}
      {!!list.length && (
        <Box>
          <div>
            {list.map((n) => (
              <Line
                key={n.id}
                icon={noticeIcon(n.kind)}
                isNew={!n.read}
                title={notices[n.kind] ?? t('فيه جديد في حسابك', 'There is something new in your account')}
                to={
                  n.kind === 'report_opened'
                    ? '/review/reports'
                    : n.kind === 'report_closed'
                      ? '/reports'
                      : n.need_id
                        ? `/needs/${n.need_id}`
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
