import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, useLoaderData, useRevalidator } from 'react-router';
import { api, ApiError, type MySignUp } from '../api';
import { keepDraft, readDraft } from '../drafts';
import { ageOn, dayAndTime, digits, phoneToWire, shortDate, wireDate } from '../format';
import { lang, t } from '../lang';
import { leave } from '../leave';
import { siteName } from '../name';
import { noteWaiting } from '../waiting';
import { reportStays } from '../words';
import { say, sure } from '../ui/ask';
import { Icon } from '../ui/icon';
import { Brand, Open, useSession } from '../ui/page';
import { Act, Box, Field, Form, Go, Note, Phone, showFirstProblem, Submit } from '../ui/parts';

const minute = 60_000;
export const wholePhone = t('اكتب رقم موبايل مصري كامل، مثال ٠١٠١٢٣٤٥٦٧٨', 'Write a full Egyptian mobile number, for example 01012345678');

/** The code in the development version, and the field for it. */
export function CodeField({ value, onChange, dev }: { value: string; onChange: (value: string) => void; dev?: string }) {
  return (
    <>
      {dev && (
        <Note icon="lock">
          <p>
            {t('نسخة تطوير، الكود:', 'Development version, the code is:')} {digits(dev)}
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
        value={value}
        onChange={(v) => onChange(v.replace(/\D/g, ''))}
      />
    </>
  );
}

/** A narrow page for one thing, for people who aren't signed in or can't do more yet. */
export function Narrow({ title, end, erase, children }: { title: string; end?: ReactNode; erase?: boolean; children: ReactNode }) {
  return (
    <Open title={`${title} • ${siteName}`} look="narrow" start={<Brand />} end={end} erase={erase}>
      <div className="in">
        <div className="auth stack">{children}</div>
      </div>
    </Open>
  );
}

const nothing = {
  first_name: '',
  birth_date: '',
  phone: '',
  guardian: '',
  sentTo: undefined as string | undefined,
  request: '',
  devCode: undefined as string | undefined,
  at: 0,
};

/** The player starts alone. Nothing is stored on the server before the code to their own phone is right. */
export function SignUp() {
  const { me, meta } = useSession(),
    { revalidate } = useRevalidator();
  // Kept for as long as a code is good, because changing the language loads the page again.
  const [f, setF] = useState(() => {
    const kept = readDraft('signup', nothing);
    return kept && Date.now() - kept.at < 15 * minute ? kept : nothing;
  });
  const [code, setCode] = useState(''),
    [tried, setTried] = useState(false);
  useEffect(() => {
    if (!me) keepDraft('signup', nothing, f);
  }, [f, me]);
  const at = (key: 'first_name' | 'birth_date' | 'phone' | 'guardian') => ({
    value: f[key],
    onChange: (value: string) => setF((now) => ({ ...now, [key]: value, at: Date.now() })),
  });
  if (me) return <Navigate to="/" replace />;

  const least = meta.min_signup_age,
    age = f.birth_date ? ageOn(f.birth_date) : -1,
    young = age >= 0 && age < least;
  const phone = phoneToWire(f.phone),
    guardian = phoneToWire(f.guardian);
  const wrong = {
    first_name: !f.first_name.trim()
      ? t('اكتب اسمك الأول', 'Write your first name')
      : !/^[\p{L}\p{M}' ’-]+$/u.test(f.first_name.trim()) && t('الاسم حروف بس', 'A name has letters only'), // It goes into our message to the guardian.
    birth_date: !f.birth_date
      ? t('اختار تاريخ ميلادك', 'Choose your date of birth')
      : (age < 0 || age > 17) && t('التسجيل للاعيبة تحت ١٨ سنة', 'Sign-up is for players under 18'),
    phone: !phone && wholePhone,
    guardian: !guardian ? wholePhone : guardian === phone && t('ده نفس رقمك. اكتب رقم ولي أمرك.', "That is your own number. Write your guardian's."),
  };
  const shown: Partial<typeof wrong> = tried ? wrong : {};

  async function send() {
    setTried(true);
    if (young || Object.values(wrong).some(Boolean)) return showFirstProblem();
    const { dev_code, request_id } = await api.signUpCode(phone!, lang);
    setCode('');
    setF((now) => ({ ...now, sentTo: phone, request: request_id, devCode: dev_code, at: Date.now() }));
  }
  const edit = () => setF((now) => ({ ...now, sentTo: undefined, request: '', devCode: undefined }));
  async function open() {
    try {
      await api.signUp({
        phone: f.sentTo!,
        code,
        request_id: f.request,
        first_name: f.first_name.trim(),
        birth_date: f.birth_date,
        guardian_phone: guardian!,
        language: lang,
        client: 'web',
      });
    } catch (error) {
      // The answer to an earlier try may have been lost, and a code works once.
      const mine = error instanceof ApiError && error.code === 'wrong_code' && (await api.me().catch(() => null));
      if (!mine) throw error;
    }
    keepDraft('signup', nothing, nothing);
    await revalidate();
  }

  return (
    <Narrow
      title={t('حساب لاعب جديد', 'New player account')}
      end={
        <Go to="/login" look="small">
          {t('دخول', 'Sign in')}
        </Go>
      }
    >
      <div>
        <h1>{t('افتح حساب لاعب', 'Open a player account')}</h1>
        <p className="quiet">
          {t(
            'اكتب بياناتك ورقم ولي أمرك. هنبعت له يوافق، والحساب مش هيفتح غير بموافقته.',
            "Write your details and your guardian's number. We'll ask them, and the account opens only if they agree.",
          )}
        </p>
      </div>
      <div className="box">
        {!f.sentTo ? (
          <Form key="details" does={send}>
            {(busy) => (
              <>
                <Field
                  label={t('اسمك الأول', 'Your first name')}
                  autoComplete="given-name"
                  maxLength={40}
                  hint={t('من غير اسم العيلة', 'No family name')}
                  error={shown.first_name}
                  {...at('first_name')}
                />
                <Field
                  label={t('تاريخ ميلادك', 'Your date of birth')}
                  type="date"
                  autoComplete="bday"
                  min={`${new Date().getFullYear() - 18}-01-01`}
                  max={wireDate(new Date())}
                  error={shown.birth_date}
                  {...at('birth_date')}
                />
                {young && (
                  <Note title={t(`لسه أقل من ${digits(least)} سنة؟`, `Younger than ${digits(least)}?`)}>
                    <p>
                      {t(
                        'في السن ده ولي الأمر هو اللي بيفتح الحساب ويعمل كارتك من حسابه هو. ودلوقتي في فترة التجربة حسابات أولياء الأمور بالدعوة بس، فما تقدروش تبدأوا من هنا.',
                        "At this age your guardian opens the account and makes your card from their own. During the pilot guardians join by invitation only, so you can't start here.",
                      )}
                    </p>
                  </Note>
                )}
                <Field
                  label={t('رقم موبايلك', 'Your mobile number')}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  dir="ltr"
                  hint={t('هنبعت لك عليه كود من ٦ أرقام.', "We'll send a 6-digit code to it.")}
                  error={shown.phone}
                  {...at('phone')}
                />
                <Field
                  label={t('رقم موبايل ولي أمرك', "Your guardian's mobile number")}
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  dir="ltr"
                  hint={t('باباك أو مامتك أو اللي مسؤول عنك.', 'Your father, your mother or whoever is responsible for you.')}
                  error={shown.guardian}
                  {...at('guardian')}
                />
                <p className="quiet">
                  {t('بنحفظ إيه عنك ومين بيشوفه؟ اقرا ', 'What do we keep about you, and who sees it? Read the ')}
                  <Link to="/privacy">{t('سياسة الخصوصية', 'privacy policy')}</Link>
                  {t(' مع ولي أمرك.', ' with your guardian.')}
                </p>
                <Submit busy={busy} disabled={young}>
                  {t('ابعت لي الكود', 'Send me the code')}
                </Submit>
              </>
            )}
          </Form>
        ) : (
          <Form key="code" does={open}>
            {(busy) => (
              <>
                <p>
                  {t('بعتنالك كود على', 'We sent a code to')} <Phone>{digits(f.sentTo!)}</Phone>
                </p>
                <CodeField value={code} onChange={setCode} dev={f.devCode} />
                <p className="quiet">
                  {t('بعد الكود هنبعت لولي أمرك على', "After the code, we'll message your guardian on")} <Phone>{digits(guardian ?? '')}</Phone>
                </p>
                <Submit busy={busy} disabled={code.length !== 6}>
                  {t('ابعت لولي أمري', 'Ask my guardian')}
                </Submit>
                <button type="button" className="btn text" onClick={edit}>
                  {t('عدّل البيانات أو اطلب كود جديد', 'Change the details or ask for a new code')}
                </button>
              </>
            )}
          </Form>
        )}
      </div>
      <p className="quiet center">
        {t(
          'رسالة ولي أمرك فيها اسمك الأول بس. ولو ما وافقش، بياناتك بتتمسح.',
          "The message to your guardian holds only your first name. If they don't agree, your details are erased.",
        )}
      </p>
    </Narrow>
  );
}

const ReportLink = () => (
  <>
    <Link to="/report" className="btn text">
      {t('حصلت مشكلة؟ بلّغ عنها', 'Is something wrong? Report it')}
    </Link>
    <Link to="/reports" className="btn text">
      {t('بلاغاتي', 'My reports')}
    </Link>
  </>
);

/** Where a player's account stands until it opens. The page asks again by itself. */
export function Waiting() {
  const s = useLoaderData<MySignUp | null>(),
    me = useSession().me!,
    { revalidate } = useRevalidator();
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) void revalidate();
    }, 20_000);
    return () => clearInterval(timer);
  }, [revalidate]);
  // This page and the site's own idea of who is here load side by side, so one may know first.
  const opened = !me.player_account || s?.state === 'open',
    known = !me.player_account || me.player_account === 'open';
  useEffect(() => {
    if (opened && !known) void revalidate();
  }, [opened, known, revalidate]);
  if (opened) return known ? <Navigate to="/" replace /> : null;

  const out = (
    <Act look="small" does={() => leave(() => api.logout(false))}>
      {t('خروج', 'Sign out')}
    </Act>
  );
  const cancel = async () => {
    const yes = await sure(
      t('تلغي الطلب؟', 'Cancel the request?'),
      s?.state === 'held'
        ? t(
            'بياناتك هتتمسح، وولي أمرك هيعرف. تقدر تبدأ من جديد في أي وقت.' + reportStays,
            'Your details are erased, and we tell your guardian. You can start again at any time.' + reportStays,
          )
        : t(
            'اللينك اللي عند ولي أمرك هيقف، وبياناتك هتتمسح. تقدر تبدأ من جديد في أي وقت.' + reportStays,
            "Your guardian's link stops working and your details are erased. You can start again at any time." + reportStays,
          ),
      t('الغي الطلب', 'Cancel the request'),
    );
    if (yes) await leave(api.deleteMe);
  };
  const erase = async () => {
    const yes = await sure(
      t('تمسح حسابك؟', 'Delete your account?'),
      t(
        'هنمسح حسابك وكارتك وفيديوهاتك، وولي أمرك هيعرف. مفيش رجوع بعد كده.' + reportStays,
        "We'll delete your account, your card and your videos, and tell your guardian. This can't be undone." + reportStays,
      ),
      t('امسح كل حاجة', 'Delete everything'),
    );
    if (yes) await leave(api.deleteMe, true);
  };

  if (!s)
    return (
      <Narrow title={t('الطلب اتقفل', 'The request is closed')} end={out}>
        <div className="box">
          <h1>{t('مدة الطلب خلصت', 'The request ran out of time')}</h1>
          <p>{t('ولي أمرك ما ردش في الوقت. اتكلم معاه، وابدأ من جديد.', "Your guardian didn't answer in time. Talk to them, and start again.")}</p>
          <Act look="main wide" does={() => leave(api.deleteMe, false, '/signup')}>
            {t('ابدأ من جديد', 'Start again')}
          </Act>
        </div>
      </Narrow>
    );
  if (s.state === 'held')
    return (
      <Narrow title={t('فاضل خطوة', 'One step left')} end={out}>
        <div className="box">
          <h1>{t('ولي أمرك وافق', 'Your guardian agreed')}</h1>
          <p>
            {t(
              'فاضل إن حد مننا يكلّمه ويتأكد، وبعدها حسابك يفتح. مش محتاج تعمل حاجة، والصفحة دي هتتحدّث لوحدها.',
              "One of us still has to call them to check, and then your account opens. You don't need to do anything. This page updates by itself.",
            )}
          </p>
        </div>
        <ReportLink />
        <Act look="text bad" does={cancel}>
          {t('الغي الطلب وامسح بياناتي', 'Cancel the request and erase my details')}
        </Act>
      </Narrow>
    );
  if (s.state === 'closed')
    return (
      <Narrow title={t('الحساب مقفول', 'The account is closed')} end={out}>
        <div className="box">
          <h1>{t('حسابك مقفول دلوقتي', 'Your account is closed for now')}</h1>
          <p>
            {t(
              'ممكن تكون مدة موافقة ولي أمرك خلصت. خليه يدخل على حسابه ويشوف حالة حسابك. مفيش مدرب شايف كارتك دلوقتي.',
              "Your guardian's agreement may have run out. Ask them to sign in and look at your account. No coach sees your card now.",
            )}
          </p>
        </div>
        <ReportLink />
        <Act look="text bad" does={erase}>
          {t('امسح حسابي', 'Delete my account')}
        </Act>
      </Narrow>
    );
  return <Asked of={s} out={out} cancel={cancel} />;
}

function Asked({ of: s, out, cancel }: { of: MySignUp; out: ReactNode; cancel: () => Promise<unknown> }) {
  const { revalidate } = useRevalidator();
  const [open, setOpen] = useState(false),
    [phone, setPhone] = useState(''),
    [tried, setTried] = useState(false);
  const wire = phoneToWire(phone),
    link = s.share_link ?? '',
    end = digits((s.guardian_phone ?? '').slice(-3));
  const words = t(
    `محتاج موافقتك كولي أمر على حساب لاعب سلة ليا في ${siteName}. اقرا ووافق من هنا: `,
    `I need your approval, as my guardian, for my basketball player account on ${siteName}. Read and answer here: `,
  );
  const later = !!s.next_message_at && Date.parse(s.next_message_at) > Date.now();
  /** The phone's own list of apps where there is one, and WhatsApp where there isn't. */
  async function share() {
    if (typeof navigator.share !== 'function') return void window.open(`https://wa.me/?text=${encodeURIComponent(words + link)}`, '_blank', 'noopener');
    try {
      await navigator.share({ text: words + link });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) await copy(); // Closed without choosing is fine.
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      say(t('اللينك اتنسخ. ابعته لولي أمرك.', 'The link is copied. Send it to your guardian.'));
    } catch {
      say(t('ما عرفناش ننسخه. دوس على اللينك مطوّل وانسخه.', "We couldn't copy it. Press and hold the link to copy it."));
    }
  }
  return (
    <Narrow title={t('مستنيين ولي أمرك', 'Waiting for your guardian')} end={out}>
      <div>
        <h1>{t('مستنيين موافقة ولي أمرك', 'Waiting for your guardian to agree')}</h1>
        <p className="quiet">{t('الصفحة دي هتتحدّث لوحدها أول ما يرد.', 'This page updates by itself when they answer.')}</p>
      </div>
      <Box>
        <p>
          {s.message_sent_at
            ? t(
                `بعتنا له رسالة، ${dayAndTime(s.message_sent_at)}، على الرقم اللي آخره ${end}.`,
                `We messaged them, ${dayAndTime(s.message_sent_at)}, on the number ending in ${end}.`,
              )
            : s.message_on_its_way
              ? t(
                  `بنبعت له رسالة على الرقم اللي آخره ${end}. ممكن تتأخر، فابعت له اللينك بنفسك كمان.`,
                  `We are messaging them on the number ending in ${end}. It may take a while, so send them the link too.`,
                )
              : t(`ابعت له اللينك بنفسك. رقمه عندنا آخره ${end}.`, `Send them the link yourself. The number you wrote ends in ${end}.`)}
        </p>
        <p>
          {t(
            'اللينك ده لولي أمرك بس. أي حد يفتحه هيشوف اسمك الأول وسنك، ويقدر يرفض الطلب.',
            'This link is for your guardian only. Anyone who opens it sees your first name and age, and can decline the request.',
          )}
        </p>
        <Act look="main wide" does={share}>
          <Icon name="msg" />
          {t('ابعت اللينك لولي أمرك', 'Send your guardian the link')}
        </Act>
        <p className="link" dir="ltr">
          {link}
        </p>
        <Act does={copy}>{t('انسخ اللينك', 'Copy the link')}</Act>
        <p className="quiet">{t('الموافقة محتاجة كود بيوصل على موبايل ولي أمرك هو.', "Agreeing needs a code that goes to your guardian's own phone.")}</p>
      </Box>
      <Box title={t('ما وصلوش حاجة؟', 'Nothing arrived?')}>
        {s.message_sent_at && !s.next_message_at && (
          <p className="quiet">{t('بعتنا كل الرسايل اللي نقدر نبعتها. ابعت له اللينك بنفسك.', 'We sent all the messages we can. Send them the link yourself.')}</p>
        )}
        {s.message_sent_at &&
          s.next_message_at &&
          (later ? (
            <p className="quiet">
              {t(`تقدر تطلب رسالة تانية من ${dayAndTime(s.next_message_at)}.`, `You can ask for another message from ${dayAndTime(s.next_message_at)}.`)}
            </p>
          ) : (
            <Act
              does={async () => {
                await api.resend();
                await revalidate();
                say(t('بعتنا رسالة تانية.', 'We sent another message.'));
              }}
            >
              {t('ابعتوا له رسالة تانية', 'Message them again')}
            </Act>
          ))}
        {s.can_correct && !open && (
          <button type="button" className="btn text" onClick={() => setOpen(true)}>
            {t('الرقم غلط؟ صلّحه', 'Wrong number? Correct it')}
          </button>
        )}
        {s.can_correct && open && (
          <Form
            does={async () => {
              setTried(true);
              if (!wire) return showFirstProblem();
              try {
                await api.correctGuardianPhone(wire);
              } catch (error) {
                // An earlier try whose answer was lost, or another tab.
                if (!(error instanceof ApiError && ['already_corrected', 'same_guardian_phone'].includes(error.code)) || (await api.mySignUp())?.can_correct) throw error;
              }
              setOpen(false);
              await revalidate();
              const saved = (await api.mySignUp())?.guardian_phone?.slice(-3);
              if (saved && saved !== wire.slice(-3))
                return say(
                  t(
                    `الرقم كان اتصلّح قبل كده، واللي متسجّل آخره ${digits(saved)}. الرقم الجديد ما اتحفظش.`,
                    `The number was corrected before, to one ending in ${saved}. The new one wasn't saved.`,
                  ),
                );
              say(t('الرقم اتصلّح، واللينك القديم وقف.', 'The number is corrected, and the old link stopped working.'));
            }}
          >
            {(busy) => (
              <>
                <Field
                  label={t('الرقم الصح لولي أمرك', "Your guardian's right number")}
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  autoFocus
                  dir="ltr"
                  hint={t('ينفع تصلّحه مرة واحدة، فراجعه كويس.', 'You can correct it once, so check it well.')}
                  error={tried && !wire && wholePhone}
                  value={phone}
                  onChange={setPhone}
                />
                <Submit busy={busy}>{t('احفظ الرقم الجديد', 'Save the new number')}</Submit>
              </>
            )}
          </Form>
        )}
        {!s.can_correct && (
          <p className="quiet">
            {t('صلّحت الرقم قبل كده. لو لسه غلط، الغي الطلب وابدأ من جديد.', 'You corrected the number before. If it is still wrong, cancel and start again.')}
          </p>
        )}
        {s.expires_at && (
          <p className="quiet">
            {t(
              `لو ما ردش لحد ${shortDate(s.expires_at)}، الطلب بيتقفل وبياناتك بتتمسح.`,
              `Without an answer by ${shortDate(s.expires_at)}, the request closes and your details are erased.`,
            )}
          </p>
        )}
      </Box>
      <ReportLink />
      <Act look="text bad" does={cancel}>
        {t('الغي الطلب وامسح بياناتي', 'Cancel the request and erase my details')}
      </Act>
    </Narrow>
  );
}

/** What remains of a request that was refused or ran out, or of an account that was closed. The server says neither which nor whose. */
export function RequestClosed() {
  const { closed } = useSession(),
    [seen, setSeen] = useState(false);
  if (!closed || seen) return null;
  return (
    <Note title={t('حسابك مش مفتوح هنا دلوقتي.', "Your account isn't open here now.")}>
      <p>
        {t(
          'ممكن يكون الطلب اترفض، أو مدته خلصت، أو الحساب اتقفل، أو خرجت منه بس. جرّب تدخل برقمك. لو ما نفعش، اتكلم مع ولي أمرك وابدأ من جديد.',
          "The request may have been declined or run out of time, the account may have been closed, or you were only signed out. Try signing in with your number. If that doesn't work, talk to your guardian and start again.",
        )}
      </p>
      <Link to="/signup" className="btn text">
        {t('ابدأ من جديد', 'Start again')}
      </Link>
      <button
        type="button"
        className="btn text"
        onClick={() => {
          noteWaiting(false);
          setSeen(true);
        }}
      >
        {t('تمام', 'OK')}
      </button>
    </Note>
  );
}
