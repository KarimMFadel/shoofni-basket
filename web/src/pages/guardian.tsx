import { useEffect, useState } from 'react';
import { Link, Navigate, useLoaderData, useNavigate, useParams, useRevalidator, useSearchParams } from 'react-router';
import {
  api,
  ApiError,
  consentOf,
  counts,
  kindsOf,
  showKind,
  live,
  playable,
  roomLeft,
  waitsForMe,
  type ConsentKind,
  type ConsentText,
  type Invitation,
  type MySignUp,
  type Player,
  type PlayerAccount,
  type PlayerInput,
  type Video,
} from '../api';
import { ageOn, notABirthday, digits, dayAndTime, height, minutes, shortDate, wireDate, years } from '../format';
import { lang, t } from '../lang';
import { uploads, type UploadState } from '../uploads';
import { leave } from '../leave';
import { say, sure } from '../ui/ask';
import { useDraft } from '../ui/draft';
import { CourtPick, Face } from '../ui/art';
import { Icon, type IconName } from '../ui/icon';
import { Page, useSession } from '../ui/page';
import { accountNote, AccountTag } from './player-account';
import { SocialFields, SocialLinks, socialDraft, socialToSend, socialWrong } from '../ui/social';
import { Act, Box, CardFacts, Many, Check, Empty, Field, Form, Go, Note, Pick, PlayerLine, Select, showFirstProblem, Submit, Tag } from '../ui/parts';
import { Watch } from '../ui/watch';
import { Clubs, clubDrafts, clubsToSend, clubsWrong } from '../ui/clubs';
import { PhotoBox } from './photo-box';
import {
  by,
  categories,
  consentTitles,
  days,
  governorates,
  hands,
  playerStatuses,
  playerTones,
  positions,
  registrations,
  settings,
  shownTo,
  sources,
  videoFailureText,
  videoStatuses,
} from '../words';

const facts = (p: Player) => [years(ageOn(p.birth_date)), p.height_cm ? height(p.height_cm) : t('الطول مش معروف', 'height not known')];
const Status = ({ of }: { of: Player }) =>
  of.status === 'published' ? (
    <Tag tone={of.shown_to === 'everyone' ? 'good' : 'wait'}>{shownTo[of.shown_to]}</Tag>
  ) : (
    <Tag tone={playerTones[of.status]}>{playerStatuses[of.status]}</Tag>
  );

export function Players() {
  const { players, invitations, accounts } = useLoaderData<{ players: Player[]; invitations: Invitation[]; accounts: PlayerAccount[] }>();
  const me = useSession().me!,
    adult = me.adult_player,
    // An adult player may also be somebody's guardian. Then there is a list.
    mine = !!me.player_account || (adult && !accounts.length && players.every((p) => p.adult)),
    [query] = useSearchParams();
  // A player has one card, so there is no list to show.
  if (mine && players[0]) return <Navigate to={`/players/${players[0].id}`} replace />;
  if (mine)
    return (
      <Page title={t('كارتي', 'My card')}>
        <Empty title={t('حسابك اتفتح. اعمل كارتك', 'Your account is open. Make your card')}>
          <p>
            {adult
              ? t(
                  'مركزك وطولك ولعبت فين. هتاخد حوالي ٣ دقايق. وبعدها إنت اللي تقرر يتعرض ولا لأ.',
                  'Your position, height and where you played. It takes about 3 minutes. Then you decide if it may be shown.',
                )
              : t(
                  'مركزك وطولك ولعبت فين. هتاخد حوالي ٣ دقايق. وبعدها ولي أمرك يقرر يتعرض ولا لأ.',
                  'Your position, height and where you played. It takes about 3 minutes. Then your guardian decides if it may be shown.',
                )}
          </p>
          <Go to="/players/new" look="main">
            {t('اعمل كارتي', 'Make my card')}
          </Go>
        </Empty>
      </Page>
    );
  // Those with a card that is fine are reached from the card.
  const beside = accounts.filter((a) => !a.player_id || a.state !== 'open');
  const theirs = beside.map((a) => (
    <Box key={a.id} title={a.first_name} end={<AccountTag of={a} />}>
      <p>{accountNote(a)}</p>
      <Go to={`/players/accounts/${a.id}`} look="small">
        {t('شوف الحساب', 'See the account')}
        <span className="sr">
          {' '}
          {t('بتاع', 'of')} {a.first_name}
        </span>
      </Go>
    </Box>
  ));
  const thanks = query.has('agreed') && !!accounts.length && (
    <Note icon="ok" title={t('وصلتنا موافقتك، شكرًا.', 'We have your agreement, thank you.')}>
      <p>
        {t(
          'ده حسابك إنت. ادخل عليه في أي وقت برقمك، وتقدر تسحب موافقتك من هنا.',
          'This is your own account. Sign in at any time with your number. You can withdraw your agreement here.',
        )}
      </p>
      <p>
        {t(
          'لو ده موبايل اللاعب أو حد تاني، اخرج من هنا عشان حسابك يفضل معاك إنت بس.',
          "If this is the player's phone, or somebody else's, sign out here so that your account stays yours alone.",
        )}
      </p>
      <Act look="small" does={() => leave(() => api.logout(false))}>
        {t('خروج', 'Sign out')}
      </Act>
    </Note>
  );
  /** An adult player adds no card but their own. */
  const add = adult ? (
    !players.some((p) => p.adult) && <Go to="/players/new">{t('اعمل كارتي', 'Make my card')}</Go>
  ) : (
    <Go to="/players/new">
      <Icon name="plus" />
      {t('ضيف لاعب', 'Add a player')}
    </Go>
  );
  if (!players.length && accounts.length)
    return (
      <Page title={t('لاعيبتي', 'My players')}>
        {thanks}
        {theirs}
        {adult && add}
      </Page>
    );
  if (!players.length)
    return (
      <Page title={t('لاعيبتي', 'My players')}>
        <Empty title={t('لسه مفيش لاعيبة', 'No players yet')}>
          <p>
            {t('ضيف كارت اللاعب: مركزه وطوله ولعب فين. هتاخد حوالي ٣ دقايق.', "Add the player's card: position, height and where they played. It takes about 3 minutes.")}
          </p>
          <Go to="/players/new" look="main">
            {t('ضيف لاعب', 'Add a player')}
          </Go>
        </Empty>
      </Page>
    );
  const waiting = invitations.filter(waitsForMe);
  return (
    <Page
      title={t('لاعيبتي', 'My players')}
      full
      lead={
        waiting.length === 1
          ? t(`${waiting[0]!.player?.first_name}: فيه دعوة مستنية ردك.`, `${waiting[0]!.player?.first_name}: an invitation is waiting for your answer.`)
          : waiting.length > 1 && t(`فيه ${digits(waiting.length)} دعوات مستنيين ردك.`, `${digits(waiting.length)} invitations are waiting for your answer.`)
      }
      end={add}
    >
      {thanks}
      {!!theirs.length && <div className="g2">{theirs}</div>}
      <div className="g2">
        {players.map((p) => {
          const own = invitations.filter((i) => i.player?.id === p.id && live(i));
          const next = own.find(waitsForMe) ?? own[0];
          return (
            <article key={p.id} className="box person">
              <Face of={p.category} photo={p.photos?.find((x) => x.status === 'approved')?.photo?.large} />
              <PlayerLine of={p} facts={facts(p)}>
                <Status of={p} />
                {next && (
                  <b>
                    {next.details
                      ? t(`دعوة: ${dayAndTime(next.details.starts_at)}`, `Invitation: ${dayAndTime(next.details.starts_at)}`)
                      : t('فيه دعوة', 'There is an invitation')}
                  </b>
                )}
              </PlayerLine>
              <div className="do">
                {next && (
                  <Go to={`/invitations/${next.id}`} look={waitsForMe(next) ? 'small main' : 'small'}>
                    {t('شوف الدعوة', 'See invitation')}
                  </Go>
                )}
                <Go to={`/players/${p.id}`} look="small">
                  {t('افتح الكارت', 'Open card')}
                  <span className="sr">
                    {' '}
                    {t('بتاع', 'for')} {p.first_name}
                  </span>
                </Go>
              </div>
            </article>
          );
        })}
      </div>
    </Page>
  );
}

/** One player, for the family: what is done, what is left, and the clips. Consents are the guardian's. */
export function PlayerPage() {
  const { player: p, account } = useLoaderData<{ player: Player; account?: PlayerAccount }>(),
    { meta, me } = useSession();
  /** A player under 18, whose guardian decides. */
  const mine = !!me!.player_account,
    own = mine || p.adult;
  const { revalidate } = useRevalidator(),
    navigate = useNavigate();
  const here = `/players/${p.id}`,
    videos = p.videos ?? [];
  const show = showKind(p),
    agreed = !!consentOf(p, show),
    /** The yes to the account itself is enough to keep clips. */
    mayAdd = agreed || p.own_account;
  /** Reviewed, but without a live yes: it ran out, or the player turned 18. */
  const shut = p.status === 'published' && p.shown_to === 'nobody',
    /** The yes was to a text that spoke of coaches only. */
    older = p.shown_to === 'coaches',
    /** 18 now, on a card that somebody else made for them. Nobody's yes here can show it. */
    grown = !p.adult && !p.own_account && ageOn(p.birth_date) >= meta.adult_age;
  const left = roomLeft(p, meta),
    limit = meta.max_player_seconds * 1000;
  const room = videos.filter(counts).length < meta.max_clips && left >= 1000;

  useEffect(() => uploads.onFinished(() => void revalidate()), [revalidate]);
  // Preparing a clip takes the server under a minute, so look again until it's done.
  const preparing = videos.some((v) => v.status === 'processing');
  useEffect(() => {
    if (!preparing) return;
    const timer = setInterval(() => void revalidate(), 4000);
    return () => clearInterval(timer);
  }, [preparing, revalidate]);

  async function withdraw(kind: ConsentKind) {
    const shows = kind === show;
    const yes = await sure(
      t('تسحب الموافقة؟', 'Withdraw your consent?'),
      shows
        ? t(
            'الكارت هيختفي من الموقع فورًا، والدعوات هتتلغي، والصورة والفيديوهات هيتمسحوا نهائي.',
            'The card leaves the site at once, the invitations are cancelled, and the photo and videos are deleted for good.',
          )
        : p.adult
          ? t('المدرب مش هيقدر يسأل عنك في النادي السابق.', "The coach won't be able to ask about you at the previous club.")
          : t(`المدرب مش هيقدر يسأل عن ${p.first_name} في النادي السابق.`, `The coach won't be able to ask about ${p.first_name} at the previous club.`),
      t('اسحب الموافقة', 'Withdraw consent'),
    );
    if (!yes) return;
    await api.withdrawConsent(p.id, kind);
    if (shows) await Promise.all(videos.map((v) => uploads.cancel(v.id)));
    await revalidate();
  }

  return (
    <Page
      title={own ? t('كارتي', 'My card') : t(`كارت ${p.first_name}`, `${p.first_name}'s card`)}
      back={own ? undefined : '/players'}
      bottom={
        (p.status === 'draft' || p.status === 'rejected') &&
        (agreed || !mine) &&
        (agreed ? (
          <Act
            look="main wide"
            does={async () => {
              await api.submitPlayer(p.id);
              await revalidate();
            }}
          >
            {t('ابعت الكارت للمراجعة', 'Send the card for review')}
          </Act>
        ) : (
          <Go to={`${here}/consent/${show}?then=submit`} look="main wide">
            {t('ابعت الكارت للمراجعة', 'Send the card for review')}
          </Go>
        ))
      }
      side={
        <>
          <Box title={mine ? t('موافقة ولي أمرك', "Your guardian's consent") : t('موافقتك', 'Your consent')}>
            {kindsOf(p).map((kind) => {
              const yes = consentOf(p, kind);
              return (
                <div key={kind} className="row line">
                  <div className="grow">
                    <p>{consentTitles[kind]}</p>
                    <p className="quiet">
                      {yes
                        ? mine
                          ? t(`موافق لحد ${shortDate(yes.expires_at)}`, `Agreed until ${shortDate(yes.expires_at)}`)
                          : t(`موافق لحد ${shortDate(yes.expires_at)}`, `You agreed until ${shortDate(yes.expires_at)}`)
                        : mine
                          ? t('لسه ما وافقش', "They haven't agreed yet")
                          : t('لسه ما وافقتش', "You haven't agreed")}
                    </p>
                  </div>
                  {mine ? null : yes ? (
                    <Act look="text bad" does={() => withdraw(kind)}>
                      {t('اسحب', 'Withdraw')}
                    </Act>
                  ) : (
                    <Go to={`${here}/consent/${kind}`} look="text">
                      {t('اقرا وقرر', 'Read and decide')}
                    </Go>
                  )}
                </div>
              );
            })}
            {account && <Go to={`/players/accounts/${account.id}`}>{t(`حساب ${p.first_name} وموافقتك عليه`, `${p.first_name}'s account and your agreement to it`)}</Go>}
          </Box>

          {!own && (
            <Act
              look="text bad"
              does={async () => {
                const yes = await sure(
                  t(`تمسح كارت ${p.first_name}؟`, `Delete ${p.first_name}'s card?`),
                  p.own_account
                    ? t(
                        'الكارت والصورة والفيديوهات والدعوات هيتمسحوا نهائي، ومعاهم حساب اللاعب نفسه، ومش هيقدر يدخل عليه تاني. مفيش رجوع بعد كده.',
                        "The card, the photo, the videos and the invitations are deleted for good, and so is the player's own account: they can't sign in to it any more. This can't be undone.",
                      )
                    : t(
                        'الكارت والصورة والفيديوهات والدعوات هيتمسحوا نهائي، ومفيش رجوع.',
                        "The card, the photo, the videos and the invitations are deleted for good. This can't be undone.",
                      ),
                  p.own_account ? t('امسح الكارت والحساب', 'Delete the card and the account') : t('امسح الكارت', 'Delete the card'),
                );
                if (!yes) return;
                await api.deletePlayer(p.id);
                await Promise.all(videos.map((v) => uploads.cancel(v.id)));
                await navigate('/players', { replace: true });
              }}
            >
              {t(`امسح كارت ${p.first_name}`, `Delete ${p.first_name}'s card`)}
            </Act>
          )}
        </>
      }
    >
      <section className="box person">
        <Face of={p.category} photo={p.photos?.find((x) => x.status === 'approved')?.photo?.large} />
        <PlayerLine of={p} facts={facts(p)}>
          {shut ? <Tag tone="wait">{t('مش ظاهر', 'Hidden')}</Tag> : <Status of={p} />}
        </PlayerLine>
      </section>
      {shut && (
        <Note tone="bad" title={t('مفيش حد شايف الكارت دلوقتي.', 'Nobody can see the card now.')}>
          <p>
            {grown
              ? t(
                  `${p.first_name} بقى ١٨ سنة أو أكتر، فموافقتك ما بقتش تنفع. عشان الكارت يظهر، لازم يفتح حساب بنفسه ويعمل كارته.`,
                  `${p.first_name} is 18 or older now, so your consent no longer counts. To be seen, they open their own account and make their own card.`,
                )
              : mine
                ? t('محتاج موافقة ولي أمرك من جديد على عرضه.', 'Your guardian needs to agree to showing it again.')
                : t('محتاج موافقتك على عرضه. لما توافق هيظهر على طول.', 'It needs your consent to showing it. Once you agree, it shows again at once.')}
          </p>
          {!mine && !grown && (
            <Go to={`${here}/consent/${show}`} look="small">
              {t('اقرا وقرر', 'Read and decide')}
            </Go>
          )}
        </Note>
      )}
      {older && (
        <Note title={t('الكارت ظاهر للمدربين بس.', 'Only coaches can see the card.')}>
          <p>
            {mine
              ? t(
                  'عشان كل المشتركين يشوفوه، ولي أمرك يقرا الموافقة الجديدة ويوافق عليها.',
                  'For all members to see it, your guardian has to read the new consent and agree to it.',
                )
              : t(
                  'دلوقتي اللاعيبة وكل اللي عندهم حساب مفتوح بيقدروا يشوفوا الكروت، بس لو وافقت. لو ما وافقتش، هيفضل زي ما هو.',
                  'Players and everyone else with an open account can see cards now, but only if you agree. If you do not, this one stays as it is.',
                )}
          </p>
          {!mine && (
            <Go to={`${here}/consent/${show}`} look="small">
              {t('اقرا وقرر', 'Read and decide')}
            </Go>
          )}
        </Note>
      )}
      {p.status === 'rejected' && p.review_note && (
        <Note tone="bad">
          <p>
            {t('المراجع كتب:', 'The reviewer wrote:')} {p.review_note}
          </p>
        </Note>
      )}

      {(p.status === 'draft' || p.status === 'rejected') && (
        <Box
          title={
            p.status === 'rejected' ? t('الكارت محتاج تعديل', 'The card needs changes') : agreed ? t('فاضل خطوة', 'One step left') : t('فاضل خطوتين', 'Two steps left')
          }
        >
          <p className="quiet">
            {mine && !agreed
              ? t(
                  'محدش غير المراجع شايف الكارت لسه. ولي أمرك يدخل على حسابه ويوافق على عرضه، وبعدها الكارت يتبعت للمراجعة.',
                  'Nobody but the reviewer can see the card yet. Your guardian signs in and agrees to showing it, and then it can be sent for review.',
                )
              : t('محدش شايف الكارت لسه. راجعه وابعته، والمراجع هيشوفه الأول.', 'Nobody can see the card yet. Check it and send it. The reviewer looks at it first.')}
          </p>
          <ul className="sure tips">
            {(
              [
                p.status === 'rejected' ? ['warn', t('عدّل اللي المراجع كتبه', 'Fix what the reviewer wrote')] : ['ok', t('الكارت كامل', 'The card is complete')],
                [
                  agreed ? 'ok' : 'clock',
                  mine
                    ? agreed
                      ? t('ولي أمرك وافق على عرض الكارت والفيديو', 'Your guardian agreed to showing the card and video')
                      : t('ولي أمرك يوافق على عرض الكارت والفيديو', 'Your guardian agrees to showing the card and video')
                    : agreed
                      ? t('وافقت على عرض الكارت والفيديو', 'You agreed to showing the card and video')
                      : t('اقرا الموافقة على عرض الكارت والفيديو', 'Read the consent to showing the card and video'),
                ],
                videos.some(playable) ? ['ok', t('فيه فيديو', 'It has a video')] : ['plus', t('ضيف فيديو لو عندك (اختياري)', 'Add a video if you have one (optional)')],
                ['clock', mine ? t('بعدها الكارت يتراجع', 'Then the card is reviewed') : t('ابعت الكارت للمراجعة', 'Send the card for review')],
              ] as [IconName, string][]
            ).map(([icon, text]) => (
              <li key={text} className={icon === 'ok' ? '' : 'todo'}>
                <Icon name={icon} />
                {text}
              </li>
            ))}
          </ul>
        </Box>
      )}
      <PhotoBox of={p} first={mayAdd && !(older && !mine) ? undefined : `${here}/consent/${show}`} older={older} />
      <Box
        title={t('الفيديو', 'Video')}
        end={<span className="quiet">{t(`${minutes(limit - left)} من ${minutes(limit)}`, `${minutes(limit - left)} of ${minutes(limit)}`)}</span>}
      >
        <progress value={limit - left} max={limit} aria-label={t('المستخدم من وقت الفيديو', 'Video time used')} />
        {!videos.length && (
          <p>
            {t(
              `لحد ${digits(meta.max_clips)} فيديوهات، مجموعهم ${minutes(limit)} دقيقة. أحسن فيديو من ماتش، ورقم القميص باين.`,
              `Up to ${digits(meta.max_clips)} videos, ${minutes(limit)} in all. A game video is best, with the shirt number in view.`,
            )}
          </p>
        )}
        <Clips of={videos} />
        {room && (
          <Go to={mayAdd ? `${here}/clip` : `${here}/consent/${show}?then=clip`}>
            <Icon name="plus" />
            {t('ضيف فيديو', 'Add video')}
          </Go>
        )}
      </Box>

      <Box
        title={t('الكارت', 'Card')}
        end={
          <Go to={`${here}/edit`} look="text">
            {t('عدّل', 'Edit')}
          </Go>
        }
      >
        <CardFacts of={p} />
        {!!p.social?.length && (
          <div className="stack tight">
            <h3>{t('سوشيال ميديا', 'Social media')}</h3>
            <SocialLinks of={p.social} remove={(site) => api.deleteSocial(p.id, site).then(() => revalidate())} />
            {p.status === 'published' && !p.social_shown && (
              <p className="quiet">
                {t(
                  'مش ظاهرة للناس لسه، لأن الموافقة القديمة ما كانش فيها السوشيال ميديا.',
                  'Others do not see them yet, because the earlier consent did not cover social media.',
                )}{' '}
                {!mine && !grown && <Link to={`${here}/consent/${show}`}>{t('اقرا الموافقة الجديدة', 'Read the new consent')}</Link>}
              </p>
            )}
          </div>
        )}
        {p.no_marketing && (
          <p className="quiet">{t('متسجّل عندنا إن الكارت ده ما يستخدمش في التسويق.', 'We have noted that this card is not to be used in marketing.')}</p>
        )}
      </Box>
    </Page>
  );
}

function clipNote(v: Video, sending: UploadState | undefined) {
  if (v.status === 'uploading') {
    if (!sending)
      return t(
        'الرفع بدأ من جهاز أو صفحة تانية، أو الملف اتمسح. كمّله من هناك، أو امسحه وارفع تاني.',
        'The upload started on another device or page, or the file was deleted. Go on from there, or delete it and upload again.',
      );
    if (sending.problem === 'waiting')
      return t('النت واقف. هيكمّل لوحده من مكانه، سيب الصفحة مفتوحة.', 'The internet is down. It goes on by itself from where it stopped. Keep the page open.');
    if (sending.problem === 'signed_out') return t('سجّل دخولك من تاني عشان يكمّل', 'Sign in again so it can go on');
    return sending.progress >= 0.99
      ? t('اترفع، وبنتأكد منه', "Uploaded, and we're checking it")
      : t(`بنرفع ${digits(Math.round(sending.progress * 100))}٪. سيب الصفحة مفتوحة.`, `Uploading ${digits(Math.round(sending.progress * 100))}%. Keep the page open.`);
  }
  if (v.status === 'failed') return videoFailureText(v.failure ?? '');
  if (v.status === 'rejected' && v.failure) return t(`المراجع كتب: ${v.failure}`, `The reviewer wrote: ${v.failure}`);
  return videoStatuses[v.status];
}

function Clips({ of }: { of: Video[] }) {
  const sending = uploads.use(),
    { revalidate } = useRevalidator();
  const [open, setOpen] = useState<string>();
  return of.map((v) => {
    const up = v.status === 'uploading' ? sending[v.id] : undefined;
    const name = t(
      `${(settings as Record<string, string>)[v.setting] ?? 'فيديو'}، ${minutes(v.duration_ms)}`,
      `${(settings as Record<string, string>)[v.setting] ?? 'Video'}, ${minutes(v.duration_ms)}`,
    );
    return (
      <div key={v.id} className="stack">
        <div className="row">
          <div className="grow">
            <p>{name}</p>
            {up && <progress value={up.progress} aria-label={t('الرفع', 'Upload')} />}
            <p className="quiet">{clipNote(v, up)}</p>
          </div>
          {playable(v) && (
            <button type="button" className="btn text" aria-expanded={open === v.id} onClick={() => setOpen(open === v.id ? undefined : v.id)}>
              {open === v.id ? t('اقفله', 'Close it') : t('شغّله', 'Play')}
            </button>
          )}
          <Act
            look="text bad"
            aria-label={t(`امسح فيديو ${name}`, `Delete video ${name}`)}
            does={async () => {
              if (!(await sure(t('تمسح الفيديو؟', 'Delete the video?'), t('هيتمسح من عندنا نهائي.', "We'll delete it for good."), t('امسح', 'Delete')))) return;
              await api.deleteVideo(v.id);
              await uploads.cancel(v.id);
              await revalidate();
            }}
          >
            {t('امسح', 'Delete')}
          </Act>
        </div>
        {open === v.id && playable(v) && <Watch video={v} />}
      </div>
    );
  });
}

/** The whole text comes first, and the yes is a separate act under it. */
export function ConsentPage() {
  const { player, texts } = useLoaderData<{ player: Player; texts: ConsentText[] }>();
  const { kind } = useParams<{ kind: ConsentKind }>(),
    [query] = useSearchParams();
  const navigate = useNavigate(),
    { revalidate } = useRevalidator();
  const text = texts.find((t) => t.kind === kind),
    here = `/players/${player.id}`,
    then = query.get('then');
  if (useSession().me!.player_account) return <Navigate to={here} replace />; // Only the guardian decides.
  if (!text || !kind)
    return (
      <Page title={t('الموافقة', 'Consent')} back={here}>
        {t('النص ده مش موجود.', "This text doesn't exist.")}
      </Page>
    );

  async function agree() {
    try {
      await api.grantConsent(player.id, kind!, text!.version, lang);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'consent_text_changed') await revalidate();
      throw error;
    }
    if (then === 'submit') await api.submitPlayer(player.id);
    await navigate(then === 'clip' ? `${here}/clip` : here, { replace: true });
  }
  return (
    <Page
      title={consentTitles[kind]}
      back={here}
      bottom={
        <Act look="main wide" does={agree}>
          {then === 'submit' ? t('قريت وموافق، ابعت الكارت', 'I have read this and agree, send the card') : t('قريت وموافق', 'I have read this and agree')}
        </Act>
      }
    >
      <Box title={player.adult ? t('عن نفسك', 'For yourself') : t(`بالنيابة عن ${player.first_name}`, `On behalf of ${player.first_name}`)}>
        <p className="lines">{t(text.body, text.body_en)}</p>
      </Box>
      <p className="quiet">
        {t('الموافقة سارية', 'Your consent lasts')} {digits(text.valid_days)}{' '}
        {player.adult
          ? t('يوم، وتقدر تسحبها في أي وقت من كارتك.', 'days, and you can withdraw it at any time from your card.')
          : t('يوم، وتقدر تسحبها في أي وقت من كارت اللاعب.', "days, and you can withdraw it at any time from the player's card.")}
      </p>
    </Page>
  );
}

const girlRegistrations = { ...registrations, free: t('حرة', registrations.free), registered: t('مقيّدة', registrations.registered) };

export function NewPlayer() {
  const account = useLoaderData<MySignUp | null>();
  return <PlayerForm birth={account?.birth_date} />;
}
export function EditPlayer() {
  const player = useLoaderData<Player>();
  return <PlayerForm key={player.id} old={player} />;
}

/** `birth` is the date the guardian agreed to, which a player can't change. */
function PlayerForm({ old, birth }: { old?: Player; birth?: string }) {
  const navigate = useNavigate(),
    { revalidate } = useRevalidator(),
    today = new Date(),
    { me: session, meta } = useSession(),
    me = session!,
    adultAge = meta.adult_age,
    /** Under 18: the guardian decides. */
    mine = !!me.player_account,
    adult = old ? old.adult : me.adult_player,
    /** Their own card. The date of birth came with the account. */
    own = mine || adult;
  const draft = useDraft(old ? `card:${old.id}` : 'card', {
    first_name: old?.first_name ?? (own ? me.name : ''),
    birth_date: own ? '' : (old?.birth_date ?? ''), // A player's is never part of what they write.
    category: old?.category,
    position: old?.position,
    other_positions: old?.other_positions ?? [],
    social: socialDraft(old?.social),
    height: old?.height_cm ? String(old.height_cm) : '',
    weight: old?.weight_kg ? String(old.weight_kg) : '',
    heightUnknown: !!old && old.height_cm === null,
    dominant_hand: old?.dominant_hand,
    experience: old?.experience ?? '',
    clubs: clubDrafts(old?.clubs),
    registration: old?.registration,
    strength1: old?.strengths?.[0] ?? '',
    strength2: old?.strengths?.[1] ?? '',
    improving: old?.improving ?? '',
    stats: old?.stats ?? '',
    information_source: old?.information_source ?? 'player',
    governorate: old?.governorate ?? '',
    travel: old?.travel ?? '',
    training_days: old?.training_days ?? [],
  });
  const { setValue: setF } = draft,
    f = own ? { ...draft.value, birth_date: old?.birth_date ?? birth ?? '' } : draft.value;
  // Somebody may have changed the same card on another device since this form opened.
  const [base, setBase] = useState(old?.revision),
    [changed, setChanged] = useState(false);
  const g = (boy: string, girl: string) => by(f.category ?? 'boys', boy, girl);
  const [tried, setTried] = useState(false);
  /** Follows one answer: `{...at('stats')}` gives a field its value and its onChange. */
  const at = <K extends keyof typeof f>(key: K) => ({
    value: f[key],
    onChange: (value: (typeof f)[K]) => setF((now) => ({ ...now, [key]: value })),
  });

  const age = f.birth_date ? ageOn(f.birth_date) : -1,
    tall = Number(f.height),
    heavy = Number(f.weight);
  const wrong = {
    first_name: !f.first_name.trim() && t('اكتب الاسم الأول', 'Write the first name'),
    birth_date: !f.birth_date
      ? t('اختار تاريخ الميلاد', 'Choose the date of birth')
      : !own &&
        (notABirthday(f.birth_date)
          ? t('راجع تاريخ الميلاد', 'Check the date of birth')
          : age >= adultAge &&
            t(
              'اللي عنده ١٨ سنة أو أكتر بيعمل حسابه وكارته بنفسه. لو أصغر، راجع تاريخ الميلاد.',
              'A player of 18 or older makes their own account and card. If they are younger, check the date of birth.',
            )),
    category: !f.category && t('اختار بنين ولا بنات', 'Choose boys or girls'),
    position: !f.position && t('اختار المركز', 'Choose the position'),
    height: !f.heightUnknown && !(Number.isInteger(tall) && tall >= 50 && tall <= 240) && t('اكتب الطول بالسنتي، من ٥٠ لـ ٢٤٠', 'Write the height in cm, from 50 to 240'),
    weight: !!f.weight && !(Number.isInteger(heavy) && heavy >= 2 && heavy <= 250) && t('اكتب الوزن بالكيلو، من ٢ لـ ٢٥٠', 'Write the weight in kg, from 2 to 250'),
    experience: !f.experience.trim() && t('اكتب لعب فين، ولو أول مرة اكتب كده', "Write where they played, or that it's their first time"),
    clubs: clubsWrong(f.clubs),
    social: socialWrong(f.social),
    registration: !f.registration && t('اختار حالة القيد', 'Choose the registration'),
    governorate: !f.governorate && t('اختار المحافظة', 'Choose the governorate'),
  };
  const shown: Partial<typeof wrong> = tried ? wrong : {};

  async function save() {
    setTried(true);
    if (Object.values(wrong).some(Boolean)) return showFirstProblem();
    const height_cm = f.heightUnknown ? null : tall;
    const card: PlayerInput = {
      first_name: f.first_name.trim(),
      birth_date: f.birth_date,
      category: f.category!,
      position: f.position!,
      other_positions: f.other_positions.filter((p) => p !== f.position),
      social: socialToSend(f.social),
      height_cm,
      // Measuring again starts today; an unchanged height keeps its old date.
      height_measured_on: height_cm === null ? undefined : (height_cm === old?.height_cm && old.height_measured_on) || wireDate(new Date()),
      weight_kg: heavy || null,
      dominant_hand: f.dominant_hand,
      experience: f.experience.trim(),
      clubs: clubsToSend(f.clubs),
      registration: f.registration!,
      governorate: f.governorate,
      travel: f.travel.trim(),
      training_days: f.training_days,
      strengths: [f.strength1, f.strength2].map((s) => s.trim()).filter(Boolean),
      improving: f.improving.trim(),
      stats: f.stats.trim(),
      information_source: f.information_source,
    };
    if (old) {
      const { revision } = await api.player(old.id);
      if (revision !== base) {
        setBase(revision);
        setChanged(true);
        scrollTo(0, 0);
        return;
      }
    }
    // The call to the guardian was about the child on the card. A player can't change the birth date here.
    const other = old && (card.first_name !== old.first_name || card.category !== old.category || (!own && card.birth_date !== old.birth_date));
    if (other && old.status !== 'draft') {
      const yes = await sure(
        t('تحفظ التغيير ده؟', 'Save this change?'),
        t(
          'دي حاجة أساسية في الكارت، فمحدش هيشوفه لحد ما المراجع يقراه تاني. الدعوات اللي اتوافق عليها بتفضل زي ما هي.',
          'This is a main part of the card, so it is hidden until the reviewer has read it again. Invitations already accepted stay as they are.',
        ),
        t('احفظ', 'Save'),
      );
      if (!yes) return;
    }
    let saved: Player;
    try {
      saved = await (old ? api.changePlayer(old.id, card) : api.createPlayer(card));
    } catch (error) {
      if (!(own && error instanceof ApiError && ['guardian_only', 'reviewer_only'].includes(error.code))) throw error;
      // The guardian or a reviewer corrected the date of birth meanwhile.
      await revalidate();
      return say(t('تاريخ ميلادك اتصلّح عندنا، وجبناه هنا. راجع واحفظ تاني.', 'Your date of birth was corrected, and it is here now. Check, and save again.'));
    }
    draft.forget();
    await navigate(`/players/${saved.id}`, { replace: true });
  }

  const { [f.position ?? 'none']: _, ...others } = positions as Record<string, string>;
  return (
    <Page
      title={old ? t('تعديل الكارت', 'Edit the card') : own ? t('اعمل كارتك', 'Make your card') : t('كارت لاعب جديد', 'New player card')}
      back={old ? `/players/${old.id}` : '/players'}
      full
      docked
    >
      {draft.note}
      {changed && (
        <Note tone="bad" title={t('الكارت اتعدّل من مكان تاني وإنت بتكتب.', 'The card was changed somewhere else while you were writing.')}>
          <p>{t('لو حفظت دلوقتي، اللي هنا هيتكتب مكان التعديل ده.', 'If you save now, what is here replaces that change.')}</p>
          <button
            type="button"
            className="btn text"
            onClick={() => {
              draft.forget();
              location.reload();
            }}
          >
            {t('سيب اللي كتبته، وهات الكارت الجديد', 'Drop what I wrote and show the new card')}
          </button>
        </Note>
      )}
      {old?.status === 'published' && (
        <Note>
          <p>{t('أي تعديل بيرجّع الكارت للمراجع قبل ما يظهر تاني.', 'After any change, the card goes back to the reviewer before it shows again.')}</p>
        </Note>
      )}
      <Form does={save} className="cols two">
        {(busy) => (
          <>
            <div className="stack">
              <Box title={t('اللاعب', 'Player')}>
                <div className="stack fields">
                  <Field
                    label={t('الاسم الأول', 'First name')}
                    maxLength={40}
                    hint={t('من غير اسم العيلة', 'No family name')}
                    error={shown.first_name}
                    {...at('first_name')}
                  />
                  <Field
                    label={t('تاريخ الميلاد', 'Date of birth')}
                    type="date"
                    min={own ? undefined : `${today.getFullYear() - adultAge}-01-01`}
                    max={wireDate(today)}
                    hint={
                      adult
                        ? t(
                            'اللي بيشوف الكارت بيشوف السن بس. لو التاريخ غلط، ابعت لنا بلاغ من حسابك',
                            'Others see only the age. If the date is wrong, send us a report from your account',
                          )
                        : mine
                          ? t('ولي أمرك وافق عليه، وهو بس اللي يقدر يغيّره', 'Your guardian agreed to it, and only they can change it')
                          : t('اللي بيشوف الكارت بيشوف السن بس', 'Others see only the age')
                    }
                    readOnly={own}
                    error={shown.birth_date}
                    {...at('birth_date')}
                  />
                </div>
                <Pick label={t('الفئة', 'Category')} options={categories} error={shown.category} {...at('category')} />
              </Box>
              <Box title={t('المركز', 'Position')}>
                <CourtPick label={t('المركز الأساسي', 'Main position')} error={shown.position} {...at('position')} />
                {f.position && (
                  <Many
                    label={t('بيلعب كمان في (اختياري)', 'Also plays (optional)')}
                    options={others as typeof positions}
                    value={f.other_positions.filter((p) => p !== f.position)}
                    onChange={at('other_positions').onChange}
                  />
                )}
              </Box>
              <Box title={t('الجسم', 'Body')}>
                {!f.heightUnknown && (
                  <Field
                    label={t('الطول بالسنتي', 'Height in cm')}
                    inputMode="numeric"
                    maxLength={3}
                    hint={t('قيسه النهارده من غير جزمة', 'Measure it today, without shoes')}
                    error={shown.height}
                    {...at('height')}
                  />
                )}
                <Check checked={f.heightUnknown} onChange={at('heightUnknown').onChange}>
                  {t('مش عارف الطول', "I don't know the height")}
                </Check>
                <Field label={t('الوزن بالكيلو (اختياري)', 'Weight in kg (optional)')} inputMode="numeric" maxLength={3} error={shown.weight} {...at('weight')} />
                <Pick label={t('الإيد الأساسية', 'Main hand')} optional options={hands} {...at('dominant_hand')} />
              </Box>
              <Box title={t('اللعب', 'Playing')}>
                <p className="quiet">
                  {t(
                    'ما تكتبش رقم تليفون أو عنوان أو اسم مدرسة. ناس كتير هتقرا الكلام ده.',
                    "Don't write a phone number, an address or a school. Many people will read this.",
                  )}
                </p>
                <Field
                  label={t(g('لعب فين وفي أنهي مواسم', 'لعبت فين وفي أنهي مواسم'), 'Where they played, and which seasons')}
                  lines={2}
                  maxLength={500}
                  placeholder={t('مثال: أكاديمية موسمين', 'Example: an academy, two seasons')}
                  error={shown.experience}
                  {...at('experience')}
                />
                <Pick
                  label={t('القيد في الاتحاد', 'Federation registration')}
                  options={f.category === 'girls' ? girlRegistrations : registrations}
                  error={shown.registration}
                  {...at('registration')}
                />
                <div className="stack fields">
                  <Field label={t('أقوى حاجة', 'Main strength')} maxLength={100} {...at('strength1')} />
                  <Field label={t('تاني أقوى حاجة', 'Second strength')} maxLength={100} {...at('strength2')} />
                </div>
                <Field label={t(g('بيشتغل على تحسين إيه', 'بتشتغل على تحسين إيه'), 'What they are working on')} maxLength={200} {...at('improving')} />
                <Field
                  label={t('إحصائيات (اختياري)', 'Statistics (optional)')}
                  maxLength={500}
                  placeholder={t('الرقم والموسم ومين حسبه', 'The number, the season and who counted it')}
                  {...at('stats')}
                />
                <Pick
                  label={t('المعلومات دي من', 'This information is from')}
                  options={sources}
                  value={f.information_source}
                  onChange={(v) => v && at('information_source').onChange(v)}
                />
              </Box>
              <Clubs {...at('clubs')} tried={tried} child={!adult} />
              <SocialFields {...at('social')} tried={tried} />
            </div>
            <div className="side">
              <Box title={t('المكان والمواعيد', 'Place and days')}>
                <Select label={t('المحافظة', 'Governorate')} options={governorates} error={shown.governorate} {...at('governorate')} />
                <Field label={t(g('يقدر يسافر لحد فين', 'تقدر تسافر لحد فين'), 'How far they can travel')} maxLength={200} {...at('travel')} />
                <Many label={t('الأيام المناسبة للتمرينة', 'Days that suit a tryout')} options={days} {...at('training_days')} />
              </Box>
              <div className="dock">
                <Submit busy={busy}>{t('احفظ الكارت', 'Save card')}</Submit>
              </div>
            </div>
          </>
        )}
      </Form>
    </Page>
  );
}
