import { useState } from 'react';
import { Link, useLoaderData, useNavigate, useRevalidator } from 'react-router';
import { api, live, waitsForMe, type Details, type Invitation } from '../api';
import { addMonths, digits, dayAndTime, height, localTime, years } from '../format';
import { t } from '../lang';
import { askText } from '../ui/ask';
import { Icon } from '../ui/icon';
import { Page, useSession } from '../ui/page';
import { Act, Box, Check, Empty, Facts, Field, Form, Go, Note, Phone, showFirstProblem, Submit, Tag, Way } from '../ui/parts';
import { hiddenPlayer, endReasonText, invitationStates, invitationTones, positions, type Tone } from '../words';

const positionName = (key: string) => (positions as Record<string, string>)[key];
const State = ({ of }: { of: Invitation }) => <Tag tone={invitationTones[of.state]}>{invitationStates[of.state]}</Tag>;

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
                      <p>{i.details ? <b>{dayAndTime(i.details.starts_at)}</b> : t('الميعاد لسه بيتأكد', 'The time is still being confirmed')}</p>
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
  const i = useLoaderData<Invitation>(),
    { revalidate } = useRevalidator();
  const [sharePhone, setSharePhone] = useState(false);
  const d = i.details,
    guardian = i.as === 'guardian';

  /** If the invitation changed meanwhile, the new details show first, so nobody answers a time or place they didn't see. */
  async function step(work: () => Promise<unknown>) {
    try {
      await work();
    } finally {
      await revalidate();
    }
  }
  async function no(title: string, yes: string, work: (reason: string) => Promise<unknown>) {
    const reason = await askText({ title, yes, bad: true, text: { hint: t('السبب (اختياري)، والطرف التاني هيشوفه', 'Reason (optional). The other side will see it') } });
    if (reason !== null) await step(() => work(reason));
  }

  return (
    <Page
      title={t('دعوة لتمرينة', 'Invitation to a tryout')}
      short={t('دعوة لتمرينة', 'Invitation')}
      back="/invitations"
      lead={
        i.player
          ? [i.player.first_name, positionName(i.player.position), years(i.player.age), i.player.height_cm && height(i.player.height_cm)]
              .filter(Boolean)
              .join(t('، ', ', '))
          : hiddenPlayer
      }
      end={<State of={i} />}
      side={
        <>
          {!guardian && (
            <Box title={i.club.name}>
              <p>{t('الرقم الرسمي اللي ولي الأمر بيتأكد منه.', 'The official number the guardian checks with.')}</p>
              <Call who={t('النادي', 'the club')} phone={i.club.official_phone} />
            </Box>
          )}
          {i.guardian_phone && (
            <Box title={t('ولي الأمر', 'Guardian')}>
              <p>{t('وافق إنك تشوف رقمه عشان التنسيق.', 'They agreed that you see their number to arrange things.')}</p>
              <Call who={t('ولي الأمر', 'the guardian')} phone={i.guardian_phone} />
            </Box>
          )}
          {guardian && (
            <p className="quiet">
              {t('الدعوة مش وعد بالضم، ومفيش حاجة هتحصل من غير موافقتك.', 'An invitation is not a promise of a place, and nothing happens without your yes.')}
            </p>
          )}
          {live(i) && i.as === 'coach' && <Go to={`/invitations/${i.id}/change`}>{t('غيّر الميعاد أو المكان', 'Change the time or place')}</Go>}
          {live(i) && !waitsForMe(i) && (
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
            {guardian && (
              <Check checked={sharePhone} onChange={setSharePhone}>
                {t('إداري النادي يشوف رقمي عشان ينسّق معايا', 'Let the club officer see my number to arrange it')}{' '}
                <span className="quiet">{t('(اختياري)', '(optional)')}</span>
              </Check>
            )}
            <div className="pair">
              <Act look="main" does={() => step(() => (guardian ? api.guardianDecision(i, true, { share_phone: sharePhone }) : api.clubDecision(i, true)))}>
                {guardian ? t(`موافق إن ${i.player?.first_name} يروح`, `Yes, ${i.player?.first_name} can go`) : t('أكد الدعوة عن النادي', 'Confirm for the club')}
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
                {guardian ? t('مش موافق', 'Not agreed') : t('النادي مش هيأكدها', "The club won't confirm")}
              </Act>
            </div>
          </>
        )
      }
    >
      <Box>
        {i.state !== 'cancelled' && <Way club={ways[i.state][0]} guardian={ways[i.state][1]} />}
        {i.end_reason && (
          <p>
            {t('السبب:', 'Reason:')} {endReasonText(i.end_reason)}
          </p>
        )}
        {i.state === 'cancelled' && !i.end_reason && <p>{t('الدعوة دي خلصت، ومفيش تمرينة.', 'This invitation is over, and there is no tryout.')}</p>}
      </Box>
      {guardian ? (
        <Note title={t('اتأكد من النادي نفسه على رقمه الرسمي قبل ما توافق.', 'Check with the club itself, on its official number, before you say yes.')}>
          <p>
            {t(
              'لو حد كلّمك من رقم تاني وغيّر المكان أو طلب فلوس، ما تروحش وكلّم النادي.',
              "If someone calls from another number, changes the place or asks for money, don't go. Call the club.",
            )}
          </p>
          <Call who={t('النادي', 'the club')} phone={i.club.official_phone} />
        </Note>
      ) : (
        waitsForMe(i) && (
          <Note icon="shield" title={t('تأكيدك معناه إن النادي عارف بالتمرينة.', 'Confirming means the club knows about the tryout.')}>
            <p>
              {t(
                'راجع الميعاد والمكان، واتأكد إن فيه حد هيستقبل اللاعب ويفضل معاه لحد ما يرجع لأهله.',
                "Check the time and place, and make sure someone will receive the player and stay with them until they're back with their family.",
              )}
            </p>
          </Note>
        )
      )}
      {i.needs_release_check && !guardian && (
        <Note>
          <p>{t('اللاعب مقيّد أو مش متأكد من قيده. اسأل إذا كان محتاج إذن ناديه.', "The player is registered, or not sure. Ask if their club's permission is needed.")}</p>
        </Note>
      )}
      <section className="box">
        <h2 className="quiet">
          {guardian
            ? t(`${i.club.name} عايز يشوف ${i.player?.first_name}`, `${i.club.name} would like to see ${i.player?.first_name}`)
            : t(`تمرينة في ${i.club.name}`, `Tryout at ${i.club.name}`)}
        </h2>
        {d ? (
          <>
            <p className="when">{dayAndTime(d.starts_at)}</p>
            <Facts
              of={[
                [t('المكان', 'Place'), d.venue],
                [t('مين هيستقبله', 'Who receives them'), d.handover],
                [t('تكلفة التمرينة', 'Cost of the tryout'), d.cost_note],
                [t('المدرب', 'Coach'), i.coach_name],
                [t('أكدها عن النادي', 'Confirmed for the club by'), i.confirmed_by && [i.confirmed_by.name, i.confirmed_by.title].filter(Boolean).join(t('، ', ', '))],
              ]}
            />
          </>
        ) : (
          <p>
            {i.state === 'awaiting_club'
              ? t(
                  'فيه تفاصيل جديدة والنادي لسه بيأكدها. الميعاد القديم اتلغى، فما تروحش لحد ما نبعتلك التأكيد.',
                  "There are new details and the club is still confirming them. The old time is off, so don't go until we send you the confirmation.",
                )
              : t('النادي ما أكدش الدعوة دي، فمفيش تمرينة.', "The club didn't confirm this invitation, so there is no tryout.")}
          </p>
        )}
      </section>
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
          {t(
            'أي تغيير بيلغي التأكيد القديم، والنادي وولي الأمر لازم يوافقوا من تاني',
            'Any change cancels the earlier yes, and the club and the guardian must agree again',
          )}
        </p>
      </Note>
      <DetailsForm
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
export function DetailsForm({ old, send, children }: { old?: Details | null; send: (details: Details) => Promise<unknown>; children: string }) {
  const [f, setF] = useState({
    starts_at: old ? localTime(new Date(old.starts_at)) : '',
    venue: old?.venue ?? '',
    handover: old?.handover ?? '',
    cost_note: old?.cost_note ?? t('مفيش', 'None'),
  });
  const [tried, setTried] = useState(false);
  const at = (key: keyof typeof f) => ({ value: f[key], onChange: (value: string) => setF((now) => ({ ...now, [key]: value })) });
  const wrong = {
    starts_at: !f.starts_at
      ? t('اختار اليوم والساعة', 'Choose the day and time')
      : Date.parse(f.starts_at) < Date.now() && t('الميعاد لازم يكون لسه ما جاش', 'The time must be in the future'),
    venue: !f.venue.trim() && t('اكتب المكان بالتفصيل', 'Write the exact place'),
    handover: !f.handover.trim() && t('اكتب مين يستلم اللاعب ويسلّمه', 'Write who receives the player and hands them back'),
    cost_note: !f.cost_note.trim() && t('اكتب التكلفة، أو «مفيش»', 'Write the cost, or "none"'),
  };
  const shown: Partial<typeof wrong> = tried ? wrong : {};
  return (
    <Form
      className="cols two"
      does={async () => {
        setTried(true);
        if (Object.values(wrong).some(Boolean)) return showFirstProblem();
        await send({
          starts_at: new Date(f.starts_at).toISOString(),
          venue: f.venue.trim(),
          handover: f.handover.trim(),
          cost_note: f.cost_note.trim(),
        });
      }}
    >
      {(busy) => (
        <>
          <Box>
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
            <Field
              label={t('مين يستلم اللاعب ويسلّمه', 'Who receives the player and hands them back')}
              maxLength={200}
              placeholder={t('مثال: إداري السلة عند البوابة', 'Example: the basketball officer at the gate')}
              error={shown.handover}
              {...at('handover')}
            />
            <Field
              label={t('أي تكلفة على الأسرة', 'Any cost to the family')}
              maxLength={200}
              hint={t(
                'لو فيه أي مبلغ، اكتبه هنا. الأهل لازم يعرفوه قبل ما يوافقوا.',
                'If there is any amount, write it here. The family must know it before they agree.',
              )}
              error={shown.cost_note}
              {...at('cost_note')}
            />
          </Box>
          <div className="side">
            <Box title={t('إيه اللي هيحصل بعد كده', 'What happens next')}>
              <Way club="wait" guardian="quiet" />
              <p className="quiet">
                {t(
                  'الدعوة بتروح لإداري النادي الأول. لما يأكدها، ولي الأمر يشوفها ويقرر.',
                  'The invitation goes to the club officer first. Once they confirm it, the guardian sees it and decides.',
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
