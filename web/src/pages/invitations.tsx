import { useState } from 'react';
import { Link, useLoaderData, useNavigate, useRevalidator } from 'react-router';
import { api, live, waitsForMe, type Details, type Invitation } from '../api';
import { addMonths, digits, dayAndTime, fromLocalTime, height, localTime, years } from '../format';
import { t } from '../lang';
import { askText } from '../ui/ask';
import { useDraft } from '../ui/draft';
import { Icon } from '../ui/icon';
import { Page, useSession } from '../ui/page';
import { Act, Box, Check, Empty, Facts, Field, Form, Go, Note, Phone, showFirstProblem, Submit, Tag, Way } from '../ui/parts';
import { by, endedBy, endReasonText, hiddenPlayer, invitationState, invitationTones, positions, type Tone } from '../words';

const ended = (i: Invitation) => ['cancelled', 'club_declined', 'guardian_declined'].includes(i.state);
/** The player reads what the guardian reads, and answers nothing. */
const family = (i: Invitation) => i.as === 'guardian' || i.as === 'player';
const positionName = (key: string) => (positions as Record<string, string>)[key];
const State = ({ of }: { of: Invitation }) => <Tag tone={invitationTones[of.state]}>{invitationState(of)}</Tag>;

/** Every invitation I am part of. Those waiting for me come first. */
export function Invitations() {
  const all = useLoaderData<Invitation[]>(),
    me = useSession().me!;
  const groups: [string, Invitation[]][] = [
    [t('مستنيين ردك', 'Waiting for your answer'), all.filter(waitsForMe)],
    [t('ماشيين', 'In progress'), all.filter((i) => live(i) && !waitsForMe(i))],
    [t('خلصوا', 'Finished'), all.filter((i) => !live(i))],
  ];
  return (
    <Page title={t('الدعوات', 'Invitations')} full>
      {!all.length && (
        <Empty title={t('مفيش دعوات لسه', 'No invitations yet')}>
          <p>
            {me.mandates?.some((m) => m.kind === 'coach')
              ? t('لما تختار «أشوفه في تمرينة» للاعب، دعوته هتظهر هنا.', 'When you choose "Invite to a tryout" for a player, the invitation shows here.')
              : me.mandates?.length
                ? t('أي دعوة من مدرب في النادي هتظهر هنا عشان تأكدها.', 'Any invitation from a coach at the club shows here for you to confirm.')
                : me.adult_player
                  ? t(
                      'أي دعوة ليك هتظهر هنا بعد ما النادي يأكدها، وإنت اللي بترد عليها.',
                      'Any invitation for you shows here once the club confirms it, and you answer it.',
                    )
                  : me.player_account
                    ? t(
                        'أي دعوة ليك هتظهر هنا بعد ما النادي يأكدها. ولي أمرك هو اللي بيرد عليها.',
                        'Any invitation for you shows here once the club confirms it. Your guardian answers it.',
                      )
                    : t('أي دعوة لتمرينة هتظهر هنا بعد ما النادي يأكدها.', 'Any invitation to a tryout shows here once the club confirms it.')}
          </p>
        </Empty>
      )}
      {groups.map(
        ([title, list]) =>
          !!list.length && (
            <section key={title} className="stack">
              <h2>{title}</h2>
              <div className="g2">
                {list.map((i) => (
                  <Link key={i.id} to={`/invitations/${i.id}`} className="box">
                    <div className="stack tight">
                      <div className="wrap spread">
                        <h3>{i.player?.first_name ?? hiddenPlayer}</h3>
                        <State of={i} />
                      </div>
                      <p>
                        {family(i) && ended(i) ? (
                          t('مفيش تمرينة', 'No tryout')
                        ) : i.details ? (
                          <b>{dayAndTime(i.details.starts_at)}</b>
                        ) : (
                          t('الميعاد لسه بيتأكد', 'The time is still being confirmed')
                        )}
                      </p>
                      <p className="quiet">
                        {i.player && positionName(i.player.position) + t('،', ',')} {i.club.name}
                      </p>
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

const ways: Record<Invitation['state'], [club: Tone, guardian: Tone]> = {
  awaiting_club: ['wait', 'quiet'],
  awaiting_guardian: ['good', 'wait'],
  accepted: ['good', 'good'],
  club_declined: ['bad', 'quiet'],
  guardian_declined: ['good', 'bad'],
  cancelled: ['quiet', 'quiet'],
};

export function InvitationPage() {
  const i = useLoaderData<Invitation>();
  return <OneInvitation key={i.id} of={i} />; // What was ticked on one never moves to another.
}

/** The details in the question itself, so nobody says yes to a time, a place or a cost they didn't read. */
const agreeTo = (i: Invitation) =>
  i.details &&
  [
    dayAndTime(i.details.starts_at),
    `${t('المكان', 'Place')}: ${i.details.venue}`,
    i.details.handover && `${t('مين يستلم ويسلّم', 'Who meets them and hands them back')}: ${i.details.handover}`,
    `${t('تكلفة التمرينة', 'Cost')}: ${i.details.cost_note}`,
    t('اتأكد من النادي نفسه على رقمه الرسمي:', 'Check with the club itself, on its official number:') + ` \u2066${digits(i.club.official_phone)}\u2069`,
  ]
    .filter(Boolean)
    .join('\n');

function OneInvitation({ of: i }: { of: Invitation }) {
  const name = i.player?.first_name ?? hiddenPlayer,
    category = i.player?.category ?? 'boys',
    { revalidate } = useRevalidator();
  // A yes to sharing the number, like a yes to the invitation, is only about the details it was given for.
  const [sharedFor, setSharedFor] = useState<number>(),
    [seen, setSeen] = useState(i.revision);
  const sharePhone = sharedFor === i.revision,
    guardian = i.as === 'guardian',
    home = family(i),
    off = ended(i);
  /** An adult player who answers, and not their guardian. */
  const self = i.adult && guardian;
  const yes = self ? t('موافق أروح', "Yes, I'll go") : t(`موافق إن ${name} ${by(category, 'يروح', 'تروح')}`, `Yes, ${name} can go`);
  // The family has nothing to go to any more, so the old time and place would only mislead.
  const d = home && off ? null : i.details;

  /** If the invitation changed meanwhile, the new details show first, so nobody answers a time or place they didn't see. */
  async function step(work: () => Promise<unknown>) {
    try {
      await work();
    } finally {
      await revalidate();
    }
  }
  async function accept() {
    if (!guardian) return step(() => api.clubDecision(i, true));
    if ((await askText({ title: `${yes}${t('؟', '?')}`, body: agreeTo(i) || undefined, yes: t('أيوه، موافق', 'Yes, I agree') })) !== null)
      await step(() => api.guardianDecision(i, true, { share_phone: sharePhone }));
  }
  async function no(title: string, yes: string, work: (reason: string) => Promise<unknown>) {
    const reason = await askText({
      title,
      yes,
      bad: true,
      text: {
        hint: guardian
          ? t('السبب (اختياري)، والمدرب والنادي هيشوفوه', 'Reason (optional). The coach and the club will see it')
          : i.adult
            ? t('السبب (اختياري). اللاعب مش هيشوفه، هيعرف بس إن مفيش تمرينة.', "Reason (optional). The player won't see it, only that there is no tryout.")
            : t('السبب (اختياري). ولي الأمر مش هيشوفه، هيعرف بس إن مفيش تمرينة.', "Reason (optional). The guardian won't see it, only that there is no tryout."),
      },
    });
    if (reason !== null) await step(() => work(reason));
  }

  return (
    <Page
      title={t('دعوة لتمرينة', 'Invitation to a tryout')}
      short={t('دعوة لتمرينة', 'Invitation')}
      back="/invitations"
      lead={(i.player ? [name, positionName(i.player.position), years(i.player.age), i.player.height_cm && height(i.player.height_cm)] : [name])
        .filter(Boolean)
        .join(t('، ', ', '))}
      end={<State of={i} />}
      side={
        <>
          {!home && (
            <Box title={i.club.name}>
              <p>
                {i.adult
                  ? t('الرقم الرسمي اللي اللاعب بيتأكد منه.', 'The official number the player checks with.')
                  : t('الرقم الرسمي اللي ولي الأمر بيتأكد منه.', 'The official number the guardian checks with.')}
              </p>
              <Call who={t('النادي', 'the club')} phone={i.club.official_phone} />
            </Box>
          )}
          {i.guardian_phone && (
            <Box title={i.adult ? t('اللاعب', 'Player') : t('ولي الأمر', 'Guardian')}>
              <p>{t('وافق إنك تشوف رقمه عشان التنسيق.', 'They agreed that you see their number to arrange things.')}</p>
              <Call who={i.adult ? t('اللاعب', 'the player') : t('ولي الأمر', 'the guardian')} phone={i.guardian_phone} />
            </Box>
          )}
          {home && !off && (
            <p className="quiet">
              {guardian
                ? t('الدعوة مش وعد بالضم، ومفيش حاجة هتحصل من غير موافقتك.', 'An invitation is not a promise of a place, and nothing happens without your yes.')
                : t(
                    'الدعوة مش وعد بالضم، ومفيش حاجة هتحصل من غير موافقة ولي أمرك.',
                    "An invitation is not a promise of a place, and nothing happens without your guardian's yes.",
                  )}
            </p>
          )}
          {live(i) && i.as === 'coach' && <Go to={`/invitations/${i.id}/change`}>{t('غيّر الميعاد أو المكان', 'Change the time or place')}</Go>}
          {live(i) && !waitsForMe(i) && i.as !== 'player' && (
            <Act
              look="bad"
              does={() => no(t('تلغي الدعوة؟', 'Cancel the invitation?'), t('الغي الدعوة', 'Cancel the invitation'), (reason) => api.cancelInvitation(i.id, reason))}
            >
              {t('الغي الدعوة', 'Cancel the invitation')}
            </Act>
          )}
          <div className="links">
            <Go to={`/invitations/${i.id}/report`} look="text bad">
              <Icon name="flag" />
              {t('بلّغ عن مشكلة', 'Report a problem')}
            </Go>
            {guardian && (
              <Go to={`/invitations/${i.id}/block`} look="text bad">
                <Icon name="no" />
                {t('احظر المدرب أو النادي', 'Block the coach or the club')}
              </Go>
            )}
          </div>
        </>
      }
      bottom={
        waitsForMe(i) && (
          <>
            <h2>{t('ردك', 'Your answer')}</h2>
            <div className="pair">
              <Act look="main" does={accept}>
                {guardian ? yes : t('أكد الدعوة عن النادي', 'Confirm for the club')}
              </Act>
              <Act
                does={() =>
                  no(
                    guardian ? t('تعتذر عن الدعوة؟', 'Decline the invitation?') : t('ترفض الدعوة؟', 'Refuse the invitation?'),
                    t('ابعت الاعتذار', 'Send the answer'),
                    (reason) => (guardian ? api.guardianDecision(i, false, { reason }) : api.clubDecision(i, false, reason)),
                  )
                }
              >
                {guardian ? t('مش موافق', 'No') : t('النادي مش هيأكدها', "Won't confirm")}
              </Act>
            </div>
          </>
        )
      }
    >
      {seen !== i.revision && live(i) && d && (
        <Note tone="bad" title={t('التفاصيل اتغيّرت وإنت فاتح الصفحة.', 'The details changed while you had this page open.')}>
          <p>{t('راجع الميعاد والمكان من تاني.', 'Check the time and place again.')}</p>
          <button type="button" className="btn text" onClick={() => setSeen(i.revision)}>
            {t('راجعتها', "I've checked them")}
          </button>
        </Note>
      )}
      <section className="box">
        <h2 className="quiet">
          {self
            ? t(`${i.club.name} عايز يشوفك`, `${i.club.name} wants to see you`)
            : home
              ? t(`${i.club.name} عايز يشوف ${name}`, `${i.club.name} wants to see ${name}`)
              : t(`تمرينة في ${i.club.name}`, `Tryout at ${i.club.name}`)}
        </h2>
        {off && (
          <p className="problem">
            {self
              ? t('مفيش تمرينة، ما تروحش.', "There is no tryout. Don't go.")
              : home
                ? t('مفيش تمرينة، ما تروحوش.', "There is no tryout. Don't go.")
                : t('مفيش تمرينة.', 'There is no tryout.')}
          </p>
        )}
        {i.over && !off && <p className="quiet">{t('الميعاد ده عدّى.', 'This time has passed.')}</p>}
        {d ? (
          <>
            <p className="when">{dayAndTime(d.starts_at)}</p>
            <Facts
              of={[
                [t('المكان', 'Place'), d.venue],
                [t('مين يستلم ويسلّم', `Meets ${name} and hands them back`), d.handover],
                [t('تكلفة التمرينة', 'Cost'), d.cost_note],
                [t('المدرب', 'Coach'), i.coach_name],
                [t('أكدها عن النادي', 'Confirmed for the club by'), i.confirmed_by && [i.confirmed_by.name, i.confirmed_by.title].filter(Boolean).join(t('، ', ', '))],
              ]}
            />
          </>
        ) : (
          !off &&
          !i.over && (
            <p>
              {t(
                'فيه تفاصيل جديدة والنادي لسه بيأكدها. الميعاد القديم اتلغى، فما تروحش لحد ما نبعتلك التأكيد.',
                "There are new details, and the club has not confirmed them yet. The old time is cancelled, so don't go until we send you the confirmation.",
              )}
            </p>
          )
        )}
      </section>
      {(i.state !== 'cancelled' || i.end_reason || home) && (
        <Box>
          {i.state !== 'cancelled' && <Way club={ways[i.state][0]} guardian={ways[i.state][1]} adult={i.adult} />}
          {home && off && i.ended_by && endedBy[i.ended_by] && <p>{endedBy[i.ended_by]}</p>}
          {i.end_reason && (
            <p>
              {t('السبب:', 'Reason:')} {endReasonText(i.end_reason)}
            </p>
          )}
        </Box>
      )}
      {i.as === 'player' && !i.over && (
        <Note
          title={
            off
              ? t('لو حد قالك إن التمرينة لسه قايمة، قول لولي أمرك.', 'If anyone says the tryout is still on, tell your guardian.')
              : t('ولي أمرك هو اللي بيرد على الدعوة.', 'Your guardian answers the invitation.')
          }
        >
          {!off && (
            <p>
              {t(
                'ما تروحش لوحدك. ولو حد كلّمك وغيّر المكان أو طلب فلوس أو صور، ما تردش وقول لولي أمرك.',
                "Don't go alone. If anyone contacts you to change the place, or asks for money or photos, don't answer. Tell your guardian.",
              )}
            </p>
          )}
        </Note>
      )}
      {guardian
        ? !off &&
          !i.over && (
            <Note
              title={
                i.state === 'accepted'
                  ? t('اتأكد من النادي نفسه على رقمه الرسمي قبل ما تروحوا.', 'Check with the club itself, on its official number, before you go.')
                  : t('اتأكد من النادي نفسه على رقمه الرسمي قبل ما توافق.', 'Check with the club itself, on its official number, before you say yes.')
              }
            >
              <p>
                {t(
                  'لو حد كلّمك من رقم تاني وغيّر المكان أو طلب فلوس، ما تروحش وكلّم النادي.',
                  "If someone calls from another number, changes the place or asks for money, don't go. Call the club.",
                )}
              </p>
              <Call who={t('النادي', 'the club')} phone={i.club.official_phone} />
            </Note>
          )
        : waitsForMe(i) && (
            <Note icon="shield" title={t('تأكيدك معناه إن النادي عارف بالتمرينة.', 'Confirming means the club knows about this tryout.')}>
              <p>
                {i.adult
                  ? t('راجع الميعاد والمكان، واتأكد إن فيه حد هيستقبل اللاعب.', 'Check the time and place, and that someone will meet the player.')
                  : t(
                      'راجع الميعاد والمكان، واتأكد إن فيه حد هيستلم من الأهل، ويفضل موجود لحد ما يرجّع لهم.',
                      'Check the time and place, and that someone will meet the player and stay with them until they are back with their family.',
                    )}
              </p>
            </Note>
          )}
      {guardian && off && (
        <Note title={t('لو حد قالك إن التمرينة لسه قايمة، كلّم النادي.', 'If anyone says the tryout is still on, call the club.')}>
          <Call who={t('النادي', 'the club')} phone={i.club.official_phone} />
        </Note>
      )}
      {guardian && waitsForMe(i) && (
        <Box>
          <Check checked={sharePhone} onChange={(on) => setSharedFor(on ? i.revision : undefined)}>
            {t('إداري النادي يشوف رقمي عشان ينسّق معايا', 'Let the club officer see my number to arrange it')}{' '}
            <span className="quiet">{t('(اختياري)', '(optional)')}</span>
          </Check>
        </Box>
      )}
      {i.needs_release_check && !home && !off && !i.over && (
        <Note>
          <p>
            {t(
              'فيه قيد في نادي، أو القيد مش مؤكد. اسأل إذا كان لازم إذن من النادي ده.',
              "The player is registered, or not sure. Ask if their club's permission is needed.",
            )}
          </p>
        </Note>
      )}
    </Page>
  );
}

const Call = ({ who, phone }: { who: string; phone: string }) => (
  <a className="btn" href={`tel:${phone}`}>
    <Icon name="tel" />
    {t('كلّم', 'Call')} {who} <Phone>{digits(phone)}</Phone>
  </a>
);

export function ChangeInvitation() {
  const i = useLoaderData<Invitation>(),
    navigate = useNavigate(),
    here = `/invitations/${i.id}`;
  return (
    <Page title={t('تغيير الدعوة', 'Change the invitation')} back={here} full docked>
      <Note>
        <p>
          {i.adult
            ? t('أي تغيير بيلغي التأكيد القديم، والنادي واللاعب لازم يوافقوا من تاني', 'Any change cancels the earlier yes, and the club and the player must agree again')
            : t(
                'أي تغيير بيلغي التأكيد القديم، والنادي وولي الأمر لازم يوافقوا من تاني',
                'Any change cancels the earlier yes, and the club and the guardian must agree again',
              )}
        </p>
      </Note>
      <DetailsForm
        name={`change:${i.id}`}
        adult={i.adult}
        old={i.details}
        send={async (details) => {
          await api.changeInvitation(i.id, details);
          await navigate(here, { replace: true });
        }}
      >
        {t('ابعت التغيير للنادي', 'Send the change to the club')}
      </DetailsForm>
    </Page>
  );
}

/** When and where a trial is, for a new invitation or a change. */
export function DetailsForm({
  name,
  old,
  adult,
  send,
  children,
}: {
  name: string;
  /** Nobody hands them over. */ adult: boolean;
  old?: Details | null;
  send: (details: Details) => Promise<unknown>;
  children: string;
}) {
  const draft = useDraft(name, {
    starts_at: old ? localTime(new Date(old.starts_at)) : '',
    venue: old?.venue ?? '',
    handover: old?.handover ?? '',
    cost_note: old?.cost_note ?? t('مفيش', 'None'),
  });
  const { value: f, setValue: setF } = draft;
  const [tried, setTried] = useState(false);
  const at = (key: keyof typeof f) => ({ value: f[key], onChange: (value: string) => setF((now) => ({ ...now, [key]: value })) });
  const wrong = {
    starts_at: !f.starts_at
      ? t('اختار اليوم والساعة', 'Choose the day and time')
      : fromLocalTime(f.starts_at).getTime() < Date.now() && t('الميعاد لازم يكون لسه ما جاش', 'The time must be in the future'),
    venue: !f.venue.trim() && t('اكتب المكان بالتفصيل', 'Write the exact place'),
    handover: !adult && !f.handover.trim() && t('اكتب مين يستلم من الأهل ويرجّع لهم', 'Write who meets the player and hands them back'),
    cost_note: !f.cost_note.trim() && t('اكتب التكلفة، أو «مفيش»', 'Write the cost, or "none"'),
  };
  const shown: Partial<typeof wrong> = tried ? wrong : {};
  return (
    <Form
      className="cols two"
      does={async () => {
        setTried(true);
        if (Object.values(wrong).some(Boolean)) return showFirstProblem();
        const details = {
          starts_at: fromLocalTime(f.starts_at).toISOString(),
          venue: f.venue.trim(),
          handover: adult ? '' : f.handover.trim(),
          cost_note: f.cost_note.trim(),
        };
        await send(details);
        draft.forget();
      }}
    >
      {(busy) => (
        <>
          <Box>
            {draft.note}
            <Field
              label={t('اليوم والساعة', 'Day and time')}
              type="datetime-local"
              min={localTime(new Date())}
              max={localTime(addMonths(new Date(), 4))}
              error={shown.starts_at}
              {...at('starts_at')}
            />
            <Field
              label={t('المكان بالتفصيل', 'Exact place')}
              maxLength={200}
              placeholder={t('مثال: الصالة المغطاة، بوابة ٢', 'Example: indoor hall, gate 2')}
              error={shown.venue}
              {...at('venue')}
            />
            {!adult && (
              <Field
                label={t('مين يستلم من الأهل ويرجّع لهم', 'Who meets the player and hands them back')}
                maxLength={200}
                placeholder={t('مثال: إداري السلة عند البوابة', 'Example: the basketball officer at the gate')}
                error={shown.handover}
                {...at('handover')}
              />
            )}
            <Field
              label={adult ? t('أي تكلفة على اللاعب', 'Any cost to the player') : t('أي تكلفة على الأسرة', 'Any cost to the family')}
              maxLength={200}
              hint={
                adult
                  ? t('لو فيه أي مبلغ، اكتبه هنا. اللاعب لازم يعرفه قبل ما يوافق.', 'Write any amount here. The player must know it before they say yes.')
                  : t('لو فيه أي مبلغ، اكتبه هنا. الأهل لازم يعرفوه قبل ما يوافقوا.', 'Write any amount here. Families must know it before they say yes.')
              }
              error={shown.cost_note}
              {...at('cost_note')}
            />
          </Box>
          <div className="side">
            <Box title={t('إيه اللي هيحصل بعد كده', 'What happens next')}>
              <Way club="wait" guardian="quiet" adult={adult} />
              <p className="quiet">
                {adult
                  ? t(
                      'الدعوة بتروح لإداري النادي الأول. لما يأكدها، اللاعب يشوفها ويقرر.',
                      'The invitation goes to the club officer first. Once it is confirmed, the player sees it and decides.',
                    )
                  : t(
                      'الدعوة بتروح لإداري النادي الأول. لما يأكدها، ولي الأمر يشوفها ويقرر.',
                      'The invitation goes to the club officer first. Once it is confirmed, the guardian sees it and decides.',
                    )}
              </p>
            </Box>
            <div className="dock">
              <Submit busy={busy}>{children}</Submit>
            </div>
          </div>
        </>
      )}
    </Form>
  );
}
