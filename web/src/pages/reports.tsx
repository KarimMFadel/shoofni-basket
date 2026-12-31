import { useState } from 'react';
import { useLoaderData, useParams, useRevalidator } from 'react-router';
import { api, type Block, type Invitation, type MyReport, type ReportAbout, type ReportInput, type ReportReason } from '../api';
import { ar, dayAndTime } from '../format';
import { sure } from '../ui/ask';
import { Icon } from '../ui/icon';
import { Page } from '../ui/page';
import { Act, Box, Empty, Field, Form, Go, Note, Phone, Pick, showFirstProblem, Submit, Tag } from '../ui/parts';
import { blockWho, reportAbout, reportReasons } from '../words';

/** The state's child helpline, day and night: masrawy.com/news/news_egypt/details/2026/11/10/3076753 */
const helpline = '16000';

const Danger = () => (
  <Note tone="bad" title="لو فيه خطر على اللاعب دلوقتي، ما تستناش ردنا.">
    <p>كلّم خط نجدة الطفل، شغال ٢٤ ساعة.</p>
    <a href={`tel:${helpline}`}>
      <Icon name="tel" />
      كلّم <Phone>{ar(helpline)}</Phone>
    </a>
  </Note>
);

const reported = 'البلاغ بيوصل للمراجع بس. اللي بتبلّغ عنه مش هيعرف إن فيه بلاغ ولا مين بعته.';

interface FormProps {
  abouts: ReportAbout[];
  reasons: ReportReason[];
  target: Pick<ReportInput, 'invitation_id' | 'player_id'>;
  back: string;
  /** Only the guardian blocks: the coach and the club can simply say no. */
  mayBlock?: boolean;
}

function ReportForm({ abouts, reasons, target, back, mayBlock }: FormProps) {
  const [about, setAbout] = useState<ReportAbout | undefined>(abouts.length === 1 ? abouts[0] : undefined);
  const [reason, setReason] = useState<ReportReason>(), [note, setNote] = useState(''), [block, setBlock] = useState<Block['who']>();
  const [tried, setTried] = useState(false), [sent, setSent] = useState(false);
  if (sent)
    return (
      <Page title="البلاغ وصل" back={back}>
        <p>المراجع هيقراه، وهيوصلك إشعار لما يخلّص مراجعته. {reported}</p>
        {block && <p>واتعمل الحظر كمان، والدعوات المفتوحة معاهم اتلغت.</p>}
        <Danger />
        <Go to="/reports">بلاغاتي والحظر</Go>
      </Page>
    );
  const wrong = {
    about: !about && 'اختار البلاغ عن إيه',
    reason: !reason && 'اختار السبب',
    note: reason === 'other' && !note.trim() && 'اكتب اللي حصل',
  };
  const shown: Partial<typeof wrong> = tried ? wrong : {};
  return (
    <Page title="بلّغ عن مشكلة" back={back}>
      <Danger />
      <p>{reported}</p>
      <Form
        does={async () => {
          setTried(true);
          if (Object.values(wrong).some(Boolean)) return showFirstProblem();
          await api.report({ ...target, about: about!, reason: reason!, note: note.trim(), ...(block && { block }) });
          setSent(true);
          scrollTo(0, 0);
        }}
      >
        {(busy) => (
          <>
            {abouts.length > 1 && (
              <Pick label="البلاغ عن إيه" options={Object.fromEntries(abouts.map((a) => [a, reportAbout[a]]))} value={about} onChange={(a) => setAbout(a as ReportAbout)} error={shown.about} />
            )}
            <Pick label="السبب" options={Object.fromEntries(reasons.map((r) => [r, reportReasons[r]]))} value={reason} onChange={(r) => setReason(r as ReportReason)} error={shown.reason} />
            <Field label={reason === 'other' ? 'إيه اللي حصل' : 'إيه اللي حصل (اختياري)'} lines={4} maxLength={1000} hint="اكتب اللي شفته أو اتقالك، وإمتى" value={note} onChange={setNote} error={shown.note} />
            {mayBlock && (
              <>
                <Pick label="وتحظر كمان؟" optional options={blockWho} value={block} onChange={setBlock} />
                <p className="quiet">{whatBlockDoes}</p>
              </>
            )}
            <Submit busy={busy}>ابعت البلاغ</Submit>
          </>
        )}
      </Form>
    </Page>
  );
}

const whatBlockDoes = 'الحظر بيلغي الدعوات المفتوحة معاهم، وما بيخليهمش يشوفوا لاعيبتك أو يدعوهم تاني. هيشوفوا إن الدعوة اتلغت بس.';

/** From an invitation: any side about the others, and the guardian may block. */
export function ReportInvitation() {
  const i = useLoaderData<Invitation>(), back = `/invitations/${i.id}`;
  // The club's officer is only known after answering.
  const sides: ReportAbout[] = ['coach', ...(i.confirmed_by ? (['officer'] as const) : []), 'guardian'];
  const abouts: ReportAbout[] = [...sides.filter((side) => side !== i.as), 'invitation'];
  return (
    <ReportForm
      abouts={abouts}
      reasons={['money', 'changed_place', 'impersonation', 'behaviour', 'false_information', 'other']}
      target={{ invitation_id: i.id }}
      back={back}
      mayBlock={i.as === 'guardian'}
    />
  );
}

export function BlockFromInvitation() {
  const i = useLoaderData<Invitation>(), back = `/invitations/${i.id}`;
  const [who, setWho] = useState<Block['who']>(), [tried, setTried] = useState(false), [done, setDone] = useState(false);
  if (done)
    return (
      <Page title="اتعمل الحظر" back="/invitations">
        <p>تقدر تشيله في أي وقت من حسابك.</p>
        <Go to="/reports">بلاغاتي والحظر</Go>
      </Page>
    );
  return (
    <Page title="حظر" back={back}>
      <p>{whatBlockDoes}</p>
      <Form
        does={async () => {
          setTried(true);
          if (!who) return showFirstProblem();
          await api.block(i.id, who);
          setDone(true);
        }}
      >
        {(busy) => (
          <>
            <Pick label="تحظر مين" options={{ coach: `المدرب ${i.coach_name}`, club: `${i.club.name} وكل مدربينه` }} value={who} onChange={setWho} error={tried && !who && 'اختار تحظر مين'} />
            <Submit busy={busy}>احظر</Submit>
          </>
        )}
      </Form>
      <Go to={`${back}/report`}>فيه مشكلة أكبر؟ بلّغ عنها</Go>
    </Page>
  );
}

/** From a player's card, for a coach who doubts it. */
export function ReportCard() {
  const { id, player } = useParams(), back = `/needs/${id}/players/${player}`;
  return <ReportForm abouts={['player_card']} reasons={['false_information', 'impersonation', 'other']} target={{ player_id: player }} back={back} />;
}

export function MyReports() {
  const { reports, blocks } = useLoaderData<{ reports: MyReport[]; blocks: Block[] }>(), { revalidate } = useRevalidator();
  return (
    <Page title="بلاغاتي والحظر" back="/account">
      {!reports.length && !blocks.length && (
        <Empty title="مفيش بلاغات ولا حظر">
          <p>لو حصلت مشكلة، افتح الدعوة ودوس «بلّغ عن مشكلة».</p>
        </Empty>
      )}
      {!!reports.length && <h2>بلاغاتي</h2>}
      {reports.map((r) => (
        <Box key={r.id} title={reportReasons[r.reason]} end={<Tag tone={r.status === 'open' ? 'wait' : 'good'}>{r.status === 'open' ? 'عند المراجع' : 'اتقفل'}</Tag>}>
          <p className="quiet">
            {reportAbout[r.about]}، {dayAndTime(r.created_at)}
          </p>
        </Box>
      ))}
      {!!blocks.length && <h2>محظورين</h2>}
      {blocks.map((b) => (
        <Box key={b.id} title={b.name} end={<Tag>{b.who === 'club' ? 'نادي' : 'مدرب'}</Tag>}>
          <Act
            aria-label={`شيل الحظر عن ${b.name}`}
            does={async () => {
              if (!(await sure(`تشيل الحظر عن ${b.name}؟`, 'هيقدروا يشوفوا كروت لاعيبتك المنشورة ويبعتوا دعوات تاني.', 'شيل الحظر'))) return;
              await api.unblock(b.id);
              await revalidate();
            }}
          >
            شيل الحظر
          </Act>
        </Box>
      ))}
    </Page>
  );
}
