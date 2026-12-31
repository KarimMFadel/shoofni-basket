import { useState } from 'react';
import { Navigate, useLoaderData, useRevalidator, useSearchParams } from 'react-router';
import { api, ApiError, type Passkey } from '../api';
import { dayAndTime, safeNext } from '../format';
import { t } from '../lang';
import { askPasskey, createPasskey } from '../passkey';
import { sure } from '../ui/ask';
import { Page, useSession } from '../ui/page';
import { Act, Box, Empty, Facts, Field, Form, Submit } from '../ui/parts';

const why = t('المراجع بيشوف بيانات كل اللاعيبة، فكود الموبايل لوحده مش كفاية.', "The reviewer sees every player's details, so the phone code alone is not enough.");

/** Between the phone code and the reviewer's pages. */
export function SecondStep() {
  const me = useSession().me!,
    { revalidate } = useRevalidator(),
    [query] = useSearchParams();
  const [lost, setLost] = useState(false);
  if (me.reviewer_step !== 'enrol' && me.reviewer_step !== 'verify') return <Navigate to={safeNext(query.get('next'))} replace />;
  if (me.reviewer_step === 'enrol')
    return (
      <Page title={t('مفتاح الدخول', 'Passkey')} back="/account">
        <p>
          {why}{' '}
          {t(
            'اعمل مفتاح دخول على الجهاز ده، وبعد كده هتدخل ببصمتك أو وشّك أو قفل الجهاز.',
            "Make a passkey on this device, and after that you'll sign in with your fingerprint, face or screen lock.",
          )}
        </p>
        <AddPasskey done={revalidate} />
      </Page>
    );
  return (
    <Page title={t('خطوة كمان', 'One more step')} back="/account">
      <p>
        {why} {t('استخدم مفتاح الدخول بتاعك.', 'Use your passkey.')}
      </p>
      <Act
        look="main"
        does={async () => {
          await api.verifyPasskey(await askPasskey(await api.verifyOptions()));
          await revalidate();
        }}
      >
        {t('ادخل بمفتاح الدخول', 'Sign in with the passkey')}
      </Act>
      <p className="quiet">
        {t('لو المفتاح على موبايل تاني، المتصفح هيعرض عليك تستخدمه من هناك.', 'If the passkey is on another phone, the browser will offer to use it from there.')}
      </p>
      {lost ? (
        <Box title={t('مفتاح جديد', 'New passkey')}>
          <AddPasskey coded done={revalidate} />
        </Box>
      ) : (
        <button type="button" className="btn text" onClick={() => setLost(true)}>
          {t('المفتاح ضاع مني', 'I lost my passkey')}
        </button>
      )}
    </Page>
  );
}

/** The first passkey may need a one-time code from whoever runs the server, so a stolen phone number is not enough. */
function AddPasskey({ coded = false, done }: { coded?: boolean; done: () => Promise<void> }) {
  const [name, setName] = useState(''),
    [code, setCode] = useState(''),
    [needsCode, setNeedsCode] = useState(coded);
  return (
    <Form
      does={async () => {
        let options: unknown;
        try {
          options = await api.enrolOptions(code.trim() || undefined);
        } catch (error) {
          if (!(error instanceof ApiError && error.code === 'enrol_code_needed')) throw error;
          if (needsCode) throw error;
          return setNeedsCode(true);
        }
        await api.enrolPasskey(name.trim(), await createPasskey(options));
        await done();
      }}
    >
      {(busy) => (
        <>
          <Field
            label={t('اسم الجهاز', 'Device name')}
            maxLength={60}
            placeholder={t('مثال: موبايلي', 'Example: my phone')}
            value={name}
            onChange={setName}
            hint={t('عشان تعرفه لو عندك أكتر من جهاز', 'So you can tell it apart if you have more than one device')}
          />
          {needsCode && (
            <Field
              label={t('كود التفعيل', 'Activation code')}
              dir="ltr"
              autoComplete="off"
              value={code}
              onChange={setCode}
              hint={t('كود من المسؤول عن السيرفر، بيتستخدم مرة واحدة', 'A code from whoever runs the server, used once')}
            />
          )}
          <Submit busy={busy} disabled={!name.trim() || (needsCode && !code.trim())}>
            {t('اعمل مفتاح دخول', 'Make a passkey')}
          </Submit>
        </>
      )}
    </Form>
  );
}

export function Passkeys() {
  const list = useLoaderData<Passkey[]>(),
    { revalidate } = useRevalidator();
  return (
    <Page title={t('مفاتيح الدخول', 'Passkeys')} back="/account">
      <p>{t('خلّي عندك مفتاح على جهازين، عشان لو واحد ضاع تقدر تدخل من التاني.', 'Keep a passkey on two devices, so if one is lost you can sign in with the other.')}</p>
      {!list.length && <Empty title={t('مفيش مفاتيح', 'No passkeys')} />}
      {list.map((k) => (
        <Box key={k.id} title={k.name}>
          <Facts
            of={[
              [t('اتعمل', 'Made'), dayAndTime(k.created_at)],
              [t('آخر دخول', 'Last sign-in'), k.last_used_at && dayAndTime(k.last_used_at)],
            ]}
          />
          <Act
            look="bad"
            aria-label={t(`امسح مفتاح ${k.name}`, `Delete the passkey ${k.name}`)}
            disabled={list.length === 1}
            does={async () => {
              if (
                !(await sure(
                  t(`تمسح مفتاح ${k.name}؟`, `Delete passkey ${k.name}?`),
                  t('الجهاز ده مش هيقدر يفتح صفحات المراجع تاني.', "This device won't be able to open the reviewer's pages again."),
                  t('امسح المفتاح', 'Delete the passkey'),
                ))
              )
                return;
              await api.deletePasskey(k.id);
              await revalidate();
            }}
          >
            {t('امسح المفتاح', 'Delete the passkey')}
          </Act>
          {list.length === 1 && <p className="quiet">{t('ده آخر مفتاح. ضيف واحد تاني قبل ما تمسحه.', 'This is the last passkey. Add another before you delete it.')}</p>}
        </Box>
      ))}
      <Box title={t('ضيف جهاز', 'Add a device')}>
        <AddPasskey key={list.length} done={revalidate} />
      </Box>
    </Page>
  );
}
