import { useState } from 'react';
import { Link, useLoaderData, useNavigate, useRevalidator } from 'react-router';
import {
  api,
  ApiError,
  consentOf,
  kindsOf,
  type AuditEntry,
  type Club,
  type HeldApproval,
  type InvitationToFollow,
  type MandateInput,
  type NeedNumbers,
  type Person,
  type PersonDetails,
  type PhotoToReview,
  type PlayerToReview,
  type Report,
  type VideoToReview,
} from '../api';
import { addMonths, ageOn, notABirthday, comma, digits, dayAndTime, height, latinDigits, phoneToWire, remaining, shortDate, wireDate, wireDay, years } from '../format';
import { t } from '../lang';
import { askText, say, sure } from '../ui/ask';
import { Icon } from '../ui/icon';
import { Page, useSession } from '../ui/page';
import { SocialLinks } from '../ui/social';
import { Act, Box, CardFacts, Empty, Facts, Field, Form, Go, Line, Note, Phone, Pick, PlayerLine, Select, showFirstProblem, Submit, Tag } from '../ui/parts';
import { Watch } from '../ui/watch';
import {
  auditWords,
  categories,
  consentTitles,
  decisions,
  governorateName,
  governorates,
  invitationState,
  invitationStates,
  whoEnded,
  endReasonText,
  mandateKinds,
  positions,
  reportAbout,
  reportOutcomes,
  reportReasons,
  heldReasons,
  playerStatuses,
  playerTones,
  accountStates,
  accountTones,
  relations,
  invitationTones,
  type Words,
} from '../words';

/** Yes and no under one card or clip. A no always says why, because the guardian has to fix it. */
function Decide({ what, yes, no, send }: { what: string; yes: string; no: string; send: (approve: boolean, reason?: string) => Promise<unknown> }) {
  const { revalidate } = useRevalidator();
  async function step(approve: boolean, reason?: string) {
    try {
      await send(approve, reason);
    } finally {
      await revalidate();
    }
  }
  return (
    <div className="pair">
      <Act look="main" aria-label={`${yes}: ${what}`} does={() => step(true)}>
        {yes}
      </Act>
      <Act
        look="bad"
        aria-label={`${no}: ${what}`}
        does={async () => {
          const reason = await askText({
            title: t(`${no}: ليه؟`, `${no}: why?`),
            yes: no,
            bad: true,
            text: { hint: t('صاحب الكارت هيقرا ده، فاكتب يصلّح إيه', 'The owner of the card will read this, so write what to fix'), needed: true },
          });
          if (reason) await step(false, reason);
        }}
      >
        {no}
      </Act>
    </div>
  );
}

const Clip = ({ v, of }: { v: VideoToReview; of: string }) => (
  <>
    <Watch video={v} />
    <Decide
      what={t(`فيديو ${of}`, `${of}'s video`)}
      yes={t('اقبل الفيديو', 'Accept the video')}
      no={t('ارفض الفيديو', 'Reject the video')}
      send={(ok, why) => api.reviewVideo(v.id, ok, why)}
    />
  </>
);

const Picture = ({ p }: { p: PhotoToReview }) => (
  <>
    <h3>{t('الصورة', 'Photo')}</h3>
    {p.photo && <img className="photo" src={p.photo.large} alt={t(`صورة ${p.first_name}`, `Photo of ${p.first_name}`)} />}
    <p className="quiet">
      {t(
        'ارفضها لو فيها حد تاني، أو اسم مدرسة، أو عنوان، أو رقم تليفون، أو لبس مش مناسب.',
        'Refuse it if it shows another person, a school name, an address, a phone number or unsuitable clothing.',
      )}
    </p>
    <Decide
      what={t(`صورة ${p.first_name}`, `${p.first_name}'s photo`)}
      yes={t('اقبل الصورة', 'Accept the photo')}
      no={t('ارفض الصورة', 'Reject the photo')}
      send={(ok, why) => api.reviewPhoto(p.id, ok, why)}
    />
  </>
);

/** Said by the player, and checked by nobody yet. */
const SaysAdult = ({ id }: { id?: string }) => (
  <p className="wrap">
    <Tag tone="wait">{t('سجّل إنه ١٨ سنة أو أكتر', 'Signed up as 18 or older')}</Tag>
    {id && (
      <Link to={`/people/${id}`}>
        {t('شكله أصغر؟ افتح صفحته ورجّعه يستنى ولي أمر', 'Looks younger? Open their page and send the account back to wait for a guardian')}
      </Link>
    )}
  </p>
);
const sameDevice = t(
  'الموافقة جت من جهاز لاعب دخل منه. ده عادي لو العيلة على موبايل واحد.',
  'The approval came from a device that a player used. That is normal for a family that shares a phone.',
);

/** The guardian, and the call if there was one. */
const Guardian = ({ name, phone, relation, called }: { name: string; phone: string; relation?: keyof typeof relations; called?: string | null }) => (
  <>
    <Facts
      of={[
        [t('الاسم', 'Name'), name],
        [t('الصلة', 'Relation'), relation && relations[relation]],
        [t('المكالمة', 'The call'), called && shortDate(called)],
      ]}
    />
    <a className="btn" href={`tel:${phone}`}>
      <Icon name="tel" />
      {t('كلّم', 'Call')} <Phone>{digits(phone)}</Phone>
    </a>
  </>
);

/** Recorded under the reviewer's name, so it says what the yes means. */
const called = async (guardian: string, player: string, yes: string) =>
  (await askText({
    title: t(`كلّمت ${guardian} بنفسك؟`, `Did you call ${guardian} yourself?`),
    body: t(
      `أكّد بس لو كلّمت الرقم ده، واللي رد قال إنه ولي أمر ${player} وإنه هو اللي وافق. ده بيتسجل باسمك.`,
      `Confirm only if you called this number, and whoever answered said they are ${player}'s guardian and that they agreed themselves. This is recorded under your name.`,
    ),
    yes,
  })) !== null;

/** Accounts that a reviewer decides on before they open. */
export function Approvals() {
  const list = useLoaderData<HeldApproval[]>(),
    { revalidate } = useRevalidator();
  const then = async (work: () => Promise<unknown>) => {
    try {
      await work();
    } finally {
      await revalidate();
    }
  };
  return (
    <Page title={t('حسابات مستنية قرارك', 'Accounts waiting for your decision')} short={t('مستنيين قرارك', 'Waiting for you')} back="/review">
      <p className="quiet">
        {t(
          'فيه سبب نتأكد منه قبل ما الحسابات دي تفتح. المكالمة مش لازمة، بس ممكن تساعدك تقرر.',
          'There is a reason to check before these accounts open. A call is not needed, but it may help you decide.',
        )}
      </p>
      {!list.length && <Empty title={t('مفيش حاجة مستنية', 'Nothing is waiting')} />}
      {list.map((a) => (
        <Box key={a.id} title={t(`${a.first_name}، ${years(a.age)}`, `${a.first_name}, ${years(a.age)}`)}>
          <ul className="sure tips">
            {a.reasons?.map((why) => (
              <li key={why}>
                <Icon name="warn" />
                {heldReasons[why] ?? why}
              </li>
            ))}
          </ul>
          <Facts
            of={[
              [t('رقم اللاعب', "Player's number"), <Phone>{digits(a.player_phone)}</Phone>],
              [t('الموافقة', 'Approved'), dayAndTime(a.approved_at)],
            ]}
          />
          {a.adult ? (
            <SaysAdult id={a.id} />
          ) : (
            <>
              <h3>{t('ولي الأمر', 'Guardian')}</h3>
              {a.same_device && <p className="quiet">{sameDevice}</p>}
              <Guardian name={a.guardian_name} phone={a.guardian_phone} relation={a.relation} />
            </>
          )}
          <div className="pair">
            <Act
              look="main"
              aria-label={t(`افتح حساب ${a.first_name}`, `Open ${a.first_name}'s account`)}
              does={async () => {
                const yes = await askText({
                  title: t(`تفتح حساب ${a.first_name}؟`, `Open ${a.first_name}'s account?`),
                  body: t('راجع السبب اللي فوق الأول. القرار ده بيتسجل باسمك.', 'Check the reason above first. This decision is recorded under your name.'),
                  yes: t('أيوه، افتح الحساب', 'Yes, open the account'),
                });
                if (yes !== null) await then(() => api.decideHeld(a.id, true));
              }}
            >
              {t('افتح الحساب', 'Open the account')}
            </Act>
            <Act
              look="bad"
              aria-label={t(`ما تفتحش حساب ${a.first_name}`, `Don't open ${a.first_name}'s account`)}
              does={async () => {
                const yes = await sure(
                  t(`ما نفتحش حساب ${a.first_name}؟`, `Don't open ${a.first_name}'s account?`),
                  a.adult
                    ? t('حساب اللاعب وبياناته هيتمسحوا على طول. مفيش رجوع بعد كده.', "The player's account and details are erased at once. This can't be undone.")
                    : t(
                        'حساب اللاعب وبياناته هيتمسحوا على طول، وولي الأمر هيوصله إشعار. مفيش رجوع بعد كده.',
                        "The player's account and details are erased at once, and the guardian is told. This can't be undone.",
                      ),
                  t('امسح الحساب', 'Erase the account'),
                );
                if (yes) await then(() => api.decideHeld(a.id, false));
              }}
            >
              {t('ما تفتحوش', "Don't open it")}
            </Act>
          </div>
          {!a.adult && (
            <Act
              look="text"
              aria-label={t(`كلّمت ولي أمر ${a.first_name}، افتح الحساب`, `I called ${a.first_name}'s guardian, open the account`)}
              does={async () => {
                if (await called(a.guardian_name, a.first_name, t('أيوه، افتح الحساب', 'Yes, open the account'))) await then(() => api.decideHeld(a.id, true, true));
              }}
            >
              {t('كلّمته، سجّل المكالمة وافتح الحساب', 'I called them: record it and open the account')}
            </Act>
          )}
        </Box>
      ))}
    </Page>
  );
}

/** Cards and clips waiting for a decision. A card's own clips are inside it. */
export function Queue() {
  const { players, videos, photos, adults_to_check, open_reports, held_approvals } = useLoaderData<{
      adults_to_check: Person[];
      players: PlayerToReview[];
      videos: VideoToReview[];
      photos: PhotoToReview[];
      open_reports: number;
      held_approvals: number;
    }>(),
    { revalidate } = useRevalidator();
  const apart = (x: { player_id: string }) => !players.some((p) => p.id === x.player_id),
    alone = videos.filter(apart),
    pictures = photos.filter(apart);
  return (
    <Page title={t('المراجعة', 'Review')}>
      <div className="pair fit">
        <Go to="/review/reports" look={open_reports ? 'bad' : ''}>
          <Icon name="flag" />
          {open_reports ? t(`بلاغات مفتوحة: ${digits(open_reports)}`, `Open reports: ${digits(open_reports)}`) : t('البلاغات', 'Reports')}
        </Go>
        <Go to="/review/invitations">
          <Icon name="cal" />
          {t('دعوات التمارين', 'Tryout invitations')}
        </Go>
        <Go to="/review/trial">
          <Icon name="list" />
          {t('ردود المدربين', "Coaches' answers")}
        </Go>
      </div>
      {!!held_approvals && (
        <Go to="/review/approvals" look="main">
          <Icon name="id" />
          {t(`حسابات مستنية قرارك: ${digits(held_approvals)}`, `Accounts waiting for your decision: ${digits(held_approvals)}`)}
        </Go>
      )}
      {!players.length && !videos.length && !photos.length && !held_approvals && !adults_to_check.length && (
        <Empty title={t('مفيش حاجة مستنية', 'Nothing is waiting')}>
          <p>{t('أي كارت أو فيديو جديد هيظهر هنا.', 'Any new card or video shows here.')}</p>
        </Empty>
      )}
      {!!players.length && (
        <h2>
          {t('كروت:', 'Cards:')} {digits(players.length)}
        </h2>
      )}
      {players.map((p) => (
        <Box key={p.id}>
          <PlayerLine of={p} facts={[years(ageOn(p.birth_date)), height(p.height_cm), categories[p.category]]} />
          <CardFacts
            of={p}
            more={[
              [t('سوشيال ميديا', 'Social media'), !!p.social?.length && <SocialLinks of={p.social} />],
              [t('تاريخ الميلاد', 'Date of birth'), wireDay(p.birth_date)],
              [
                t('موافق على', 'Agreed to'),
                kindsOf(p)
                  .filter((kind) => consentOf(p, kind))
                  .map((kind) => consentTitles[kind])
                  .join(t('، ', ', ')),
              ],
            ]}
          />
          <Link to={`/history/${p.id}`}>{t('سجل الكارت', 'Card history')}</Link>
          {p.adult && <SaysAdult id={p.guardian.id} />}
          {p.own_account && !p.adult && (
            <>
              <h3>{t('ولي الأمر', 'Guardian')}</h3>
              <p className="quiet">
                {t(
                  'اللاعب سجّل بنفسه وولي أمره وافق من اللينك. المكالمة مش لازمة، ولو كلّمته سجّلها.',
                  'The player signed up themselves and their guardian approved from the link. A call is not needed. If you make one, record it.',
                )}
              </p>
              <Guardian name={p.guardian.name} phone={p.guardian.phone} relation={p.guardian.relation} called={p.guardian.called_at} />
              {p.guardian.same_device && <p className="quiet">{sameDevice}</p>}
              {!p.guardian.called_at && (
                <Act
                  does={async () => {
                    if (!(await called(p.guardian.name, p.first_name, t('أيوه، سجّل المكالمة', 'Yes, record the call')))) return;
                    await api.guardianCalled(p.id, p.revision);
                    await revalidate();
                  }}
                >
                  {t('كلّمته، سجّل المكالمة', 'I called them, record it')}
                </Act>
              )}
            </>
          )}
          <Decide
            what={t(`كارت ${p.first_name}`, `${p.first_name}'s card`)}
            yes={t('انشر الكارت', 'Publish the card')}
            no={t('رجّعه للتعديل', 'Send back for changes')}
            send={(ok, why) => api.reviewPlayer(p, ok, why)}
          />
          {photos
            .filter((x) => x.player_id === p.id)
            .map((x) => (
              <Picture key={x.id} p={x} />
            ))}
          {videos
            .filter((v) => v.player_id === p.id)
            .map((v) => (
              <Clip key={v.id} v={v} of={p.first_name} />
            ))}
        </Box>
      ))}
      {!!pictures.length && (
        <h2>
          {t('صور لكروت اتراجعت قبل كده:', 'Photos for cards already reviewed:')} {digits(pictures.length)}
        </h2>
      )}
      {pictures.map((x) => (
        <Box key={x.id} title={t(`${x.first_name}، ${years(x.age)}`, `${x.first_name}, ${years(x.age)}`)}>
          {x.adult && <SaysAdult id={x.account_id} />}
          <Picture p={x} />
        </Box>
      ))}
      {!!adults_to_check.length && (
        <Box title={t(`ناس مستنية تشوف الكروت: ${digits(adults_to_check.length)}`, `Waiting to see the cards: ${digits(adults_to_check.length)}`)}>
          <p className="quiet">
            {t(
              'دول كبار، مش مدربين راجعناهم، فما بيشوفوش كروت اللاعيبة لحد ما توافق. افتح صفحة كل واحد وقرر.',
              "These are adults who aren't checked coaches, so they see no players' cards until you agree. Open each page and decide.",
            )}
          </p>
          <div>
            {adults_to_check.map((a) => (
              <Line key={a.id} to={`/people/${a.id}`} icon="user" title={a.name} />
            ))}
          </div>
        </Box>
      )}
      {!!alone.length && (
        <h2>
          {t('فيديوهات لكروت اتراجعت قبل كده:', 'Videos for cards already reviewed:')} {digits(alone.length)}
        </h2>
      )}
      {alone.map((v) => (
        <Box key={v.id} title={t(`${v.first_name}، ${years(v.age)}`, `${v.first_name}, ${years(v.age)}`)}>
          {v.adult && <SaysAdult id={v.account_id} />}
          <Clip v={v} of={v.first_name} />
        </Box>
      ))}
    </Page>
  );
}

/** The person who is reported must not learn of it. */
const times = (n: number) => n > 0 && t(n === 1 ? 'مرة' : n === 2 ? 'مرتين' : `${digits(n)} ${n <= 10 ? 'مرات' : 'مرة'}`, n === 1 ? 'once' : `${n} times`);

const readByAll = t(
  'السبب هيظهر لأصحاب الشأن، ومنهم المدرب، فما تكتبش إن فيه بلاغ ولا مين بلّغ.',
  "The people concerned, the coach among them, will see the reason. Don't write that there is a report or who sent it.",
);

const coming = (i: InvitationToFollow) => !i.over && ['awaiting_club', 'awaiting_guardian', 'accepted'].includes(i.state);

/** Every tryout a coach asks for, so that the site's owner knows who meets whom, where and when. */
export function FollowInvitations() {
  const all = useLoaderData<InvitationToFollow[]>();
  const groups: [string, InvitationToFollow[]][] = [
    [t('جاية', 'Coming'), all.filter(coming).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))],
    [t('خلصت أو اتلغت', 'Over or cancelled'), all.filter((i) => !coming(i))],
  ];
  return (
    <Page title={t('دعوات التمارين', 'Tryout invitations')} short={t('الدعوات', 'Invitations')} back="/review" full>
      {!all.length && <Empty title={t('مفيش دعوات لسه', 'No invitations yet')} />}
      {all.length >= 200 && (
        <Note title={t('دي آخر ٢٠٠ دعوة حصل فيها جديد بس.', 'These are only the 200 invitations with the latest news.')}>
          <p>{t('الأقدم تلاقيها في صفحة المدرب أو اللاعب.', "Older ones are on the coach's or the player's page.")}</p>
        </Note>
      )}
      {groups.map(
        ([title, list]) =>
          !!list.length && (
            <section key={title} className="stack">
              <h2>{title}</h2>
              <div className="g2">
                {list.map((i) => (
                  <Link key={i.id} to={`/review/invitations/${i.id}`} className="box">
                    <div className="stack tight">
                      <div className="wrap spread">
                        <h3>{t(`${i.player_name}، ${years(i.player_age)}`, `${i.player_name}, ${years(i.player_age)}`)}</h3>
                        <Tag tone={invitationTones[i.state]}>{invitationState(i)}</Tag>
                      </div>
                      <p>
                        <b>{dayAndTime(i.starts_at)}</b>
                      </p>
                      <p>{i.venue}</p>
                      <p className="quiet">{[t(`المدرب ${i.coach_name}`, `Coach ${i.coach_name}`), i.club_name].join(comma)}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ),
      )}
    </Page>
  );
}

export function FollowInvitation() {
  const { i, mine } = useLoaderData<{ i: InvitationToFollow; mine: boolean }>(),
    { revalidate } = useRevalidator();
  return (
    <Page
      title={t('دعوة لتمرينة', 'Invitation to a tryout')}
      short={t('دعوة لتمرينة', 'Invitation')}
      back="/review/invitations"
      end={<Tag tone={invitationTones[i.state]}>{invitationState(i)}</Tag>}
    >
      {mine && (
        <Note title={t('إنت طرف في الدعوة دي.', 'You are a side of this invitation.')}>
          <Go to={`/invitations/${i.id}`} look="small">
            {t('افتحها من مكانك ورد عليها', 'Open it as yours to answer')}
          </Go>
        </Note>
      )}
      <Box>
        <p className="when">{dayAndTime(i.starts_at)}</p>
        {i.over && <p className="quiet">{t('الميعاد ده عدّى.', 'This time has passed.')}</p>}
        <Facts
          of={[
            [t('اللاعب', 'Player'), t(`${i.player_name}، ${years(i.player_age)}`, `${i.player_name}, ${years(i.player_age)}`)],
            [t('المدرب', 'Coach'), <Link to={`/people/${i.coach_id}`}>{i.coach_name}</Link>],
            [t('النادي', 'Club'), i.club_name],
            [t('المكان', 'Place'), i.venue],
            [t('مين يستلم ويسلّم', 'Who meets them and hands them back'), i.handover],
            [t('تكلفة التمرينة', 'Cost'), i.cost_note],
            [t('اتبعتت', 'Sent'), dayAndTime(i.created_at)],
            [t('التفاصيل اتغيّرت', 'Details changed'), i.revision > 1 && times(i.revision - 1)],
            [i.adult ? t('اللاعب رد', 'The player answered') : t('ولي الأمر رد', 'The guardian answered'), i.answered_at && dayAndTime(i.answered_at)],
            [t('مين لغاها', 'Cancelled by'), i.state === 'cancelled' && i.ended_by && whoEnded[i.ended_by]],
            [t('السبب', 'Reason'), i.end_reason && endReasonText(i.end_reason)],
          ]}
        />
        {!i.adult && coming(i) && !i.answered_at && (
          <p className="quiet">{t('مفيش تمرينة غير لما ولي الأمر يوافق على الميعاد والمكان.', 'There is no tryout until the guardian agrees to the time and place.')}</p>
        )}
        <Go to={`/history/${i.id}`}>{t('سجل الدعوة', 'Invitation history')}</Go>
      </Box>
      {coming(i) && (
        <Act
          look="bad"
          does={async () => {
            const reason = await askText({
              title: t('تلغي الدعوة دي؟', 'Cancel this invitation?'),
              yes: t('الغي الدعوة', 'Cancel the invitation'),
              bad: true,
              body: readByAll,
              text: { hint: t('السبب', 'Reason'), needed: true },
            });
            if (!reason) return;
            try {
              await api.callOff(i.id, reason);
            } finally {
              await revalidate();
            }
          }}
        >
          {t('الغي الدعوة', 'Cancel the invitation')}
        </Act>
      )}
    </Page>
  );
}

const Who = ({ of: p, name }: { of: Person | null; name?: string }) =>
  // An erased account has no page any more.
  p?.id && p.name ? (
    <>
      <Link to={`/people/${p.id}`}>{p.name}</Link> <Phone>{digits(p.phone)}</Phone>
      {p.suspended && (
        <>
          {' '}
          <Tag tone="bad">{t('موقوف', 'Suspended')}</Tag>
        </>
      )}
    </>
  ) : (
    name
  );

/** Reports, open ones first. The reviewer acts on the account, the card or the invitation, then closes the report. */
export function Reports() {
  const list = useLoaderData<Report[]>(),
    { revalidate } = useRevalidator();
  /** What the reviewer writes here is read by the people concerned, who must not learn of the report. */
  async function act(title: string, yes: string, done: string, work: (reason: string) => Promise<unknown>, already: Words = {}) {
    const reason = await askText({
      title,
      yes,
      bad: true,
      body: readByAll,
      text: { hint: t('السبب', 'Reason'), needed: true },
    });
    if (!reason) return;
    try {
      await work(reason);
      say(done);
    } catch (error) {
      if (!(error instanceof ApiError && already[error.code])) throw error;
      say(already[error.code]!);
    }
    await revalidate();
  }
  async function close(r: Report, outcome: 'acted' | 'no_action') {
    const note = await askText({
      title: t(`تقفل البلاغ ${reportOutcomes[outcome]}؟`, `Close the report: ${reportOutcomes[outcome].toLowerCase()}?`),
      yes: t('اقفل البلاغ', 'Close the report'),
      text: { hint: t('عملت إيه وليه. المراجعين بس اللي بيقروه', 'What you did and why. Only reviewers read it'), needed: true, max: 1000 },
    });
    if (!note) return;
    try {
      await api.closeReport(r.id, outcome, note);
    } finally {
      await revalidate();
    }
  }
  return (
    <Page title={t('البلاغات', 'Reports')} back="/review">
      {!list.length && <Empty title={t('مفيش بلاغات', 'No reports')} />}
      {list.map((r) => {
        const i = r.invitation,
          open = r.status === 'open',
          { invitation_id, player_id } = r;
        return (
          <Box key={r.id} title={reportReasons[r.reason]} end={<Tag tone={open ? 'wait' : 'quiet'}>{open ? t('مفتوح', 'Open') : t('اتقفل', 'Closed')}</Tag>}>
            {r.note && <p>«{r.note}»</p>}
            <Facts
              of={[
                [t('عن', 'About'), reportAbout[r.about]],
                [t('مين', 'Who'), r.about !== 'invitation' && r.about !== 'general' && <Who of={r.reported} name={r.reported_name} />],
                [t('اللي بلّغ', 'Reported by'), <Who of={r.reporter} />],
                [t('وصل', 'Received'), dayAndTime(r.created_at)],
                [
                  t('اتقفل', 'Closed'),
                  r.closed_at &&
                    t(
                      `${dayAndTime(r.closed_at)}، ${r.outcome ? reportOutcomes[r.outcome] : ''}`,
                      `${dayAndTime(r.closed_at)}, ${r.outcome ? reportOutcomes[r.outcome] : ''}`,
                    ),
                ],
                [t('ملاحظة القفل', 'Closing note'), r.outcome_note],
              ]}
            />
            {i && (
              <>
                <h3>{t('الدعوة وقت البلاغ', 'The invitation when reported')}</h3>
                <Facts
                  of={[
                    [t('الحالة', 'Status'), invitationStates[i.state]],
                    [t('النادي', 'Club'), i.club_name],
                    [t('المدرب', 'Coach'), i.coach_name],
                    [t('الإداري', 'Officer'), i.officer_name],
                    [t('الميعاد', 'Time'), dayAndTime(i.starts_at)],
                    [t('المكان', 'Place'), i.venue],
                    [t('الاستلام', 'Handover'), i.handover],
                    [t('التكلفة', 'Cost'), i.cost_note],
                  ]}
                />
              </>
            )}
            {open && (
              <>
                {r.reported?.id && (
                  <p className="quiet">
                    {t('عشان توقف حساب أو تسحب تفويض، افتح صفحة الشخص.', "To suspend an account or withdraw an authorisation, open the person's page.")}
                  </p>
                )}
                {invitation_id && (
                  <Act
                    look="bad"
                    does={() =>
                      act(
                        t('تلغي الدعوة دي؟', 'Cancel this invitation?'),
                        t('الغي الدعوة', 'Cancel the invitation'),
                        t('الدعوة اتلغت.', 'The invitation is cancelled.'),
                        (reason) => api.callOff(invitation_id, reason),
                        { invitation_changed: t('الدعوة دي خلصت أو اتلغت قبل كده.', 'This invitation is already over or cancelled.') },
                      )
                    }
                  >
                    {t('الغي الدعوة', 'Cancel the invitation')}
                  </Act>
                )}
                {player_id && (
                  <Act
                    look="bad"
                    does={() =>
                      act(
                        t('تخفي كارت اللاعب؟', "Hide the player's card?"),
                        t('اخفي الكارت', 'Hide the card'),
                        t('الكارت اتخفى ومحدش شايفه.', 'The card is hidden from everyone.'),
                        (reason) => api.hidePlayer(player_id, reason),
                      )
                    }
                  >
                    {t('اخفي كارت اللاعب', "Hide the player's card")}
                  </Act>
                )}
                <div className="pair">
                  <Act look="main" does={() => close(r, 'acted')}>
                    {t('اتصرفت، اقفله', 'I acted, close it')}
                  </Act>
                  <Act does={() => close(r, 'no_action')}>{t('مش محتاج إجراء', 'No action needed')}</Act>
                </div>
              </>
            )}
          </Box>
        );
      })}
    </Page>
  );
}

function PersonTags({ of: p }: { of: Person }) {
  return (
    <div className="wrap">
      {p.suspended && <Tag tone="bad">{t('موقوف', 'Suspended')}</Tag>}
      {p.is_reviewer && <Tag>{t('مراجع', 'Reviewer')}</Tag>}
      {p.adult_player && <Tag>{t('مسجّل ١٨ سنة أو أكتر', 'Signed up as 18 or older')}</Tag>}
      {p.player_account ? (
        <Tag tone={accountTones[p.player_account]}>
          {t(`لاعب، الحساب ${accountStates[p.player_account]}`, `Player, account ${accountStates[p.player_account].toLowerCase()}`)}
        </Tag>
      ) : p.verified ? (
        <Tag tone="good">{t('هويته اتراجعت', 'Identity checked')}</Tag>
      ) : (
        <Tag tone="wait">{t('هويته لسه', 'Identity not checked')}</Tag>
      )}
      {p.mandates?.map((m) => (
        <Tag key={m.id}>
          {mandateKinds[m.kind]} {t('في', 'at')} {m.club_name}
        </Tag>
      ))}
    </div>
  );
}

export function People() {
  const people = useLoaderData<Person[]>(),
    [query, setQuery] = useState('');
  const wanted = query.trim(),
    number = wanted.replace(/^\+?2?0/, '');
  const found = people.filter((p) => !wanted || p.name.includes(wanted) || (/^\d+$/.test(number) && p.phone.includes(number)));
  return (
    <Page
      title={t('الحسابات', 'People')}
      full
      end={
        <Go to="/people/new" look="main">
          <Icon name="plus" />
          {t('حساب جديد', 'New account')}
        </Go>
      }
    >
      <Field label={t('دوّر بالاسم أو الموبايل', 'Search by name or mobile')} type="search" inputMode="search" value={query} onChange={setQuery} />
      {!found.length && <Empty title={t('مفيش حساب بالكلام ده', 'No account matches')} />}
      <div className="g2">
        {found.map((p) => (
          <Link key={p.id} to={`/people/${p.id}`} className="box">
            <h2>{p.name}</h2>
            <p>
              <Phone>{digits(p.phone)}</Phone>
            </p>
            <PersonTags of={p} />
          </Link>
        ))}
      </div>
    </Page>
  );
}

export function NewPerson() {
  const navigate = useNavigate();
  const [name, setName] = useState(''),
    [phone, setPhone] = useState(''),
    [tried, setTried] = useState(false);
  const wire = phoneToWire(phone);
  return (
    <Page title={t('حساب جديد', 'New account')} back="/people">
      <p>
        {t(
          'التجربة بالدعوة بس، فالحساب بيتعمل من هنا. ولي الأمر محتاج حساب بس. المدرب والإداري محتاجين كمان مراجعة هوية وتفويض من النادي.',
          'The trial is by invitation only, so accounts are made here. A guardian needs only an account. A coach or officer also needs an identity check and an authorisation from the club.',
        )}
      </p>
      <Form
        does={async () => {
          setTried(true);
          if (!name.trim() || !wire) return showFirstProblem();
          const person = await api.createPerson(name.trim(), wire);
          await navigate(`/people/${person.id}`, { replace: true });
        }}
      >
        {(busy) => (
          <>
            <Field label={t('الاسم', 'Name')} maxLength={80} value={name} onChange={setName} error={tried && !name.trim() && t('اكتب الاسم', 'Write the name')} />
            <Field
              label={t('رقم الموبايل', 'Mobile number')}
              type="tel"
              inputMode="tel"
              dir="ltr"
              value={phone}
              onChange={setPhone}
              error={tried && !wire && t('اكتب رقم موبايل مصري كامل، مثال ٠١٠١٢٣٤٥٦٧٨', 'Write a full Egyptian mobile number, for example 01012345678')}
            />
            <Submit busy={busy}>{t('ضيف الحساب', 'Add the account')}</Submit>
          </>
        )}
      </Form>
    </Page>
  );
}

/** A family may refuse marketing alone, and the card stays. They ask by a report. */
const marketing = {
  stop: t('سجّل إنهم مش عايزين تسويق', 'Record that they want no marketing'),
  allow: t('سجّل إنهم رجعوا وافقوا على التسويق', 'Record that they allow marketing again'),
};

export function PersonPage() {
  const { person: p, clubs } = useLoaderData<{ person: PersonDetails; clubs: Club[] }>();
  const { revalidate } = useRevalidator(),
    navigate = useNavigate(),
    me = useSession().me!;
  const then = async (work: Promise<unknown>) => {
    await work;
    await revalidate();
  };
  return (
    <Page title={p.name} back="/people">
      <Box>
        <Facts
          of={[
            [t('الموبايل', 'Mobile'), <Phone>{digits(p.phone)}</Phone>],
            [
              t('تاريخ الميلاد', 'Date of birth'),
              p.birth_date && t(`${wireDay(p.birth_date)}، ${years(ageOn(p.birth_date))}`, `${wireDay(p.birth_date)}, ${years(ageOn(p.birth_date))}`),
            ],
            [t('ملاحظة المراجع', "Reviewer's note"), p.reviewer_note],
          ]}
        />
        <PersonTags of={p} />
        {!p.verified && !p.player_account && (
          <Act
            does={async () => {
              const yes = await askText({
                title: t(`راجعت هوية ${p.name}؟`, `Did you check ${p.name}'s identity?`),
                body: t('أكّد بس لو شفت إثبات الشخصية بنفسك. ده بيتسجل باسمك.', 'Confirm only if you saw the ID yourself. This is recorded under your name.'),
                yes: t('أيوه، راجعتها', 'Yes, I checked it'),
              });
              if (yes !== null) await then(api.verifyPerson(p.id));
            }}
          >
            {t('سجّل إن هويته اتراجعت', 'Record that the identity was checked')}
          </Act>
        )}
        <Go to={`/history/${p.id}`}>{t('سجل الحساب', 'Account history')}</Go>
      </Box>
      {!p.is_reviewer && !p.suspended && (!p.player_account || p.player_account === 'open') && (
        <Box title={t('كروت اللاعيبة', "Players' cards")}>
          <p>
            {p.cards === 'open'
              ? t('بيشوف كروت اللاعيبة التانيين.', "They see other players' cards.")
              : p.cards === 'needs_check'
                ? t('كبير ومستني موافقتك عشان يشوف كروت اللاعيبة.', "An adult, waiting for your yes to see players' cards.")
                : t('ممنوع يشوف كروت اللاعيبة.', "Shut out of players' cards.")}
          </p>
          {p.shut_out_before && p.cards !== 'open' && (
            <p>
              <b>
                {t(
                  'كان فيه حساب قبل كده على نفس الرقم واتمسح، وكان ممنوع من الكروت أو أهل لاعب حظروه. عشان كده الحساب ده مقفول لحد ما مراجع يقرر.',
                  'An earlier account on this number was erased after it was shut out of the cards or blocked by a family. So this one stays closed until a reviewer decides.',
                )}
              </b>
            </p>
          )}
          {p.mandates?.some((m) => m.kind === 'coach') && (
            <p>
              <b>
                {t(
                  'بس ده مدرب: لسه بيشوف اللاعيبة المناسبين لاحتياجاته وبيقدر يدعيهم. لو فيه قلق منه، اسحب التفويض أو وقّف الحساب.',
                  'But this is a coach: they still see the players who fit their needs, and can invite them. If you are worried, withdraw the authorisation or suspend the account.',
                )}
              </b>
            </p>
          )}
          {p.cards !== 'open' && (
            <Act
              does={async () => {
                const yes = await askText({
                  title: t(`${p.name} يشوف الكروت؟`, `Let ${p.name} see the cards?`),
                  body: t(
                    'هيشوف كروت وفيديوهات لاعيبة، منهم أطفال. وافق بس لو عارف هو مين. ده بيتسجل باسمك.',
                    'They will see cards and videos of players, children among them. Agree only if you know who this is. This is recorded under your name.',
                  ),
                  yes: t('أيوه، يشوفها', 'Yes, let them'),
                });
                if (yes !== null) await then(api.allowCards(p.id, true));
              }}
            >
              {t('خليه يشوف الكروت', 'Let them see the cards')}
            </Act>
          )}
          {p.cards !== 'shut' && (
            <Act look="text bad" does={() => then(api.allowCards(p.id, false))}>
              {t('امنعه من الكروت', 'Shut them out of the cards')}
            </Act>
          )}
        </Box>
      )}
      {p.guardian && (
        <Box title={t('ولي الأمر', 'Guardian')}>
          <Facts
            of={[
              [t('الاسم', 'Name'), <Link to={`/people/${p.guardian.id}`}>{p.guardian.name}</Link>],
              [t('الصلة', 'Relation'), relations[p.guardian.relation]],
              [t('الموبايل', 'Mobile'), <Phone>{digits(p.guardian.phone)}</Phone>],
            ]}
          />
        </Box>
      )}
      {p.player_account && <AgeOf key={`${p.birth_date} ${p.player_account}`} person={p} done={revalidate} />}
      {!!p.accounts?.length && (
        <Box title={t('حسابات لاعيبة وافق عليها', 'Player accounts they approved')}>
          {p.accounts.map((a) => (
            <div key={a.id} className="wrap spread">
              <Link to={`/people/${a.id}`}>{a.first_name}</Link>
              <Tag tone={accountTones[a.state]}>{accountStates[a.state]}</Tag>
            </div>
          ))}
        </Box>
      )}
      {!!p.players?.length && (
        <Box title={t('الكروت', 'Cards')}>
          {p.players.map((c) => (
            <div key={c.id} className="wrap spread">
              <PlayerLine of={c} facts={[years(ageOn(c.birth_date))]}>
                <Tag tone={playerTones[c.status]}>{playerStatuses[c.status]}</Tag>
              </PlayerLine>
              <Go to={`/history/${c.id}`} look="small">
                {t('السجل', 'History')}
              </Go>
              <Act
                look="text"
                aria-label={`${c.first_name}: ${c.no_marketing ? marketing.allow : marketing.stop}`}
                does={async () => {
                  if (
                    c.no_marketing &&
                    !(await sure(
                      t('الأهل أو اللاعب طلبوا ده بنفسهم؟', 'Did the family or the player ask for this themselves?'),
                      t('متسجّل إنهم مش عايزين تسويق. ما ترجّعهوش غير لو هم طلبوا.', 'It is recorded that they want no marketing. Take it back only if they asked.'),
                      t('أيوه، طلبوا', 'Yes, they asked'),
                    ))
                  )
                    return;
                  await then(api.setMarketing(c.id, c.no_marketing));
                }}
              >
                {c.no_marketing ? marketing.allow : marketing.stop}
              </Act>
            </div>
          ))}
        </Box>
      )}
      {!!p.invitations?.length && (
        <Box title={t('الدعوات', 'Invitations')}>
          {p.invitations.map((i) => (
            <div key={i.id}>
              <div className="wrap spread">
                <b>{i.player_name}</b>
                <Tag tone={invitationTones[i.state]}>{invitationStates[i.state]}</Tag>
              </div>
              <p>
                {dayAndTime(i.starts_at)}
                {comma}
                {i.venue}
              </p>
              <p className="quiet">
                {i.club_name}
                {comma}
                {i.coach_name}
              </p>
            </div>
          ))}
        </Box>
      )}

      {p.mandates?.map((m) => (
        <Box
          key={m.id}
          title={m.club_name}
          end={<Tag tone={m.active ? 'good' : 'wait'}>{m.active ? t('ساري', 'Current') : t('مستني مراجعة الهوية', 'Waiting for the identity check')}</Tag>}
        >
          <Facts
            of={[
              [t('الصفة', 'Role'), t(`${mandateKinds[m.kind]}، ${m.title}`, `${mandateKinds[m.kind]}, ${m.title}`)],
              [t('لحد', 'Until'), shortDate(m.valid_until)],
            ]}
          />
          <Act
            look="bad"
            does={async () => {
              if (
                await sure(
                  t('تسحب التفويض؟', 'Withdraw the authorisation?'),
                  t(
                    `${p.name} مش هيقدر يتصرف باسم ${m.club_name} على أي جهاز، والدعوات اللي معتمدة على التفويض هتتأثر.`,
                    `${p.name} won't be able to act for ${m.club_name} on any device, and invitations that depend on it will be affected.`,
                  ),
                  t('اسحب التفويض', 'Withdraw the authorisation'),
                )
              )
                await then(api.revokeMandate(m.id));
            }}
          >
            {t('اسحب التفويض', 'Withdraw the authorisation')}
          </Act>
        </Box>
      ))}
      {!p.suspended && !p.player_account && <NewMandate key={p.mandates?.length} person={p} clubs={clubs} done={revalidate} />}

      {p.suspended ? (
        <Act does={() => then(api.unsuspendPerson(p.id))}>{t('رجّع الحساب', 'Restore the account')}</Act>
      ) : (
        p.id !== me.id && (
          <Act
            look="bad"
            does={async () => {
              if (
                await sure(
                  t(`توقف حساب ${p.name}؟`, `Suspend ${p.name}'s account?`),
                  t(
                    'هيخرج من كل أجهزته فورًا، ومش هيقدر يدخل لحد ما ترجّعه.',
                    "They'll be signed out of every device at once, and can't sign in until you restore the account.",
                  ),
                  t('وقّف الحساب', 'Suspend the account'),
                )
              )
                await then(api.suspendPerson(p.id));
            }}
          >
            {t('وقّف الحساب', 'Suspend the account')}
          </Act>
        )
      )}
      {!p.is_reviewer && (
        <Act
          look="text bad"
          does={async () => {
            const typed = await askText({
              title: t(`تمسح حساب ${p.name} نهائي؟`, `Erase ${p.name}'s account for good?`),
              body: t(
                'ده بس لو صاحب الحساب طلب ومش قادر يمسحه بنفسه. الكروت والفيديوهات وحسابات اللاعيبة اللي وافق عليها بتتمسح معاه، ومفيش رجوع.',
                "Only if the person asked and can't do it themselves. The cards, videos and player accounts they approved are erased with it. This can't be undone.",
              ),
              yes: t('امسح نهائي', 'Erase for good'),
              text: { hint: t('اكتب آخر ٤ أرقام من موبايله للتأكيد', 'Type the last 4 digits of their mobile to confirm'), needed: true, max: 4 },
              bad: true,
            });
            if (typed === null) return;
            if (latinDigits(typed) !== p.phone.slice(-4))
              return say(t('الأرقام مش زي الموبايل. ما مسحناش حاجة.', "The digits don't match the mobile. Nothing was erased."));
            await api.erasePerson(p.id);
            await navigate('/people', { replace: true });
          }}
        >
          {t('امسح الحساب نهائي', 'Erase the account for good')}
        </Act>
      )}
    </Page>
  );
}

/** A wrong date of birth, and a player who has no guardian but should. Both say why, for the other reviewers. */
function AgeOf({ person: p, done }: { person: PersonDetails; done: () => Promise<unknown> }) {
  const { adult_age } = useSession().meta;
  const [what, setWhat] = useState<'date' | 'guardian'>(),
    [birth, setBirth] = useState(p.birth_date ?? ''),
    [note, setNote] = useState(''),
    [tried, setTried] = useState(false);
  const back = what === 'guardian',
    /** The guardian's part ends with this correction. */
    grows = !back && !p.adult_player && !!birth && ageOn(birth) >= adult_age,
    age = birth ? ageOn(birth) : -1;
  const wrong = {
    birth:
      !birth || notABirthday(birth)
        ? t('راجع تاريخ الميلاد', 'Check the date of birth')
        : back
          ? age >= adult_age && t('اكتب تاريخ يبيّن إنه أصغر من ١٨ سنة', 'Write a date that makes them younger than 18')
          : p.adult_player &&
            age < adult_age &&
            t('ده أصغر من ١٨ سنة. ارجع واختار إنه يستنى ولي أمر.', 'That is younger than 18. Go back and send the account to wait for a guardian.'),
    note: !note.trim() && t('اكتب السبب', 'Write the reason'),
  };
  const shown: Partial<typeof wrong> = tried ? wrong : {};
  const choose = (next: typeof what) => {
    setWhat(next);
    setTried(false);
  };
  if (!what)
    return (
      <Box title={t('السن وولي الأمر', 'Age and guardian')}>
        <Act does={async () => choose('date')}>{t('صلّح تاريخ الميلاد', 'Correct the date of birth')}</Act>
        {p.player_account !== 'waiting' && (
          <Act look="bad" does={async () => choose('guardian')}>
            {p.adult_player
              ? t('شكله أصغر من ١٨: رجّعه يستنى ولي أمر', 'Looks under 18: send back to wait for a guardian')
              : t('ولي الأمر مش صح: رجّعه يستنى ولي أمر', 'False guardian: send back to wait for a guardian')}
          </Act>
        )}
      </Box>
    );
  return (
    <Box title={back ? t('رجّعه يستنى ولي أمر', 'Send back to wait for a guardian') : t('صلّح تاريخ الميلاد', 'Correct the date of birth')}>
      {back && (
        <p>
          {t(
            'الكارت هيختفي والدعوات هتتلغي على طول، والحساب يقف لحد ما ولي أمر يوافق. لو محدش وافق في خلال شهر، كل حاجة بتتمسح.',
            'The card is hidden and the invitations are cancelled at once, and the account stops until a guardian approves. If nobody does within a month, everything is erased.',
          )}
        </p>
      )}
      <Form
        does={async () => {
          setTried(true);
          if (wrong.birth || wrong.note) return showFirstProblem();
          if (
            grows &&
            !(await sure(
              t(`${p.name} ${years(age)}؟`, `Is ${p.name} ${years(age)}?`),
              t(
                'التاريخ ده معناه إنه ١٨ سنة أو أكتر: موافقة ولي الأمر بتخلص، والكارت بيختفي، والدعوات بتتلغي، لحد ما يوافق هو بنفسه.',
                "This date makes them 18 or older: the guardian's agreement ends, the card is hidden and the invitations are cancelled until the player agrees for themselves.",
              ),
              t('أيوه، التاريخ صح', 'Yes, the date is right'),
            ))
          )
            return;
          await (back ? api.needsGuardian : api.correctBirthDate)(p.id, birth, note.trim());
          say(back ? t('الحساب مستني ولي أمر دلوقتي.', 'The account now waits for a guardian.') : t('تاريخ الميلاد اتصلّح.', 'The date of birth is corrected.'));
          choose(undefined);
          await done();
        }}
      >
        {(busy) => (
          <>
            <Field
              label={back ? t('تاريخ الميلاد الصح', 'The right date of birth') : t('تاريخ الميلاد', 'Date of birth')}
              type="date"
              max={wireDate(new Date())}
              value={birth}
              onChange={setBirth}
              error={shown.birth}
            />
            <Field
              label={t('السبب', 'Reason')}
              hint={t('المراجعين بس اللي بيقروه', 'Only reviewers read it')}
              lines={2}
              maxLength={300}
              value={note}
              onChange={setNote}
              error={shown.note}
            />
            <div className="pair">
              <Submit busy={busy}>{back ? t('رجّعه يستنى', 'Send back') : t('احفظ', 'Save')}</Submit>
              <button type="button" className="btn" onClick={() => choose(undefined)}>
                {t('رجوع', 'Back')}
              </button>
            </div>
          </>
        )}
      </Form>
    </Box>
  );
}

function NewMandate({ person, clubs, done }: { person: Person; clubs: Club[]; done: () => Promise<void> }) {
  const today = new Date();
  const [f, setF] = useState({ club_id: '', kind: undefined as MandateInput['kind'] | undefined, title: '', until: wireDate(addMonths(today, 6)) });
  const [open, setOpen] = useState(false),
    [tried, setTried] = useState(false);
  const at = <K extends keyof typeof f>(key: K) => ({
    value: f[key],
    onChange: (value: (typeof f)[K]) => setF((now) => ({ ...now, [key]: value })),
  });
  if (!open)
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        {t('تفويض من نادي', 'Authorisation from a club')}
      </button>
    );
  if (!clubs.length)
    return (
      <Box title={t('تفويض من نادي', 'Authorisation from a club')}>
        <p>{t('لازم تضيف النادي الأول.', 'Add the club first.')}</p>
        <Go to="/clubs">{t('الأندية', 'Clubs')}</Go>
      </Box>
    );
  const last = wireDate(addMonths(today, 12));
  const wrong = {
    club_id: !f.club_id && t('اختار النادي', 'Choose the club'),
    kind: !f.kind && t('اختار مدرب ولا إداري', 'Choose coach or officer'),
    title: !f.title.trim() && t('اكتب الصفة', 'Write the role'),
    until: !(f.until > wireDate(today) && f.until <= last) && t('اختار يوم خلال سنة من النهارده', 'Choose a day within a year from today'),
  };
  const shown: Partial<typeof wrong> = tried ? wrong : {};
  return (
    <Box title={t('تفويض من نادي', 'Authorisation from a club')}>
      <p>
        {t('اتأكد من النادي نفسه على رقمه الرسمي إن', 'Check with the club itself, on its official number, that')} {person.name} {t('بيمثّله.', 'represents it.')}
      </p>
      <Form
        does={async () => {
          setTried(true);
          if (Object.values(wrong).some(Boolean)) return showFirstProblem();
          await api.createMandate({
            user_id: person.id,
            club_id: f.club_id,
            kind: f.kind!,
            title: f.title.trim(),
            valid_until: new Date(`${f.until}T23:59`).toISOString(),
          });
          await done();
        }}
      >
        {(busy) => (
          <>
            <Select
              label={t('النادي', 'Club')}
              options={Object.fromEntries(clubs.map((c) => [c.id, t(`${c.name}، ${governorateName(c.governorate)}`, `${c.name}, ${governorateName(c.governorate)}`)]))}
              error={shown.club_id}
              {...at('club_id')}
            />
            <Pick label={t('بيعمل إيه', 'What they do')} options={mandateKinds} error={shown.kind} {...at('kind')} />
            <Field label={t('الصفة', 'Role')} maxLength={80} placeholder={t('مثال: مدرب الناشئين', 'Example: youth coach')} error={shown.title} {...at('title')} />
            <Field label={t('لحد يوم', 'Until the day of')} type="date" min={wireDate(today)} max={last} error={shown.until} {...at('until')} />
            <Submit busy={busy}>{t('ضيف التفويض', 'Add the authorisation')}</Submit>
          </>
        )}
      </Form>
    </Box>
  );
}

export function Clubs() {
  const clubs = useLoaderData<Club[]>(),
    { revalidate } = useRevalidator();
  return (
    <Page title={t('الأندية', 'Clubs')} side={<NewClub key={clubs.length} done={revalidate} />}>
      {clubs.map((c) => (
        <Box key={c.id} title={c.name}>
          <Facts
            of={[
              [t('المحافظة', 'Governorate'), governorateName(c.governorate)],
              [t('الرقم الرسمي', 'Official number'), <Phone>{digits(c.official_phone)}</Phone>],
            ]}
          />
        </Box>
      ))}
    </Page>
  );
}

function NewClub({ done }: { done: () => Promise<void> }) {
  const [f, setF] = useState({ name: '', governorate: '', official_phone: '' }),
    [tried, setTried] = useState(false);
  const at = (key: keyof typeof f) => ({ value: f[key], onChange: (value: string) => setF((now) => ({ ...now, [key]: value })) });
  const phone = f.official_phone.replace(/[\s()-]/g, '');
  const wrong = {
    name: !f.name.trim() && t('اكتب اسم النادي', "Write the club's name"),
    governorate: !f.governorate && t('اختار المحافظة', 'Choose the governorate'),
    official_phone: !/^\+?\d{3,19}$/.test(phone) && t('اكتب الرقم، أرقام بس', 'Write the number, digits only'),
  };
  const shown: Partial<typeof wrong> = tried ? wrong : {};
  return (
    <Box title={t('نادي جديد', 'New club')}>
      <Form
        does={async () => {
          setTried(true);
          if (Object.values(wrong).some(Boolean)) return showFirstProblem();
          await api.createClub({ name: f.name.trim(), governorate: f.governorate, official_phone: phone });
          await done();
        }}
      >
        {(busy) => (
          <>
            <Field label={t('الاسم', 'Name')} maxLength={80} error={shown.name} {...at('name')} />
            <Select label={t('المحافظة', 'Governorate')} options={governorates} error={shown.governorate} {...at('governorate')} />
            <Field
              label={t('الرقم الرسمي', 'Official number')}
              type="tel"
              inputMode="tel"
              dir="ltr"
              hint={t(
                'من مصدر رسمي زي موقع النادي، مش من المدرب. ولي الأمر هيتأكد من الدعوة عليه.',
                "From an official source such as the club's website, not from the coach. Guardians will check invitations on it.",
              )}
              error={shown.official_phone}
              {...at('official_phone')}
            />
            <Submit busy={busy}>{t('ضيف النادي', 'Add the club')}</Submit>
          </>
        )}
      </Form>
    </Box>
  );
}

/** Who changed one person or card, and when. The values themselves are never recorded. */
export function History() {
  const { entries, people } = useLoaderData<{ entries: AuditEntry[]; people: Person[] }>();
  const word = (w: string) => auditWords[w] ?? w;
  const names = new Map(people.map((p) => [p.id, p.name]));
  return (
    <Page title={t('السجل', 'History')} back="/">
      <p className="quiet">{t('بيسجل مين غيّر إيه وإمتى، من غير القيم نفسها.', 'Who changed what and when, without the values themselves.')}</p>
      {!entries.length && <Empty title={t('مفيش تغييرات مسجلة', 'No changes recorded')} />}
      {!!entries.length && (
        <Box>
          <div>
            {entries.map((e, i) => (
              <Line key={i} icon="clock" title={`${word(e.entity)}: ${word(e.action)}${e.changed?.length ? ` (${e.changed.map(word).join(t('، ', ', '))})` : ''}`}>
                {dayAndTime(e.at)}
                {t('،', ',')} {e.actor_id ? (names.get(e.actor_id) ?? t('حساب قديم', 'Old account')) : t('النظام', 'The system')}
              </Line>
            ))}
          </div>
        </Box>
      )}
    </Page>
  );
}

/** Whether coaches answer in time. Counts only, never what they wrote. */
export function Trial() {
  const needs = useLoaderData<NeedNumbers[]>();
  const answered = needs.reduce((sum, n) => sum + n.answered, 0),
    inTime = needs.reduce((sum, n) => sum + n.in_time, 0);
  return (
    <Page
      title={t('ردود المدربين', "Coaches' answers")}
      back="/review"
      full
      lead={!!answered && t(`${digits(inTime)} من ${digits(answered)} رد وصلوا في وقتهم.`, `${inTime} of ${answered} answers came in time.`)}
    >
      {!needs.length && <Empty title={t('مفيش احتياجات لسه', 'No needs yet')} />}
      <div className="g2">
        {needs.map((n) => (
          <Box
            key={n.need_id}
            title={(positions as Words)[n.position]}
            end={n.open ? <Tag tone={Date.parse(n.reply_by) < Date.now() ? 'bad' : 'wait'}>{remaining(n.reply_by)}</Tag> : <Tag>{t('اتقفل', 'Closed')}</Tag>}
          >
            <p className="quiet">{[n.coach_name, n.club_name].join(comma)}</p>
            <Facts
              of={[
                [t('لسه مستنيين رد', 'Still waiting'), digits(n.waiting)],
                [t('رد عليهم', 'Answered'), digits(n.answered)],
                [t('منهم في الوقت', 'Of those, in time'), digits(n.in_time)],
                ...(Object.keys(decisions) as (keyof typeof decisions)[]).map((d): [string, string] => [decisions[d], digits(n[d])]),
              ]}
            />
          </Box>
        ))}
      </div>
    </Page>
  );
}
