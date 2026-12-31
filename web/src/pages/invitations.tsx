import { useState } from 'react';
import { Link, useLoaderData, useNavigate, useRevalidator } from 'react-router';
import { api, live, waitsForMe, type Details, type Invitation } from '../api';
import { addMonths, ar, dayAndTime, height, localTime, years } from '../format';
import { askText } from '../ui/ask';
import { Page, useSession } from '../ui/page';
import { Act, Box, Check, Empty, Facts, Field, Form, Go, Phone, PlayerLine, showFirstProblem, Submit, Tag } from '../ui/parts';
import { endReasonText, invitationStates, invitationTones, type Tone } from '../words';

const State = ({ of }: { of: Invitation }) => <Tag tone={invitationTones[of.state]}>{invitationStates[of.state]}</Tag>;

/** Every invitation I am part of. Those waiting for me come first. */
export function Invitations() {
  const all = useLoaderData<Invitation[]>(), me = useSession().me!;
  const groups: [string, Invitation[]][] = [
    ['مستنيين ردك', all.filter(waitsForMe)],
    ['ماشيين', all.filter((i) => live(i) && !waitsForMe(i))],
    ['خلصوا', all.filter((i) => !live(i))],
  ];
  return (
    <Page title="الدعوات">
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
              {list.map((i) => (
                <Link key={i.id} to={`/invitations/${i.id}`} className="box">
                  <PlayerLine of={i.player} facts={[i.club.name]}>
                    {i.details && <span>{dayAndTime(i.details.starts_at)}</span>}
                    <State of={i} />
                  </PlayerLine>
                </Link>
              ))}
            </section>
          ),
      )}
    </Page>
  );
}

/** Coach, club, guardian: always in this order. */
function Steps({ of }: { of: Invitation }) {
  const [club, guardian]: [Tone, Tone] = {
    awaiting_club: ['wait', 'quiet'],
    awaiting_guardian: ['good', 'wait'],
    accepted: ['good', 'good'],
    club_declined: ['bad', 'quiet'],
    guardian_declined: ['good', 'bad'],
    cancelled: ['quiet', 'quiet'],
  }[of.state] as [Tone, Tone];
  const said: Record<Tone, string> = { good: 'تمام', wait: 'مستنيين', bad: 'لأ', quiet: '—' };
  const steps: [string, Tone][] = [['المدرب دعا', 'good'], ['النادي', club], ['ولي الأمر', guardian]];
  return (
    <ol className="steps" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {steps.map(([name, tone]) => (
        <li key={name} className={tone}>
          {name}
          <br />
          {said[tone]}
        </li>
      ))}
    </ol>
  );
}

export function InvitationPage() {
  const i = useLoaderData<Invitation>(), { revalidate } = useRevalidator();
  const [sharePhone, setSharePhone] = useState(false);
  const d = i.details, guardian = i.as === 'guardian';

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
      bottom={
        waitsForMe(i) && (
          <div className="stack">
            {guardian && (
              <Check checked={sharePhone} onChange={setSharePhone}>
                إداري النادي يشوف رقمي عشان ينسّق معايا
              </Check>
            )}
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
        )
      }
    >
      <Box>
        <PlayerLine of={i.player} facts={[years(i.player.age), height(i.player.height_cm)]}>
          <State of={i} />
        </PlayerLine>
        <Steps of={i} />
        {i.end_reason && <p>السبب: {endReasonText(i.end_reason)}</p>}
      </Box>
      {d ? (
        <Box title={dayAndTime(d.starts_at)}>
          <Facts
            of={[
              ['المكان', d.venue],
              ['الاستلام', d.handover],
              ['التكلفة', d.cost_note],
              ['المدرب', i.coach_name],
              ['أكدها', i.confirmed_by && [i.confirmed_by.name, i.confirmed_by.title].filter(Boolean).join('، ')],
            ]}
          />
        </Box>
      ) : (
        <Box title="التفاصيل">
          <p>
            {i.state === 'awaiting_club'
              ? 'فيه تفاصيل جديدة والنادي لسه بيأكدها. الميعاد القديم اتلغى، فما تروحش لحد ما نبعتلك التأكيد.'
              : 'النادي ما أكدش الدعوة دي، فمفيش تمرينة.'}
          </p>
        </Box>
      )}
      {i.needs_release_check && !guardian && <p className="note">اللاعب مقيّد أو مش متأكد من قيده. اسأل إذا كان محتاج إذن ناديه.</p>}
      <Box title={i.club.name}>
        <p>
          {guardian
            ? 'اتأكد من النادي نفسه على رقمه الرسمي قبل ما توافق. لو حد كلّمك من رقم تاني وغيّر المكان أو طلب فلوس، ما تروحش وكلّم النادي.'
            : 'الرقم الرسمي اللي ولي الأمر بيتأكد منه.'}
        </p>
        <Call who="النادي" phone={i.club.official_phone} />
      </Box>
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
      <Go to={`/invitations/${i.id}/report`} look="text bad">بلّغ عن مشكلة</Go>
      {guardian && <Go to={`/invitations/${i.id}/block`} look="text bad">احظر المدرب أو النادي</Go>}
    </Page>
  );
}

const Call = ({ who, phone }: { who: string; phone: string }) => (
  <a className="btn" href={`tel:${phone}`}>
    كلّم {who}&nbsp;<Phone>{ar(phone)}</Phone>
  </a>
);

export function ChangeInvitation() {
  const i = useLoaderData<Invitation>(), navigate = useNavigate(), here = `/invitations/${i.id}`;
  return (
    <Page title="تغيير الدعوة" back={here}>
      <p className="note">أي تغيير بيلغي التأكيد القديم، والنادي وولي الأمر لازم يوافقوا من تاني</p>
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
            <Field label="اليوم والساعة" type="datetime-local" min={localTime(new Date())} max={localTime(addMonths(new Date(), 4))} error={shown.starts_at} {...at('starts_at')} />
            <Field label="المكان بالتفصيل" maxLength={200} placeholder="مثال: الصالة المغطاة، بوابة ٢" error={shown.venue} {...at('venue')} />
            <Field label="مين يستلم اللاعب ويسلّمه" maxLength={200} placeholder="مثال: إداري السلة عند البوابة" error={shown.handover} {...at('handover')} />
            <Field label="أي تكلفة على الأسرة" maxLength={200} placeholder="مثال: مفيش" error={shown.cost_note} {...at('cost_note')} />
          </Box>
          <Submit busy={busy}>{children}</Submit>
        </>
      )}
    </Form>
  );
}
