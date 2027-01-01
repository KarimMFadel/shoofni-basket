import { useState } from 'react';
import { useLoaderData, useNavigate, useParams, useRevalidator } from 'react-router';
import { api, type ConsentText, type PlayerAccount } from '../api';
import { ageOn, notABirthday, shortDate, wireDate, wireDay } from '../format';
import { lang, t } from '../lang';
import { say, sure } from '../ui/ask';
import { NotFound, Page, useSession } from '../ui/page';
import { Act, Box, Facts, Field, Form, Go, showFirstProblem, Submit, Tag } from '../ui/parts';
import { accountStates, accountTones, relations, consentLasts } from '../words';

export const AccountTag = ({ of: a }: { of: PlayerAccount }) => <Tag tone={accountTones[a.state]}>{accountStates[a.state]}</Tag>;

/** What the state means for the family, in a sentence. */
export const accountNote = (a: PlayerAccount) =>
  a.state === 'held'
    ? t('موافقتك وصلت. المراجع بيتأكد منها، وبعدها الحساب يفتح.', 'We have your agreement. The reviewer checks it, and then the account opens.')
    : a.state === 'closed'
      ? t(
          'الحساب مقفول، ومحدش شايف حاجة. لو موافقتك خلصت مدتها، وافق من جديد.',
          'The account is closed, and nobody sees anything. If your agreement ran out, agree again.',
        )
      : a.player_id
        ? t('الحساب مفتوح.', 'The account is open.')
        : t(
            'الحساب مفتوح. لما اللاعب يعمل كارته هتلاقيه هنا وفي الإشعارات، عشان تقرر يتعرض ولا لأ.',
            "The account is open. When the player makes their card you'll find it here and in your notifications, and you decide if it may be shown.",
          );

const month = 30 * 86_400_000;

/** One account that I approved, for the guardian: until when, and the way out. */
export function PlayerAccountPage() {
  const { accounts, texts } = useLoaderData<{ accounts: PlayerAccount[]; texts: ConsentText[] }>(),
    { id } = useParams();
  const { revalidate } = useRevalidator(),
    navigate = useNavigate(),
    adult = useSession().meta.adult_age;
  const a = accounts.find((x) => x.id === id),
    text = texts.find((x) => x.kind === 'open_account');
  const [birth, setBirth] = useState(a?.birth_date ?? ''),
    [editing, setEditing] = useState(false),
    [tried, setTried] = useState(false);
  if (!a) return <NotFound />;
  const age = birth ? ageOn(birth) : -1,
    wrong =
      !birth || notABirthday(birth)
        ? t('راجع تاريخ الميلاد', 'Check the date of birth')
        : age >= adult &&
          t('ده حساب لاعب أصغر من ١٨ سنة. لو التاريخ ده صح، ابعت لنا بلاغ.', 'This is the account of a player under 18. If this date is right, send us a report.');
  const again = a.state === 'closed' || Date.parse(a.agreed_until) - Date.now() < month;

  const newer = !!text && text.version !== a.agreed.version,
    renew = text && (
      <>
        <p>{consentLasts(text.valid_days)}</p>
        <Act look="main wide" does={agree}>
          {t('قريت وموافق من جديد', 'I have read this and agree again')}
        </Act>
      </>
    );

  async function agree() {
    try {
      await api.agreeAgain(a!.id, text!.version, lang);
      say(t('اتسجّلت موافقتك من جديد.', 'Your agreement is recorded again.'));
    } finally {
      await revalidate(); // The text may have changed meanwhile.
    }
  }
  async function withdraw() {
    const yes = await sure(
      t(`تسحب موافقتك على حساب ${a!.first_name}؟`, `Withdraw your agreement to ${a!.first_name}'s account?`),
      a!.state === 'held'
        ? t(
            'المراجع مش هيكمّل في الطلب، وحساب اللاعب بيرجع مستني ولي أمر.',
            'The reviewer stops looking at the request, and the account goes back to waiting for a guardian.',
          )
        : t(
            'الحساب هيتقفل، والكارت والصورة والفيديوهات والدعوات هيتمسحوا نهائي. مفيش رجوع بعد كده.',
            "The account closes, and the card, the photo, the videos and the invitations are deleted for good. This can't be undone.",
          ),
      a!.state === 'held' ? t('اسحب الموافقة', 'Withdraw') : t('اسحب وامسح كل حاجة', 'Withdraw and delete everything'),
    );
    if (!yes) return;
    await api.deletePlayerAccount(a!.id);
    await navigate('/players', { replace: true });
  }
  return (
    <Page title={t(`حساب ${a.first_name}`, `${a.first_name}'s account`)} back={a.player_id ? `/players/${a.player_id}` : '/players'}>
      <Box title={a.first_name} end={<AccountTag of={a} />}>
        <p>{accountNote(a)}</p>
        <Facts
          of={[
            [t('إنت', 'You are'), relations[a.relation]],
            [t('موافقتك سارية لحد', 'Your agreement lasts until'), a.state !== 'closed' && shortDate(a.agreed_until)],
            [t('تاريخ الميلاد', 'Date of birth'), a.birth_date && wireDay(a.birth_date)],
          ]}
        />
        {a.player_id && <Go to={`/players/${a.player_id}`}>{t('افتح الكارت', 'Open card')}</Go>}
        {a.birth_date && !editing && (
          <button type="button" className="btn text" onClick={() => setEditing(true)}>
            {t('تاريخ الميلاد غلط؟ صلّحه', 'Wrong date of birth? Correct it')}
          </button>
        )}
        {a.birth_date && editing && (
          <Form
            does={async () => {
              setTried(true);
              if (wrong) return showFirstProblem();
              await api.setBirthDate(a.id, birth);
              setEditing(false);
              await revalidate();
              say(t('تاريخ الميلاد اتصلّح.', 'The date of birth is corrected.'));
            }}
          >
            {(busy) => (
              <>
                <Field
                  label={t('تاريخ الميلاد الصح', 'The right date of birth')}
                  type="date"
                  max={wireDate(new Date())}
                  value={birth}
                  onChange={setBirth}
                  error={tried && wrong}
                />
                <Submit busy={busy}>{t('احفظ', 'Save')}</Submit>
              </>
            )}
          </Form>
        )}
      </Box>
      <Box title={t('اللي وافقت عليه', 'What you agreed to')}>
        <p className="lines">{t(a.agreed.body, a.agreed.body_en)}</p>
        {again && !newer && renew}
      </Box>
      {again && newer && text && (
        <Box title={t('النص الجديد', 'The new text')}>
          <p className="lines">{t(text.body, text.body_en)}</p>
          {renew}
        </Box>
      )}
      <Act look="text bad" does={withdraw}>
        {t('اسحب موافقتي وامسح الحساب', 'Withdraw my agreement and delete the account')}
      </Act>
    </Page>
  );
}
