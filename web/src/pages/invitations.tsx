import { useState } from 'react';
import { Link, useLoaderData, useNavigate, useRevalidator } from 'react-router';
import { api, live, waitsForMe, type Details, type Invitation } from '../api';
import { addMonths, ar, dayAndTime, height, localTime, years } from '../format';
import { askText } from '../ui/ask';
import { Icon } from '../ui/icon';
import { Page, useSession } from '../ui/page';
import { Act, Box, Check, Empty, Facts, Field, Form, Go, Note, Phone, showFirstProblem, Submit, Tag, Way } from '../ui/parts';
import { endReasonText, invitationStates, invitationTones, positions, type Tone } from '../words';

const positionName = (key: string) => (positions as Record<string, string>)[key];
const State = ({ of }: { of: Invitation }) => <Tag tone={invitationTones[of.state]}>{invitationStates[of.state]}</Tag>;

/** Every invitation I am part of. Those waiting for me come first. */
export function Invitations() {
  const all = useLoaderData<Invitation[]>(),
    me = useSession().me!;
  const groups: [string, Invitation[]][] = [
    ['مستنيين ردك', all.filter(waitsForMe)],
    ['ماشيين', all.filter((i) => live(i) && !waitsForMe(i))],
    ['خلصوا', all.filter((i) => !live(i))],
  ];
  return (
    <Page title="الدعوات" full>
      {!all.length && (
        <Empty title="مفيش دعوات لسه">
          <p>
            {me.mandates?.some((m) => m.kind === 'coach')
              ? 'لما تختار «أشوفه في تمرينة» للاعب، دعوته هتظهر هنا.'
              : me.mandates?.length
                ? 'أي دعوة من مدرب في النادي هتظهر هنا عشان تأكدها.'
                : 'أي دعوة لتمرينة هتظهر هنا بعد ما النادي يأكدها.'}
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
                        <h3>{i.player.first_name}</h3>
                        <State of={i} />
                      </div>
                      <p>{i.details ? <b>{dayAndTime(i.details.starts_at)}</b> : 'الميعاد لسه بيتأكد'}</p>
                      <p className="quiet">
                        {positionName(i.player.position)}، {i.club.name}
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
    const reason = await askText({ title, yes, bad: true, text: { hint: 'السبب (اختياري)، والطرف التاني هيشوفه' } });
    if (reason !== null) await step(() => work(reason));
  }

  return (
    <Page
      title="دعوة لتمرينة"
      back="/invitations"
      lead={[i.player.first_name, positionName(i.player.position), years(i.player.age), i.player.height_cm && height(i.player.height_cm)].filter(Boolean).join('، ')}
      end={<State of={i} />}
      side={
        <>
          {!guardian && (
            <Box title={i.club.name}>
              <p>الرقم الرسمي اللي ولي الأمر بيتأكد منه.</p>
              <Call who="النادي" phone={i.club.official_phone} />
            </Box>
          )}
          {i.guardian_phone && (
            <Box title="ولي الأمر">
              <p>وافق إنك تشوف رقمه عشان التنسيق.</p>
              <Call who="ولي الأمر" phone={i.guardian_phone} />
            </Box>
          )}
          {guardian && <p className="quiet">الدعوة مش وعد بالضم، ومفيش حاجة هتحصل من غير موافقتك.</p>}
          {live(i) && i.as === 'coach' && <Go to={`/invitations/${i.id}/change`}>غيّر الميعاد أو المكان</Go>}
          {live(i) && !waitsForMe(i) && (
            <Act look="bad" does={() => no('تلغي الدعوة؟', 'الغي الدعوة', (reason) => api.cancelInvitation(i.id, reason))}>
              الغي الدعوة
            </Act>
          )}
          <div className="links">
            <Go to={`/invitations/${i.id}/report`} look="text bad">
              <Icon name="flag" />
              بلّغ عن مشكلة
            </Go>
            {guardian && (
              <Go to={`/invitations/${i.id}/block`} look="text bad">
                <Icon name="no" />
                احظر المدرب أو النادي
              </Go>
            )}
          </div>
        </>
      }
      bottom={
        waitsForMe(i) && (
          <>
            <h2>ردك</h2>
            {guardian && (
              <Check checked={sharePhone} onChange={setSharePhone}>
                إداري النادي يشوف رقمي عشان ينسّق معايا <span className="quiet">(اختياري)</span>
              </Check>
            )}
            <div className="pair">
              <Act look="main" does={() => step(() => (guardian ? api.guardianDecision(i, true, { share_phone: sharePhone }) : api.clubDecision(i, true)))}>
                {guardian ? `موافق إن ${i.player.first_name} يروح` : 'أكد الدعوة عن النادي'}
              </Act>
              <Act
                does={() =>
                  no(guardian ? 'تعتذر عن الدعوة؟' : 'ترفض الدعوة؟', 'ابعت الاعتذار', (reason) =>
                    guardian ? api.guardianDecision(i, false, { reason }) : api.clubDecision(i, false, reason),
                  )
                }
              >
                {guardian ? 'مش موافق' : 'النادي مش هيأكدها'}
              </Act>
            </div>
          </>
        )
      }
    >
      <Box>
        {i.state !== 'cancelled' && <Way club={ways[i.state][0]} guardian={ways[i.state][1]} />}
        {i.end_reason && <p>السبب: {endReasonText(i.end_reason)}</p>}
        {i.state === 'cancelled' && !i.end_reason && <p>الدعوة دي خلصت، ومفيش تمرينة.</p>}
      </Box>
      {guardian ? (
        <Note title="اتأكد من النادي نفسه على رقمه الرسمي قبل ما توافق.">
          <p>لو حد كلّمك من رقم تاني وغيّر المكان أو طلب فلوس، ما تروحش وكلّم النادي.</p>
          <Call who="النادي" phone={i.club.official_phone} />
        </Note>
      ) : (
        waitsForMe(i) && (
          <Note icon="shield" title="تأكيدك معناه إن النادي عارف بالتمرينة.">
            <p>راجع الميعاد والمكان، واتأكد إن فيه حد هيستقبل اللاعب ويفضل معاه لحد ما يرجع لأهله.</p>
          </Note>
        )
      )}
      {i.needs_release_check && !guardian && (
        <Note>
          <p>اللاعب مقيّد أو مش متأكد من قيده. اسأل إذا كان محتاج إذن ناديه.</p>
        </Note>
      )}
      <section className="box">
        <h2 className="quiet">{guardian ? `${i.club.name} عايز يشوف ${i.player.first_name}` : `تمرينة في ${i.club.name}`}</h2>
        {d ? (
          <>
            <p className="when">{dayAndTime(d.starts_at)}</p>
            <Facts
              of={[
                ['المكان', d.venue],
                ['مين هيستقبله', d.handover],
                ['تكلفة التمرينة', d.cost_note],
                ['المدرب', i.coach_name],
                ['أكدها عن النادي', i.confirmed_by && [i.confirmed_by.name, i.confirmed_by.title].filter(Boolean).join('، ')],
              ]}
            />
          </>
        ) : (
          <p>
            {i.state === 'awaiting_club'
              ? 'فيه تفاصيل جديدة والنادي لسه بيأكدها. الميعاد القديم اتلغى، فما تروحش لحد ما نبعتلك التأكيد.'
              : 'النادي ما أكدش الدعوة دي، فمفيش تمرينة.'}
          </p>
        )}
      </section>
    </Page>
  );
}

const Call = ({ who, phone }: { who: string; phone: string }) => (
  <a className="btn" href={`tel:${phone}`}>
    <Icon name="tel" />
    كلّم {who} <Phone>{ar(phone)}</Phone>
  </a>
);

export function ChangeInvitation() {
  const i = useLoaderData<Invitation>(),
    navigate = useNavigate(),
    here = `/invitations/${i.id}`;
  return (
    <Page title="تغيير الدعوة" back={here} full docked>
      <Note>
        <p>أي تغيير بيلغي التأكيد القديم، والنادي وولي الأمر لازم يوافقوا من تاني</p>
      </Note>
      <DetailsForm
        old={i.details}
        send={async (details) => {
          await api.changeInvitation(i.id, details);
          await navigate(here, { replace: true });
        }}
      >
        ابعت التغيير للنادي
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
    cost_note: old?.cost_note ?? 'مفيش',
  });
  const [tried, setTried] = useState(false);
  const at = (key: keyof typeof f) => ({ value: f[key], onChange: (value: string) => setF((now) => ({ ...now, [key]: value })) });
  const wrong = {
    starts_at: !f.starts_at ? 'اختار اليوم والساعة' : Date.parse(f.starts_at) < Date.now() && 'الميعاد لازم يكون لسه ما جاش',
    venue: !f.venue.trim() && 'اكتب المكان بالتفصيل',
    handover: !f.handover.trim() && 'اكتب مين يستلم اللاعب ويسلّمه',
    cost_note: !f.cost_note.trim() && 'اكتب التكلفة، أو «مفيش»',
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
              label="اليوم والساعة"
              type="datetime-local"
              min={localTime(new Date())}
              max={localTime(addMonths(new Date(), 4))}
              error={shown.starts_at}
              {...at('starts_at')}
            />
            <Field label="المكان بالتفصيل" maxLength={200} placeholder="مثال: الصالة المغطاة، بوابة ٢" error={shown.venue} {...at('venue')} />
            <Field label="مين يستلم اللاعب ويسلّمه" maxLength={200} placeholder="مثال: إداري السلة عند البوابة" error={shown.handover} {...at('handover')} />
            <Field
              label="أي تكلفة على الأسرة"
              maxLength={200}
              hint="لو فيه أي مبلغ، اكتبه هنا. الأهل لازم يعرفوه قبل ما يوافقوا."
              error={shown.cost_note}
              {...at('cost_note')}
            />
          </Box>
          <div className="side">
            <Box title="إيه اللي هيحصل بعد كده">
              <Way club="wait" guardian="quiet" />
              <p className="quiet">الدعوة بتروح لإداري النادي الأول. لما يأكدها، ولي الأمر يشوفها ويقرر.</p>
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
