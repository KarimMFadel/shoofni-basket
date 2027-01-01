import { termsVersion } from '../operator';
import { useState } from 'react';
import { Navigate, useLoaderData, useNavigate, useRevalidator, useSearchParams } from 'react-router';
import { api, ApiError, consentOf, showKind, type Invitation, type Player, type PlayerAccount } from '../api';
import { lang, t } from '../lang';
import { dayAndTime, safeNext } from '../format';
import { leave } from '../leave';
import { askText, sure } from '../ui/ask';
import { Erase } from '../ui/erase';
import { useSession } from '../ui/page';
import { Act, Box, Check, Form, Go, showFirstProblem, Submit } from '../ui/parts';
import { loadNewTerms, TermsLine } from '../ui/terms';
import { Narrow } from './signup';

/** New terms, for whoever has an account already. Saying no stays possible: everything that leads out is on this page. */
export function AcceptTerms() {
  const { me } = useSession(),
    { players, accounts, invitations } = useLoaderData<{ players: Player[]; accounts: PlayerAccount[]; invitations: Invitation[] }>(),
    { revalidate } = useRevalidator(),
    navigate = useNavigate(),
    [query] = useSearchParams();
  const [ticked, setTicked] = useState<number>(),
    [tried, setTried] = useState(false),
    agreed = ticked === termsVersion;
  const to = safeNext(query.get('next'));
  if (!me!.terms_needed) return <Navigate to={to} replace />;
  const ask = async (title: string, body: string, yes: string, work: () => Promise<unknown>) => {
    if (!(await sure(title, body, yes))) return;
    await work();
    await revalidate();
  };
  const live = invitations.filter((i) => !i.over && i.as !== 'player' && ['awaiting_club', 'awaiting_guardian', 'accepted'].includes(i.state));
  const cancel = async (i: Invitation) => {
    const reason = await askText({
      title: t('تلغي الدعوة؟', 'Cancel the invitation?'),
      yes: t('الغي الدعوة', 'Cancel the invitation'),
      bad: true,
      text: { hint: t('السبب (اختياري). المدرب أو إداري النادي والمراجع هيشوفوه', 'Reason (optional). The coach or the club officer, and our reviewer, will see it') },
    });
    if (reason === null) return;
    await api.cancelInvitation(i.id, reason);
    await revalidate();
  };
  const hide = (p: Player) =>
    ask(
      t('تسحب الموافقة على عرض الكارت؟', 'Withdraw your consent to showing the card?'),
      t(
        'الكارت هيختفي من الموقع فورًا، والدعوات هتتلغي، والصورة والفيديوهات هيتمسحوا نهائي. باقي الكارت بيفضل عندك.',
        'The card leaves the site at once, the invitations are cancelled, and the photo and videos are deleted for good. The rest of the card stays yours.',
      ),
      t('اسحب الموافقة', 'Withdraw consent'),
      () => api.withdrawConsent(p.id, showKind(p)),
    );
  const erase = (p: Player) =>
    ask(
      t(`تمسح كل اللي يخص ${p.first_name}؟`, `Delete everything about ${p.first_name}?`),
      p.own_account
        ? t(
            `الكارت والصورة والفيديوهات والدعوات هيتمسحوا نهائي، ومعاهم حساب ${p.first_name}. مفيش رجوع بعد كده.`,
            `The card, the photo, the videos and the invitations are deleted for good, and so is ${p.first_name}'s own account. This can't be undone.`,
          )
        : t(
            'الكارت والصورة والفيديوهات والدعوات هيتمسحوا نهائي. مفيش رجوع بعد كده.',
            "The card, the photo, the videos and the invitations are deleted for good. This can't be undone.",
          ),
      t('امسح', 'Delete'),
      () => api.deletePlayer(p.id),
    );
  const drop = (a: PlayerAccount) =>
    ask(
      t(`تسحب موافقتك على حساب ${a.first_name}؟`, `Withdraw your agreement to ${a.first_name}'s account?`),
      a.state === 'held'
        ? t(
            'المراجع مش هيكمّل في الطلب، وحساب اللاعب بيرجع مستني ولي أمر.',
            'The reviewer stops looking at the request, and the account goes back to waiting for a guardian.',
          )
        : t('الحساب هيتقفل وبياناته هتتمسح نهائي. مفيش رجوع بعد كده.', "The account closes and its details are deleted for good. This can't be undone."),
      t('اسحب الموافقة', 'Withdraw'),
      () => api.deletePlayerAccount(a.id),
    );
  const alone = accounts.filter((a) => !players.some((p) => p.id === a.player_id));
  return (
    <Narrow
      title={t('شروط الاستخدام', 'Terms of use')}
      erase={false}
      end={
        <Act look="small" does={() => leave(() => api.logout(false))}>
          {t('خروج', 'Sign out')}
        </Act>
      }
    >
      <h1>{t('اقرا الشروط ووافق عشان تكمّل', 'Read the terms and accept them to go on')}</h1>
      <Box>
        <Form
          does={async () => {
            setTried(true);
            if (!agreed) return showFirstProblem();
            try {
              await api.acceptTerms(termsVersion, lang);
            } catch (error) {
              // This page holds the older terms.
              if (error instanceof ApiError && error.code === 'terms_changed') return loadNewTerms();
              throw error;
            }
            await revalidate();
            await navigate(to, { replace: true });
          }}
        >
          {(busy) => (
            <>
              <TermsLine others={!!me!.mandates?.length || me!.is_reviewer} />
              <Check
                checked={agreed}
                onChange={(on) => setTicked(on ? termsVersion : undefined)}
                error={tried && !agreed && t('علّم إنك قريت وموافق الأول', 'Tick that you have read this and agree first')}
              >
                {t('قريت شروط الاستخدام وموافق عليها', 'I have read the terms of use and accept them')}
              </Check>
              <Submit busy={busy}>{t('موافق، كمّل', 'I accept, go on')}</Submit>
            </>
          )}
        </Form>
      </Box>
      <Box title={t('مش موافق؟', "Don't want to accept?")}>
        <p className="quiet">
          {t(
            'مش هتقدر تستخدم الموقع من غيرها، بس تقدر تلغي دعوة أو تخفي الكارت أو تمسح بياناتك أو تبلّغ عن مشكلة.',
            "You can't use the site without them, but you can cancel an invitation, hide a card, delete your data or report a problem.",
          )}
        </p>
        {live.map((i) => (
          <div key={i.id}>
            <p>
              {t('دعوة', 'Invitation for')} {i.player?.first_name}
              {t('، ', ', ')}
              {i.club.name}
              {i.details && t('، ', ', ') + dayAndTime(i.details.starts_at)}
            </p>
            <Act look="text bad" aria-label={t(`الغي دعوة ${i.player?.first_name ?? ''}`, `Cancel ${i.player?.first_name ?? ''}'s invitation`)} does={() => cancel(i)}>
              {t('الغي الدعوة', 'Cancel the invitation')}
            </Act>
          </div>
        ))}
        {players.map((p) => (
          <div key={p.id} className="wrap">
            {consentOf(p, showKind(p)) && (
              <Act look="text" does={() => hide(p)}>
                {t(`اخفي كارت ${p.first_name}`, `Hide ${p.first_name}'s card`)}
              </Act>
            )}
            {/* An adult's own card goes with their account, below. */}
            {!p.adult && (
              <Act look="text bad" does={() => erase(p)}>
                {t(`امسح كارت ${p.first_name}`, `Delete ${p.first_name}'s card`)}
              </Act>
            )}
          </div>
        ))}
        {alone.map((a) => (
          <Act key={a.id} look="text bad" does={() => drop(a)}>
            {t(`اسحب موافقتي على حساب ${a.first_name}`, `Withdraw my agreement to ${a.first_name}'s account`)}
          </Act>
        ))}
        <Go to="/report" look="text">
          {t('بلّغ عن مشكلة', 'Report a problem')}
        </Go>
        <Erase />
      </Box>
    </Narrow>
  );
}
