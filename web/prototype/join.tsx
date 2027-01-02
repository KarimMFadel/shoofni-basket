/**
 * Pages and parts that Youssef asked for and the real site doesn't have. youssef.ts puts the parts into the
 * site's own pages, and in-site.ts adds the pages. They talk to the made-up backend only.
 */
import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useRevalidator, useSearchParams } from 'react-router';
import { ApiError, type Notice, type WholeCard } from '../src/api';
import { keepDraft, readDraft } from '../src/drafts';
import { digits, phoneToWire } from '../src/format';
import { lang, t } from '../src/lang';
import { CodeField, Narrow, wholePhone } from '../src/pages/signup';
import { Icon } from '../src/ui/icon';
import { useSession } from '../src/ui/page';
import { Act, Box, Field, Form, Go, Line, Phone, showFirstProblem, Submit } from '../src/ui/parts';
import { by } from '../src/words';
import type { Interest } from './backend';

async function send<T>(path: string, body: unknown): Promise<T> {
  const answer = await fetch(path, { method: 'POST', body: JSON.stringify(body) }),
    got = (await answer.json().catch(() => null)) as T & { code?: string };
  if (!answer.ok) throw new ApiError(answer.status, got?.code ?? 'internal');
  return got;
}

const signIn = (
  <Go to="/login" look="small">
    {t('دخول', 'Sign in')}
  </Go>
);

/** The code was right, and nobody has this number yet. */
export const noAccount = (error: unknown) => error instanceof ApiError && error.code === 'no_account';

export function Join() {
  const { me } = useSession(),
    [query] = useSearchParams(),
    phone = query.get('phone');
  if (me) return <Navigate to="/" replace />;
  return (
    <Narrow title={t('حساب جديد', 'New account')} end={signIn}>
      <div>
        <h1>{t('افتح حساب', 'Open an account')}</h1>
        <p className="quiet">
          {phone ? (
            <>
              {t('الكود صح، بس لسه مفيش حساب على', 'The code is right, but there is no account yet for')} <Phone>{digits(phone)}</Phone>
              {t('. اختار إنت مين:', '. Who are you?')}
            </>
          ) : (
            t('اختار إنت مين:', 'Who are you?')
          )}
        </p>
      </div>
      <Box>
        <div>
          <Line to="/signup" icon="id" title={t('لاعب', 'A player')}>
            {t('كارت بصورة وفيديو. تحت ١٨ سنة ولي الأمر بيوافق', 'A card with a photo and videos. Under 18 the guardian agrees')}
          </Line>
          <Line to={`/join/coach${phone ? `?phone=${encodeURIComponent(phone)}` : ''}`} icon="find" title={t('مدرب', 'A coach')}>
            {t('بتدوّر على لاعيبة وتدعيهم لتمرينة', 'Look for players and invite them to a tryout')}
          </Line>
        </div>
      </Box>
      <p className="quiet center">
        {t('ولي أمر؟ حسابك بيفتح لوحده لما توافق على حساب اللاعب من اللينك اللي هيوصلك.', "A guardian? Your account opens by itself when you approve the player's, from the link you get.")}
      </p>
    </Narrow>
  );
}

const empty = { name: '', club: '', title: '', phone: '' };
/** Name and club, then the code, then the reviewer. Until then a coach sees no player. */
export function JoinCoach() {
  const { me } = useSession(),
    { revalidate } = useRevalidator(),
    navigate = useNavigate(),
    [query] = useSearchParams();
  const [f, setF] = useState(() => readDraft('coach-signup', empty) ?? { ...empty, phone: (query.get('phone') ?? '').replace(/^\+2/, '') }),
    [sent, setSent] = useState<{ to: string; code?: string }>(),
    [code, setCode] = useState(''),
    [tried, setTried] = useState(false);
  // Changing the language loads the page again.
  useEffect(() => {
    if (!me) keepDraft('coach-signup', empty, f);
  }, [f, me]);
  const at = (key: keyof typeof f) => ({ value: f[key], onChange: (value: string) => setF((now) => ({ ...now, [key]: value })) });
  if (me && !sent) return <Navigate to="/" replace />;

  const phone = phoneToWire(f.phone);
  const wrong = {
    name: !f.name.trim() && t('اكتب اسمك', 'Write your name'),
    club: !f.club.trim() && t('اكتب اسم النادي أو الأكاديمية', 'Write the club or academy'),
    title: !f.title.trim() && t('اكتب شغلك هناك', 'Write your role there'),
    phone: !phone && wholePhone,
  };
  const shown: Partial<typeof wrong> = tried ? wrong : {};

  async function ask() {
    setTried(true);
    if (Object.values(wrong).some(Boolean)) return showFirstProblem();
    const { dev_code } = await send<{ dev_code?: string }>('/v1/auth/code', { phone, language: lang });
    setSent({ to: phone!, code: dev_code });
  }
  async function open() {
    await send('/v1/coach-signup', { name: f.name.trim(), club: f.club.trim(), title: f.title.trim(), phone: sent!.to, code });
    keepDraft('coach-signup', empty, empty);
    await revalidate();
    await navigate('/cards', { replace: true });
  }
  return (
    <Narrow title={t('حساب مدرب جديد', 'New coach account')} end={signIn}>
      <div>
        <h1>{t('افتح حساب مدرب', 'Open a coach account')}</h1>
        <p className="quiet">{t('٣ خطوات: بياناتك، الكود، وبعدها بنتأكد من النادي.', 'Three steps: your details, the code, and then we check with the club.')}</p>
      </div>
      <div className="box">
        {!sent ? (
          <Form key="who" does={ask}>
            {(busy) => (
              <>
                <Field label={t('اسمك', 'Your name')} maxLength={60} placeholder={t('مثال: كابتن سامي', 'Example: Coach Sami')} error={shown.name} {...at('name')} />
                <Field label={t('النادي أو الأكاديمية', 'Club or academy')} maxLength={80} placeholder={t('مثال: أكاديمية المثال', 'Example: Example Academy')} error={shown.club} {...at('club')} />
                <Field label={t('شغلك هناك', 'Your role there')} maxLength={60} placeholder={t('مثال: مدرب الناشئين', 'Example: youth coach')} error={shown.title} {...at('title')} />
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
                <Submit busy={busy}>{t('ابعت لي الكود', 'Send me the code')}</Submit>
              </>
            )}
          </Form>
        ) : (
          <Form key="code" does={open}>
            {(busy) => (
              <>
                <p>
                  {t('بعتنالك كود على', 'We sent a code to')} <Phone>{digits(sent.to)}</Phone>
                </p>
                <CodeField value={code} onChange={setCode} dev={sent.code} />
                <Submit busy={busy} disabled={code.length !== 6}>
                  {t('افتح حسابي', 'Open my account')}
                </Submit>
                <button
                  type="button"
                  className="btn text"
                  onClick={() => {
                    setSent(undefined);
                    setCode('');
                  }}
                >
                  {t('عدّل البيانات أو اطلب كود جديد', 'Change the details or ask for a new code')}
                </button>
              </>
            )}
          </Form>
        )}
      </div>
      <p className="quiet center">
        {t('مش هتشوف كروت اللاعيبة غير بعد ما نراجع حسابك، لأن فيهم ناس صغيرين.', "You see the players' cards only after we check your account, because some of them are children.")}
      </p>
    </Narrow>
  );
}

/** Beside the invitation. The family learns who it is, and the coach can't write anything to them. */
export function Interested({ of: c }: { of: WholeCard & { interested?: boolean } }) {
  const { revalidate } = useRevalidator();
  return (
    <Act
      disabled={c.interested}
      does={async () => {
        await send(`/v1/cards/${c.id}/interest`, {});
        await revalidate();
      }}
    >
      <Icon name={c.interested ? 'ok' : 'bell'} />
      {c.interested ? t('عرف إنك مهتم', 'They know') : t('مهتم', 'Interested')}
    </Act>
  );
}

/** Who is interested, in whom. */
export function interestTitle(n: Notice & { interest?: Interest }) {
  if (n.kind !== 'coach_interested' || !n.interest) return undefined;
  const { coach, club, player, girl } = n.interest;
  return player
    ? t(`${coach} من ${club} مهتم بـ${player}`, `${coach} of ${club} is interested in ${player}`)
    : t(`${coach} من ${club} مهتم ${by(girl ? 'girls' : 'boys', 'بيك', 'بيكي')}`, `${coach} of ${club} is interested in you`);
}

/** Youssef wants the site's own number here, and there is none yet. */
export const SiteLine = () => (
  <p>
    <b>{t('كلّم شوفني باسكت:', 'Call Shoofni Basket:')}</b> {t('الرقم لسه هيتحدد', 'the number is still to be set')}
  </p>
);
