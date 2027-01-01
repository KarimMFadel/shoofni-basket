import { useEffect, useState } from 'react';
import { Link, Navigate, useLoaderData, useRevalidator, useSearchParams } from 'react-router';
import { api, ApiError, type Notice } from '../api';
import { digits, dayAndTime, phoneToWire, safeNext, shortDate } from '../format';
import { lang, setLang, t } from '../lang';
import { mode, setMode } from '../mode';
import { eraseDraft, keepDraft, readDraft } from '../drafts';
import { leave } from '../leave';
import { say, sure } from '../ui/ask';
import { Icon, type IconName } from '../ui/icon';
import { Brand, Open, Page, useSession } from '../ui/page';
import { Act, Box, Empty, Facts, Field, Form, Go, Line, Note, Phone, Pick, Submit, Tag } from '../ui/parts';
import { errorText, mandateKinds, modes, notices, reportStays } from '../words';
import { siteName } from '../name';
import { CodeField, RequestClosed } from './signup';

const nothingSent = { phone: '', sentTo: undefined as string | undefined, request: '', devCode: undefined as string | undefined, at: 0 };

export function Login() {
  const { me } = useSession(),
    { revalidate } = useRevalidator(),
    [query] = useSearchParams();
  // Kept while the code is good, because changing the language loads the page again.
  const [before] = useState(() => readDraft('login', nothingSent)),
    kept = before && Date.now() - before.at < 10 * 60_000 ? before : nothingSent;
  const [phone, setPhone] = useState(kept.phone),
    [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState(kept.sentTo),
    [request, setRequest] = useState(kept.request),
    [devCode, setDevCode] = useState(kept.devCode);
  const [problem, setProblem] = useState('');

  if (me) return <Navigate to={safeNext(query.get('next'))} replace />;

  async function send() {
    const wire = phoneToWire(phone);
    setProblem(wire ? '' : t('اكتب رقم موبايل مصري كامل، مثال ٠١٠١٢٣٤٥٦٧٨', 'Write a full Egyptian mobile number, for example 01012345678'));
    if (!wire) return;
    const { dev_code: dev, request_id } = await api.requestCode(wire);
    keepDraft('login', nothingSent, { phone, sentTo: wire, request: request_id, devCode: dev, at: Date.now() });
    setDevCode(dev);
    setRequest(request_id);
    setSentTo(wire);
    setCode('');
  }
  async function enter() {
    try {
      await api.login(sentTo!, code, request);
    } catch (error) {
      // The answer to an earlier try may have been lost, and a code works once.
      if (!(error instanceof ApiError && error.code === 'wrong_code' && (await api.me().catch(() => null)))) throw error;
    }
    keepDraft('login', nothingSent, nothingSent);
    eraseDraft('approve'); // It may be another person's.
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
          <RequestClosed />
          {query.has('unsure') && (
            <Note>
              <p>
                {t(
                  'خرجت من الجهاز ده، بس مش متأكدين إن باقي الطلب اتنفذ. ادخل تاني وشوف.',
                  "You're signed out here, but we're not sure the rest was done. Sign in again to check.",
                )}
              </p>
            </Note>
          )}
          <div className="box">
            <div>
              <h1>{t('أهلًا بيك', 'Welcome')}</h1>
              <p className="quiet">
                {sentTo ? (
                  <>
                    {t('بعتنالك كود على', 'We sent a code to')} <Phone>{digits(sentTo)}</Phone>
                  </>
                ) : (
                  t('اكتب رقمك، وهنبعت لك كود من ٦ أرقام.', "Enter your number and we'll send a 6-digit code.")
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
                      hint={t('رقمك مش بيظهر للمدربين، ولا للنادي غير لو وافقت.', 'Coaches never see your number. The club sees it only if you agree.')}
                      error={problem}
                    />
                    <Submit busy={busy}>{t('ابعت لي الكود', 'Send the code')}</Submit>
                  </>
                )}
              </Form>
            ) : (
              <Form key="code" does={enter}>
                {(busy) => (
                  <>
                    <CodeField value={code} onChange={setCode} dev={devCode} />
                    <Submit busy={busy} disabled={code.length !== 6}>
                      {t('ادخل', 'Sign in')}
                    </Submit>
                    <button
                      type="button"
                      className="btn text"
                      onClick={() => {
                        keepDraft('login', nothingSent, nothingSent);
                        setSentTo(undefined);
                      }}
                    >
                      {t('غيّر الرقم أو اطلب كود جديد', 'Change the number or ask for a new code')}
                    </button>
                  </>
                )}
              </Form>
            )}
          </div>
          <Go to="/signup">{t('لاعب ومعندكش حساب؟ افتح واحد', 'A player without an account? Open one')}</Go>
          <p className="quiet center">
            {t(
              'حسابات أولياء الأمور والمدربين بالدعوة بس دلوقتي. لو معندكش حساب، كلّم اللي دعاك للتجربة.',
              'Accounts for guardians and coaches are by invitation only for now. No account? Contact whoever invited you.',
            )}
          </p>
        </div>
      </div>
    </Open>
  );
}

/** Erases the account of whoever is signed in, after saying what goes with it. */
export function Erase({ look = 'text bad', to }: { look?: string; to?: string }) {
  const me = useSession().me!,
    works = me.is_reviewer || !!me.mandates?.length,
    coach = me.mandates?.some((m) => m.kind === 'coach'),
    asked = me.player_account === 'waiting' || me.player_account === 'held';
  async function erase() {
    const yes = await sure(
      t('تمسح حسابك؟', 'Delete your account?'),
      asked
        ? t(
            'الطلب هيتلغي، واللينك اللي عند ولي أمرك هيقف، وبياناتك هتتمسح. مفيش رجوع بعد كده.' + reportStays,
            "Your request is cancelled, your guardian's link stops working and your details are erased. This can't be undone." + reportStays,
          )
        : me.player_account
          ? t(
              'هنمسح حسابك وكارتك وفيديوهاتك، ودعواتك هتتلغي، وولي أمرك هيعرف. مفيش رجوع بعد كده.' + reportStays,
              "We'll delete your account, your card and your videos, cancel your invitations, and tell your guardian. This can't be undone." + reportStays,
            )
          : !works
            ? t(
                'هنمسح حسابك وكروت اللاعيبة وفيديوهاتهم وحساباتهم، ودعواتهم هتتلغي. مفيش رجوع بعد كده.' + reportStays,
                "We'll delete your account, the players' cards, videos and accounts, and cancel their invitations. This can't be undone." + reportStays,
              )
            : coach
              ? t(
                  'هنمسح حسابك، وصفتك في النادي هتقف، والدعوات اللي بعتها هتتلغي. لو ليك كروت أو حسابات لاعيبة هتتمسح كمان. مفيش رجوع بعد كده.' + reportStays,
                  "We'll delete your account, end your role at the club and cancel the invitations you sent. Any player cards or accounts of yours are deleted too. This can't be undone." +
                    reportStays,
                )
              : me.mandates?.some((m) => m.kind === 'officer')
                ? t(
                    'هنمسح حسابك، والتمرينات الجاية اللي أكدتها هترجع للنادي يأكدها من تاني. لو ليك كروت أو حسابات لاعيبة هتتمسح كمان. مفيش رجوع بعد كده.' +
                      reportStays,
                    "We'll delete your account, and upcoming tryouts you confirmed go back to the club to be confirmed again. Any player cards or accounts of yours are deleted too. This can't be undone." +
                      reportStays,
                  )
                : t(
                    'هنمسح حسابك، ومش هتقدر تعمل شغلك من هنا تاني. لو ليك كروت أو حسابات لاعيبة هتتمسح كمان. مفيش رجوع بعد كده.' + reportStays,
                    "We'll delete your account, and you can't do your work here any more. Any player cards or accounts of yours are deleted too. This can't be undone." +
                      reportStays,
                  ),
      t('امسح كل حاجة', 'Delete everything'),
    );
    if (yes) await leave(api.deleteMe, true, to);
  }
  return (
    <Act look={look} does={erase}>
      {t('امسح حسابي', 'Delete my account')}
    </Act>
  );
}

export function Account() {
  const me = useSession().me!,
    look = mode.use(),
    [chosen, setChosen] = useState(lang); // The choice shows at once, and the page follows.
  const works = me.is_reviewer || !!me.mandates?.length;
  return (
    <Page
      title={t('حسابي', 'Account')}
      side={
        <>
          <Box title={t('الدخول والخروج', 'Signing in and out')}>
            <Act look="wide" does={() => leave(() => api.logout(false))}>
              {t('خروج', 'Sign out')}
            </Act>
            <Act look="wide" does={() => leave(() => api.logout(true), true)}>
              {t('خروج من كل الأجهزة', 'Sign out of all devices')}
            </Act>
            <Erase />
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
          value={chosen}
          onChange={async (l) => {
            if (!l || l === lang) return;
            setChosen(l);
            try {
              await api.setLanguage(l);
              setLang(l);
            } catch (error) {
              setChosen(lang);
              say(errorText(error));
            }
          }}
        />
        <Pick label={t('شكل الموقع', 'Look of the site')} options={modes} value={look} onChange={(m) => m && setMode(m)} />
      </Box>
      <Box>
        <div>
          {works && (
            <Line to="/players" icon="id" title={t('كروت ولادي', "My children's cards")}>
              {t('لو إنت ولي أمر كمان', "If you're a parent too")}
            </Line>
          )}
          <Line to="/reports" icon="flag" title={me.player_account ? t('بلاغاتي', 'My reports') : t('بلاغاتي والحظر', 'My reports and blocks')}>
            {me.player_account ? t('اللي بلّغت عنه', 'What you reported') : t('اللي بلّغت عنه واللي حظرته', 'What you reported and who you blocked')}
          </Line>
          <Line to="/privacy" icon="lock" title={t('سياسة الخصوصية', 'Privacy policy')}>
            {t('بنحفظ إيه ومين بيشوفه', 'What we keep and who sees it')}
          </Line>
          <Line to="/terms" icon="list" title={t('شروط الاستخدام', 'Terms of use')}>
            {t('المسموح والممنوع', "What is and isn't allowed")}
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
                  n.kind === 'approval_held'
                    ? '/review/approvals'
                    : ['account_opened', 'account_held'].includes(n.kind)
                      ? '/players'
                      : n.kind === 'report_opened'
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
