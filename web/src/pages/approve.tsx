import { termsVersion } from '../operator';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { api, ApiError, Offline, type GuardianQuestion, type Relation } from '../api';
import { answerLasts, eraseDraft, keepDraft, readDraft } from '../drafts';
import { shortDate, years } from '../format';
import { lang, t } from '../lang';
import { siteName } from '../name';
import { say, sure } from '../ui/ask';
import { Icon } from '../ui/icon';
import { useSession } from '../ui/page';
import { loadNewTerms, TermsLine } from '../ui/terms';
import { Act, Box, Check, Field, Form, Go, Note, Pick, showFirstProblem, Submit } from '../ui/parts';
import { consentLasts, errorText, relations } from '../words';
import { playersPhone } from '../waiting';
import { CodeField, Narrow } from './signup';

/**
 * The guardian's page, opened from a message, most often inside WhatsApp. The secret
 * is what follows # in the address, so it reaches no server log. It can read a first
 * name and an age, and decline. Agreeing always needs a code to the guardian's phone.
 */
export function Approve() {
  const token = useLocation().hash.slice(1);
  return <Question key={token} token={token} />;
}

/** A player is or was signed in here. It may be another player than this one. */
const usePlayersPhone = () => !!useSession().me?.player_account || playersPhone();

type Done = 'no' | 'yes' | 'over';
const ended = (error: unknown) => error instanceof ApiError && error.code === 'link_over';

function Question({ token }: { token: string }) {
  const shared = usePlayersPhone();
  const [q, setQ] = useState<GuardianQuestion>(),
    [problem, setProblem] = useState<unknown>(),
    [done, setDone] = useState(() => (token ? undefined : (new URLSearchParams(location.search).get('done') as Done | null)));
  /** The secret is of no more use, so it leaves the address. What happened stays there, for when the page loads again. */
  const finish = useCallback((how: Done) => {
    eraseDraft('approve');
    history.replaceState(null, '', `/approve?done=${how}`);
    setDone(how);
  }, []);
  const ask = useCallback(async () => {
    try {
      setQ(await api.openRequest(token));
      setProblem(undefined);
    } catch (error) {
      if (ended(error) || (error instanceof ApiError && error.code === 'invalid_request')) finish('over');
      else setProblem(error);
    }
  }, [token, finish]);
  const whole = /^[\w-]{43}$/.test(token);
  useEffect(() => {
    if (whole) void ask();
  }, [ask, whole]);

  if (done === 'no')
    return (
      <Narrow erase={false} title={t('رفضت الطلب', 'You declined')}>
        <div className="box">
          <h1>{t('تمام، رفضت الطلب', 'Done, you declined')}</h1>
          <p>
            {t(
              'الحساب ما اتفتحش، ومسحنا بيانات اللاعب. مش محتاج تعمل حاجة تانية.',
              "The account wasn't opened, and we erased the player's details. There is nothing more to do.",
            )}
          </p>
        </div>
      </Narrow>
    );
  if (done === 'over')
    return (
      <Narrow erase={false} title={t('اللينك خلص', 'This link is over')}>
        <div className="box">
          <h1>{t('اللينك ده خلص', 'This link is over')}</h1>
          <p>
            {t(
              'الطلب اترد عليه، أو اتلغى، أو مدته خلصت، أو اللاعب غيّر الرقم. اللينك ده مش هيفتح أي حساب بعد كده.',
              "The request was answered or cancelled, its time ran out, or the player changed the number. This link can't open any account now.",
            )}
          </p>
          <p>
            {shared
              ? t(
                  'لو كنت وافقت، ادخل برقمك من موبايلك إنت، مش من هنا، وشوف حالة حساب اللاعب.',
                  "If you agreed, sign in with your number on your own phone, not here, and see how the player's account stands.",
                )
              : t('لو كنت وافقت، ادخل برقمك وشوف حالة حساب اللاعب.', "If you agreed, sign in with your number and see how the player's account stands.")}
          </p>
          {!shared && <Go to="/login">{t('دخول', 'Sign in')}</Go>}
        </div>
      </Narrow>
    );
  if (done === 'yes')
    return (
      <Narrow erase={false} title={t('وصلتنا موافقتك', 'We have your answer')}>
        <div className="box">
          <h1>{t('شكرًا، وصلتنا موافقتك', 'Thank you, we have your answer')}</h1>
          <p>
            {t(
              'وافقت من موبايل دخل منه لاعب، فما دخّلناكش على حسابك من هنا، عشان يفضل معاك إنت بس. ادخل عليه برقمك من موبايلك، وشوف حالة حساب اللاعب.',
              "You agreed on a phone that a player has used, so we didn't sign you in here. That way your account stays yours alone. Sign in with your number on your own phone to see how the player's account stands.",
            )}
          </p>
        </div>
      </Narrow>
    );
  if (!whole)
    return (
      <Narrow erase={false} title={t('اللينك ناقص', 'The link is incomplete')}>
        <div className="box">
          <h1>{t('اللينك ناقص', 'The link is incomplete')}</h1>
          <p>{t('افتحه تاني من الرسالة نفسها، أو خلي اللاعب يبعته لك من جديد.', 'Open it again from the message itself, or ask the player to send it again.')}</p>
        </div>
      </Narrow>
    );
  if (problem && !q)
    return (
      <Narrow erase={false} title={t('حصلت مشكلة', 'Something went wrong')}>
        <div className="box">
          <h1>{errorText(problem)}</h1>
          <Act does={ask}>{t('جرّب تاني', 'Try again')}</Act>
        </div>
      </Narrow>
    );
  if (!q)
    return (
      <Narrow erase={false} title={t('طلب موافقة', 'A request for your approval')}>
        <p className="quiet center" role="status">
          {t('بنفتح الطلب', 'Opening the request')}
        </p>
      </Narrow>
    );
  return <Answer key={q.text.version} token={token} q={q} again={ask} done={finish} />;
}

/** The accounts this guardian has here: none when nobody, or a player, is signed in, and undefined when we can't know. */
const accountsNow = async () => {
  try {
    return (await api.playerAccounts()).map((a) => a.id);
  } catch (error) {
    return error instanceof ApiError && [401, 403].includes(error.status) ? [] : undefined;
  }
};

function Answer({ token, q, again, done }: { token: string; q: GuardianQuestion; again: () => Promise<void>; done: (how: Done) => void }) {
  const shared = usePlayersPhone();
  const nothing = {
    link: token.slice(0, 8), // Another link starts from the beginning.
    name: '',
    relation: undefined as Relation | undefined,
    agreed: false,
    version: 0, // The text and the terms that were on the screen for all this, and their language.
    terms: 0,
    lang: '',
    request: '',
    devCode: undefined as string | undefined,
    at: 0,
  };
  const [start] = useState(nothing);
  // The person leaves for their messages to read the code, and WhatsApp's browser may load the page again.
  const [f, setF] = useState(() => {
    const kept = readDraft('approve', start);
    if (!kept || Date.now() - kept.at > answerLasts) return start;
    // A new text, or the same one in another language, needs a new yes. A name can stay.
    return kept.version === q.text.version && kept.terms === termsVersion && kept.lang === lang ? kept : { ...kept, agreed: false, request: '', devCode: undefined };
  });
  useEffect(() => keepDraft('approve', start, f), [f, start]);
  const [code, setCode] = useState(''),
    [tried, setTried] = useState(false),
    before = useRef<string[]>(undefined),
    agreed = useRef<'here' | 'elsewhere'>(undefined);
  const at = <K extends 'name' | 'relation' | 'agreed'>(key: K) => ({
    value: f[key],
    onChange: (value: (typeof f)[K]) => setF((now) => ({ ...now, [key]: value, version: q.text.version, terms: termsVersion, lang, at: Date.now() })),
  });
  const wrong = {
    name: !f.name.trim() && t('اكتب اسمك', 'Write your name'),
    relation: !f.relation && t('اختار صلتك باللاعب', 'Choose how you are related'),
    agreed: !f.agreed && t('علّم إنك قريت وموافق الأول', 'Tick that you have read this and agree first'),
  };
  const shown: Partial<typeof wrong> = tried ? wrong : {};

  function answered(where: 'here' | 'elsewhere') {
    agreed.current = where; // The yes is given once.
    keepDraft('approve', start, start);
    if (where === 'elsewhere') {
      // The server signs nobody in on the player's phone: that would hand over the guardian's account.
      return done('yes');
    }
    location.replace('/players?agreed=1');
  }
  async function send() {
    setTried(true);
    if (Object.values(wrong).some(Boolean)) return showFirstProblem();
    try {
      const { dev_code, request_id } = await api.approvalCode(token);
      setCode('');
      setF((now) => ({ ...now, request: request_id, devCode: dev_code, at: Date.now() }));
    } catch (error) {
      if (ended(error)) return done('over');
      throw error;
    }
  }
  async function agree() {
    if (agreed.current) return answered(agreed.current);
    const had = before.current ?? (await accountsNow());
    try {
      const { signed_in } = await api.approve({
        token,
        code,
        request_id: f.request,
        name: f.name.trim(),
        relation: f.relation!,
        version: q.text.version,
        terms_version: f.terms,
        language: lang,
        client: 'web',
      });
      answered(signed_in ? 'here' : 'elsewhere');
    } catch (error) {
      if (error instanceof Offline || (error instanceof ApiError && error.status >= 500)) before.current = had;
      if (ended(error)) {
        // The answer to an earlier try may have been lost. Then the link is over because it worked, and there is an account more than before.
        const now = before.current && (await accountsNow());
        if (now?.some((id) => !before.current!.includes(id))) return answered('here');
        return done('over');
      }
      if (error instanceof ApiError) {
        if (['consent_text_changed', 'terms_changed'].includes(error.code)) {
          // This page holds the older terms. What was written is kept, and the tick is not.
          if (error.code === 'terms_changed') return loadNewTerms();
          say(errorText(error));
          setF((now) => ({ ...now, agreed: false, request: '', devCode: undefined }));
          return again();
        }
      }
      throw error;
    }
  }
  async function no(not_my_child: boolean) {
    const yes = await sure(
      not_my_child ? t('ما تعرفش اللاعب ده؟', "You don't know this player?") : t(`ترفض حساب ${q.first_name}؟`, `Decline ${q.first_name}'s account?`),
      t('الحساب مش هيفتح، وبيانات اللاعب عندنا هتتمسح على طول.', "The account won't open, and we erase the player's details at once."),
      not_my_child ? t('أيوه، ما أعرفوش', "Right, I don't know them") : t('ارفض الطلب', 'Decline the request'),
    );
    if (!yes) return;
    try {
      await api.decline(token, not_my_child);
    } catch (error) {
      // Over already: by an earlier try whose answer was lost, by the other parent, or by time. The account is closed or was agreed to.
      if (ended(error)) return done('over');
      throw error;
    }
    done('no');
  }

  return (
    <Narrow erase={false} title={t('طلب موافقة', 'A request for your approval')}>
      <div>
        <h1>{t(`محتاجين موافقتك على حساب ${q.first_name}`, `We need your approval for ${q.first_name}'s account`)}</h1>
        <p className="quiet">
          {q.first_name}
          {t('،', ',')} {years(q.age)}.{' '}
          {t(
            'وصلنا طلب حساب لاعب سلة بالاسم ده، ورقمك مكتوب كولي الأمر.',
            'We received a request for a basketball player account in this name, with your number as the guardian.',
          )}
        </p>
      </div>
      {shared && (
        <Note title={t('فيه لاعب دخل من الموبايل ده قبل كده.', 'A player has signed in on this phone before.')}>
          <p>
            {t(
              'لو إنت اللاعب، ابعت اللينك لولي أمرك. لو إنت ولي الأمر، الأحسن تفتحه من موبايلك.',
              'If you are the player, send the link to your guardian. If you are the guardian, better open it on your own phone.',
            )}
          </p>
        </Note>
      )}
      {/* On the last step nothing stands between them and the code. */}
      {!f.request && (
        <>
          <Box title={t(`إيه هو ${siteName}؟`, `What is ${siteName}?`)}>
            <p>
              {t(
                'مكان لاعيبة السلة بيورّوا فيه لعبهم، ومدربين الأندية بيدوّروا فيه على لاعيبة. اللاعب بيعمل كارت وفيديو، والمدرب يقدر يدعيه لتمرينة. إحنا لسه في فترة تجربة.',
                'A place where basketball players show their game and club coaches look for players. The player makes a card and a video, and a coach can invite them to a tryout. We are still in a pilot.',
              )}
            </p>
            <ul className="sure tips">
              <li>
                <Icon name="lock" />
                {t('محدش غير المراجع هيشوف حاجة غير لما توافق مرة تانية.', 'Nobody but our reviewer sees anything until you agree a second time.')}
              </li>
              <li>
                <Icon name="ok" />
                {t('أي تمرينة إنت اللي بتوافق عليها أو ترفضها.', 'You say yes or no to every tryout.')}
              </li>
              <li>
                <Icon name="undo" />
                {t('تقدر تسحب موافقتك في أي وقت، وكل حاجة تتمسح.', 'You can withdraw at any time, and everything is erased.')}
              </li>
            </ul>
          </Box>
          <Box title={t('الموافقة', 'What you agree to')}>
            <p className="lines">{t(q.text.body, q.text.body_en)}</p>
            <p>{consentLasts(q.text.valid_days)}</p>
            <p className="quiet">
              {t('التفاصيل في ', 'The details are in the ')}
              <Link to="/privacy">{t('سياسة الخصوصية', 'privacy policy')}</Link>.
            </p>
          </Box>
        </>
      )}
      <div className="box">
        {!f.request ? (
          <Form key="who" does={send}>
            {(busy) => (
              <>
                <Field label={t('اسمك', 'Your name')} autoComplete="name" maxLength={80} error={shown.name} {...at('name')} />
                <Pick label={t('إنت مين للاعب؟', 'Who are you to the player?')} options={relations} error={shown.relation} {...at('relation')} />
                <TermsLine />
                <Check checked={f.agreed} onChange={at('agreed').onChange} error={shown.agreed}>
                  {t(
                    'أنا ولي الأمر، وقريت الموافقة وشروط الاستخدام وموافق عليهم',
                    'I am the guardian. I have read the text above and the terms of use, and agree to both',
                  )}
                </Check>
                <Submit busy={busy}>{t('موافق، ابعت لي كود التأكيد', 'I agree, send me the code')}</Submit>
              </>
            )}
          </Form>
        ) : (
          <Form key="code" does={agree}>
            {(busy) => (
              <>
                <h2>{t('آخر خطوة: الكود', 'Last step: the code')}</h2>
                <p>{t('بعتنا كود من ٦ أرقام على موبايلك، الرقم اللي اللاعب كتبه.', 'We sent a 6-digit code to your phone, the number the player gave.')}</p>
                <CodeField value={code} onChange={setCode} dev={f.devCode} />
                <Submit busy={busy} disabled={code.length !== 6}>
                  {t('أكّد الموافقة', 'Confirm my approval')}
                </Submit>
                <button type="button" className="btn text" onClick={() => setF((now) => ({ ...now, request: '', devCode: undefined }))}>
                  {t('الكود ما وصلش؟ ارجع واطلب واحد جديد', 'No code? Go back and ask for a new one')}
                </button>
              </>
            )}
          </Form>
        )}
      </div>
      <div className="pair">
        <Act look="bad" does={() => no(false)}>
          {t('مش موافق', "I don't agree")}
        </Act>
        <Act look="bad" does={() => no(true)}>
          {t('ما أعرفش اللاعب ده', "I don't know this player")}
        </Act>
      </div>
      <p className="quiet center">
        {t(
          `اللينك شغال لحد ${shortDate(q.expires_at)}. لو ما رديتش، الطلب بيتمسح.`,
          `The link works until ${shortDate(q.expires_at)}. Without an answer, the request is erased.`,
        )}
      </p>
    </Narrow>
  );
}
