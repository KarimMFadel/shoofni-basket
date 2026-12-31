import { useState } from 'react';
import { Navigate, useLoaderData, useRevalidator, useSearchParams } from 'react-router';
import { api, ApiError, type Passkey } from '../api';
import { dayAndTime, safeNext } from '../format';
import { askPasskey, createPasskey } from '../passkey';
import { sure } from '../ui/ask';
import { Page, useSession } from '../ui/page';
import { Act, Box, Empty, Facts, Field, Form, Submit } from '../ui/parts';

const why = 'المراجع بيشوف بيانات كل اللاعيبة، فكود الموبايل لوحده مش كفاية.';

/** Between the phone code and the reviewer's pages. */
export function SecondStep() {
  const me = useSession().me!, { revalidate } = useRevalidator(), [query] = useSearchParams();
  const [lost, setLost] = useState(false);
  if (me.reviewer_step !== 'enrol' && me.reviewer_step !== 'verify') return <Navigate to={safeNext(query.get('next'))} replace />;
  if (me.reviewer_step === 'enrol')
    return (
      <Page title="مفتاح الدخول" back="/account">
        <p>{why} اعمل مفتاح دخول على الجهاز ده، وبعد كده هتدخل ببصمتك أو وشّك أو قفل الجهاز.</p>
        <AddPasskey done={revalidate} />
      </Page>
    );
  return (
    <Page title="خطوة كمان" back="/account">
      <p>{why} استخدم مفتاح الدخول بتاعك.</p>
      <Act
        look="main"
        does={async () => {
          await api.verifyPasskey(await askPasskey(await api.verifyOptions()));
          await revalidate();
        }}
      >
        ادخل بمفتاح الدخول
      </Act>
      <p className="quiet">لو المفتاح على موبايل تاني، المتصفح هيعرض عليك تستخدمه من هناك.</p>
      {lost ? (
        <Box title="مفتاح جديد">
          <AddPasskey coded done={revalidate} />
        </Box>
      ) : (
        <button type="button" className="btn text" onClick={() => setLost(true)}>
          المفتاح ضاع مني
        </button>
      )}
    </Page>
  );
}

/** The first passkey may need a one-time code from whoever runs the server, so a stolen phone number is not enough. */
function AddPasskey({ coded = false, done }: { coded?: boolean; done: () => Promise<void> }) {
  const [name, setName] = useState(''), [code, setCode] = useState(''), [needsCode, setNeedsCode] = useState(coded);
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
          <Field label="اسم الجهاز" maxLength={60} placeholder="مثال: موبايلي" value={name} onChange={setName} hint="عشان تعرفه لو عندك أكتر من جهاز" />
          {needsCode && (
            <Field label="كود التفعيل" dir="ltr" autoComplete="off" value={code} onChange={setCode} hint="كود من المسؤول عن السيرفر، بيتستخدم مرة واحدة" />
          )}
          <Submit busy={busy} disabled={!name.trim() || (needsCode && !code.trim())}>
            اعمل مفتاح دخول
          </Submit>
        </>
      )}
    </Form>
  );
}

export function Passkeys() {
  const list = useLoaderData<Passkey[]>(), { revalidate } = useRevalidator();
  return (
    <Page title="مفاتيح الدخول" back="/account">
      <p>خلّي عندك مفتاح على جهازين، عشان لو واحد ضاع تقدر تدخل من التاني.</p>
      {!list.length && <Empty title="مفيش مفاتيح" />}
      {list.map((k) => (
        <Box key={k.id} title={k.name}>
          <Facts
            of={[
              ['اتعمل', dayAndTime(k.created_at)],
              ['آخر دخول', k.last_used_at && dayAndTime(k.last_used_at)],
            ]}
          />
          <Act
            look="bad"
            aria-label={`امسح مفتاح ${k.name}`}
            disabled={list.length === 1}
            does={async () => {
              if (!(await sure(`تمسح مفتاح ${k.name}؟`, 'الجهاز ده مش هيقدر يفتح صفحات المراجع تاني.', 'امسح المفتاح'))) return;
              await api.deletePasskey(k.id);
              await revalidate();
            }}
          >
            امسح المفتاح
          </Act>
          {list.length === 1 && <p className="quiet">ده آخر مفتاح. ضيف واحد تاني قبل ما تمسحه.</p>}
        </Box>
      ))}
      <Box title="ضيف جهاز">
        <AddPasskey key={list.length} done={revalidate} />
      </Box>
    </Page>
  );
}
