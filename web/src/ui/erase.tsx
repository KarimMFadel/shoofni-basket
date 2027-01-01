import { Link } from 'react-router';
import { api } from '../api';
import { t } from '../lang';
import { erased, leave } from '../leave';
import { reportStays } from '../words';
import { sure } from './ask';
import { useSession } from './page';
import { Act } from './parts';

async function work() {
  await api.deleteMe();
  try {
    sessionStorage.setItem(erased, '1');
  } catch {
    // Storage may be off. Then the page shows its usual words instead.
  }
}

/** Erases the account of whoever is signed in, after saying what goes with it. */
export function Erase({ look = 'text bad', to }: { look?: string; to?: string }) {
  const me = useSession().me!,
    works = me.is_reviewer || !!me.mandates?.length,
    coach = me.mandates?.some((m) => m.kind === 'coach');
  async function erase() {
    const yes = await sure(
      t(`تمسح حسابك، ${me.name}؟`, `Delete your account, ${me.name}?`),
      me.adult_player
        ? t(
            'هنمسح حسابك وكارتك وصورتك وفيديوهاتك، ودعواتك هتتلغي. ولو إنت ولي أمر لاعيبة تحت ١٨، حساباتهم وكروتهم وصورهم وفيديوهاتهم هتتمسح كمان. مفيش رجوع بعد كده.' +
              reportStays,
            "We'll delete your account, your card, your photo and your videos, and cancel your invitations. If you are the guardian of players under 18, their accounts, cards, photos and videos are deleted too. This can't be undone." +
              reportStays,
          )
        : me.player_account === 'waiting'
          ? t(
              'الطلب هيتلغي، واللينك اللي عند ولي أمرك هيقف، وبياناتك هتتمسح. مفيش رجوع بعد كده.' + reportStays,
              "Your request is cancelled, your guardian's link stops working and your details are erased. This can't be undone." + reportStays,
            )
          : me.player_account === 'held'
            ? t(
                'الطلب هيتلغي، وبياناتك هتتمسح. ولو إنت تحت ١٨، ولي أمرك هيعرف. مفيش رجوع بعد كده.' + reportStays,
                "Your request is cancelled, and your details are erased. If you are under 18, we tell your guardian. This can't be undone." + reportStays,
              )
            : me.player_account
              ? t(
                  'هنمسح حسابك وكارتك وصورتك وفيديوهاتك، ودعواتك هتتلغي. ولو إنت تحت ١٨، ولي أمرك هيعرف. مفيش رجوع بعد كده.' + reportStays,
                  "We'll delete your account, your card, your photo and your videos, and cancel your invitations. If you are under 18, we tell your guardian. This can't be undone." +
                    reportStays,
                )
              : !works
                ? t(
                    'هنمسح حسابك وكروت اللاعيبة وصورهم وفيديوهاتهم وحساباتهم، ودعواتهم هتتلغي. مفيش رجوع بعد كده.' + reportStays,
                    "We'll delete your account, the players' cards, photos, videos and accounts, and cancel their invitations. This can't be undone." +
                      reportStays,
                  )
                : coach
                  ? t(
                      'هنمسح حسابك، وصفتك في النادي هتقف، والدعوات اللي بعتها هتتلغي. لو ليك كروت أو حسابات لاعيبة هتتمسح كمان. مفيش رجوع بعد كده.' +
                        reportStays,
                      "We'll delete your account, end your role at the club and cancel the invitations you sent. Any player cards or accounts of yours are deleted too. This can't be undone." +
                        reportStays,
                    )
                  : me.mandates?.some((m) => m.kind === 'officer')
                    ? t(
                        'هنمسح حسابك، وصفتك في النادي هتقف، ومش هتقدر تتابع دعوات ناديك من هنا. لو ليك كروت أو حسابات لاعيبة هتتمسح كمان. مفيش رجوع بعد كده.' +
                          reportStays,
                        "We'll delete your account and end your role at the club, and you can't follow your club's invitations here any more. Any player cards or accounts of yours are deleted too. This can't be undone." +
                          reportStays,
                      )
                    : t(
                        'هنمسح حسابك، ومش هتقدر تعمل شغلك من هنا تاني. لو ليك كروت أو حسابات لاعيبة هتتمسح كمان. مفيش رجوع بعد كده.' + reportStays,
                        "We'll delete your account, and you can't do your work here any more. Any player cards or accounts of yours are deleted too. This can't be undone." +
                          reportStays,
                      ),
      t('امسح كل حاجة', 'Delete everything'),
    );
    if (yes) await leave(work, true, to);
  }
  // The server refuses it before the passkey: a stolen number must not remove a reviewer.
  if (me.is_reviewer && me.reviewer_step !== 'done')
    return (
      <Link to="/second-step?next=/delete-account" className={`btn ${look}`}>
        {t('ادخل بالمفتاح الأول عشان تمسح حسابك', 'Use your passkey first to delete your account')}
      </Link>
    );
  return (
    <Act look={look} does={erase}>
      {t('امسح حسابي', 'Delete my account')}
    </Act>
  );
}
