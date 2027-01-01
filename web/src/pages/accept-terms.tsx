import { termsVersion } from '../operator';
import { useState } from 'react';
import { Navigate, useLoaderData, useNavigate, useRevalidator, useSearchParams } from 'react-router';
import { api, ApiError, type Player, type PlayerAccount } from '../api';
import { lang, t } from '../lang';
import { leave } from '../leave';
import { sure } from '../ui/ask';
import { Erase } from '../ui/erase';
import { useSession } from '../ui/page';
import { Act, Box, Check, Form, Go, showFirstProblem, Submit } from '../ui/parts';
import { TermsLine } from '../ui/terms';
import { Narrow } from './signup';

/** New terms, for whoever has an account already. Saying no stays possible: everything that leads out is on this page. */
export function AcceptTerms() {
  const { me } = useSession(),
    { players, accounts } = useLoaderData<{ players: Player[]; accounts: PlayerAccount[] }>(),
    { revalidate } = useRevalidator(),
    navigate = useNavigate(),
    [query] = useSearchParams();
  const [ticked, setTicked] = useState<number>(),
    [tried, setTried] = useState(false),
    agreed = ticked === termsVersion;
  const next = query.get('next') ?? '/',
    to = /^\/(?![/\\])/.test(next) ? next : '/';
  if (!me!.terms_needed) return <Navigate to={to} replace />;
  const forget = async (name: string, work: () => Promise<unknown>) => {
    const yes = await sure(
      t(`تمسح كل اللي يخص ${name}؟`, `Delete everything about ${name}?`),
      t(
        'الكارت والصورة والفيديوهات والدعوات هيتمسحوا نهائي، ومعاهم حساب اللاعب لو ليه حساب. مفيش رجوع بعد كده.',
        "The card, the photo, the videos and the invitations are deleted for good, and the player's own account if there is one. This can't be undone.",
      ),
      t('امسح', 'Delete'),
    );
    if (!yes) return;
    await work();
    await revalidate();
  };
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
              if (error instanceof ApiError && error.code === 'terms_changed') return location.reload();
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
            'مش هتقدر تستخدم الموقع من غيرها، بس تقدر تمسح بياناتك أو تبلّغ عن مشكلة.',
            "You can't use the site without them, but you can delete your data or report a problem.",
          )}
        </p>
        {players.map((p) => (
          <Act key={p.id} look="text bad" does={() => forget(p.first_name, () => api.deletePlayer(p.id))}>
            {t(`امسح كارت ${p.first_name}`, `Delete ${p.first_name}'s card`)}
          </Act>
        ))}
        {alone.map((a) => (
          <Act key={a.id} look="text bad" does={() => forget(a.first_name, () => api.deletePlayerAccount(a.id))}>
            {t(`امسح حساب ${a.first_name}`, `Delete ${a.first_name}'s account`)}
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
