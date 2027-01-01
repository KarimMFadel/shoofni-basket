import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useBlocker, useLoaderData, useParams, useRevalidator } from 'react-router';
import { api, type Candidate, type Block, type Invitation, type MyReport, type ReportAbout, type ReportInput, type ReportReason, type WholeCard } from '../api';
import { digits, dayAndTime } from '../format';
import { t } from '../lang';
import { mayLeave, sure, unsaved } from '../ui/ask';
import { Icon } from '../ui/icon';
import { Page, useSession } from '../ui/page';
import { Act, Box, Empty, Field, Form, Go, Note, Phone, Pick, showFirstProblem, Submit, Tag } from '../ui/parts';
import { blockWho, reportAbout, reportReasons } from '../words';
import { Narrow } from './signup';

const usePlayer = () => !!useSession().me!.player_account;
/** Only a guardian blocks, so a player's page doesn't speak of it. */
const useTheirs = () => (usePlayer() ? t('بلاغاتي', 'My reports') : t('بلاغاتي والحظر', 'My reports and blocks'));

/** The police, day and night, for a player who isn't a child: masrawy.com/emergency-numbers */
const police = '122';
/** The state's child helpline, day and night: masrawy.com/news/news_egypt/details/2026/11/10/3076753 */
const helpline = '16000';

/** `adult` when it is about a player of 18 or older. */
const Danger = ({ adult }: { adult?: boolean }) => {
  const self = !!useSession().me!.adult_player,
    child = usePlayer(),
    byPolice = adult || self;
  return (
    <Note tone="bad" title={child || self ? t('إنت في خطر دلوقتي؟', 'Are you in danger now?') : t('فيه خطر على اللاعب دلوقتي؟', 'Is the player in danger now?')}>
      <p>
        {byPolice
          ? t('ما تستناش ردنا. كلّم النجدة، شغالة ٢٤ ساعة.', "Don't wait for us. Call the police, open 24 hours.")
          : t('ما تستناش ردنا. كلّم خط نجدة الطفل، شغال ٢٤ ساعة.', "Don't wait for us. Call the child helpline, open 24 hours.")}
      </p>
      <a href={`tel:${byPolice ? police : helpline}`}>
        <Icon name="tel" />
        {t('كلّم', 'Call')} <Phone>{digits(byPolice ? police : helpline)}</Phone>
      </a>
    </Note>
  );
};

const reported = t(
  'البلاغ بيوصل للمراجعين عندنا بس، وأي مراجع فيهم يقدر يقراه. اللي بتبلّغ عنه مش هيعرف إن فيه بلاغ ولا مين بعته.',
  "Only our reviewers get the report, and any of them may read it. Whoever you report won't know there is a report or who sent it.",
);

/** A player whose account isn't open has no other pages, so no menu that leads to them. */
const useWaits = () => {
  const state = useSession().me!.player_account;
  return !!state && state !== 'open';
};
function Frame({ title, back, children }: { title: string; back: string; children: ReactNode }) {
  if (!useWaits())
    return (
      <Page title={title} back={back}>
        {children}
      </Page>
    );
  return (
    <Narrow
      title={title}
      end={
        <Go to={back} look="small">
          {t('رجوع', 'Back')}
        </Go>
      }
    >
      <h1>{title}</h1>
      {children}
    </Narrow>
  );
}

/** The note may be about a reviewer, so this one doesn't promise that they won't know. */
const reportedAny = t(
  'البلاغ بيوصل للمراجعين عندنا بس. أي مراجع يقدر يقراه، حتى لو البلاغ عنه.',
  'Only our reviewers get the report. Any of them can read it, even if it is about them.',
);

/** A report isn't kept, because the phone may be shared with the person reported. So leaving asks first. */
function useAskBeforeLeaving(typed: boolean) {
  useEffect(() => {
    unsaved.here = typed;
    const closing = (event: BeforeUnloadEvent) => {
      if (unsaved.here) event.preventDefault();
    };
    addEventListener('beforeunload', closing);
    return () => {
      unsaved.here = false;
      removeEventListener('beforeunload', closing);
    };
  }, [typed]);
  const blocker = useBlocker(() => unsaved.here);
  // Going back again while the question is open makes another blocker. The one question is for the latest.
  const latest = useRef(blocker);
  useEffect(() => void (latest.current = blocker), [blocker]);
  const blocked = blocker.state === 'blocked';
  useEffect(() => {
    if (!blocked) return;
    void mayLeave().then((yes) => {
      const now = latest.current;
      if (now.state === 'blocked') (yes ? now.proceed : now.reset)();
    });
  }, [blocked]);
}

interface FormProps {
  abouts: ReportAbout[];
  reasons: ReportReason[];
  target: Pick<ReportInput, 'invitation_id' | 'player_id'>;
  back: string;
  /** Only the guardian blocks: the coach and the club can simply say no. */
  mayBlock?: boolean;
  /** The player is 18 or older, or says so. */
  adult?: boolean;
}

function ReportForm({ abouts, reasons, target, back, mayBlock, adult }: FormProps) {
  const [about, setAbout] = useState<ReportAbout | undefined>(abouts.length === 1 ? abouts[0] : undefined);
  const [reason, setReason] = useState<ReportReason>(),
    [note, setNote] = useState(''),
    [block, setBlock] = useState<Block['who']>();
  const [tried, setTried] = useState(false),
    [sent, setSent] = useState(false);
  const noteNeeded = reason === 'other' || about === 'general'; // Nothing else says what a general one is about.
  const theirs = useTheirs(),
    who = about === 'general' ? reportedAny : reported;
  // Somebody under 18 who says otherwise has no guardian here.
  const may = adult && (about === 'player_card' || about === 'guardian') ? [...reasons.slice(0, -1), 'looks_under_18' as const, 'other' as const] : reasons;
  useAskBeforeLeaving(!sent && (!!note.trim() || !!reason));
  if (sent)
    return (
      <Frame title={t('البلاغ وصل', 'Report received')} back={back}>
        <p>
          {t(`المراجع هيقراه، ولما يخلّص هتلاقي البلاغ مقفول في «${theirs}».`, `The reviewer will read it. When they finish, it is marked closed in "${theirs}".`)} {who}
        </p>
        {block && <p>{t('واتعمل الحظر كمان، والدعوات المفتوحة معاهم اتلغت.', 'The block is on too, and the open invitations with them are cancelled.')}</p>}
        <Danger adult={adult} />
        <Go to="/reports">{theirs}</Go>
      </Frame>
    );
  const wrong = {
    about: !about && t('اختار البلاغ عن إيه', 'Choose what the report is about'),
    reason: !reason && t('اختار السبب', 'Choose the reason'),
    note: noteNeeded && !note.trim() && t('اكتب اللي حصل', 'Write what happened'),
  };
  const shown: Partial<typeof wrong> = tried ? wrong : {};
  return (
    <Frame title={t('بلّغ عن مشكلة', 'Report a problem')} back={back}>
      <Danger adult={adult} />
      <p>{who}</p>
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
              <Pick
                label={t('البلاغ عن إيه', 'What is the report about')}
                options={Object.fromEntries(abouts.map((a) => [a, adult && a === 'guardian' ? t('اللاعب', 'The player') : reportAbout[a]]))}
                value={about}
                onChange={(a) => {
                  setAbout(a as ReportAbout);
                  if (reason === 'looks_under_18') setReason(undefined);
                }}
                error={shown.about}
              />
            )}
            <Pick
              label={t('السبب', 'Reason')}
              options={Object.fromEntries(may.map((r) => [r, reportReasons[r]]))}
              value={reason}
              onChange={(r) => setReason(r as ReportReason)}
              error={shown.reason}
            />
            <Field
              label={noteNeeded ? t('إيه اللي حصل', 'What happened') : t('إيه اللي حصل (اختياري)', 'What happened (optional)')}
              lines={4}
              maxLength={1000}
              hint={t('اكتب اللي شفته أو اتقالك، وإمتى', 'Write what you saw or were told, and when')}
              value={note}
              onChange={setNote}
              error={shown.note}
            />
            {mayBlock && (
              <>
                <Pick label={t('وتحظر كمان؟', 'Block them too?')} optional options={blockWho} value={block} onChange={setBlock} />
                <p className="quiet">{whatBlockDoes}</p>
              </>
            )}
            <Submit busy={busy}>{t('ابعت البلاغ', 'Send the report')}</Submit>
          </>
        )}
      </Form>
    </Frame>
  );
}

const whatBlockDoes = t(
  'الحظر بيلغي الدعوات المفتوحة معاهم، وما بيخليهمش يشوفوا كروتك أو يبعتوا دعوات تاني. هيشوفوا إن الدعوة اتلغت بس.',
  'A block cancels the open invitations with them, and stops them seeing your cards or sending invitations again. They only see that the invitation was cancelled.',
);

/** From an invitation: any side about the others, and the guardian may block. */
export function ReportInvitation() {
  const i = useLoaderData<Invitation>(),
    back = `/invitations/${i.id}`;
  // The club's officer is only known after answering.
  const sides: ReportAbout[] = ['coach', ...(i.confirmed_by ? (['officer'] as const) : []), 'guardian'];
  const abouts: ReportAbout[] = [...sides.filter((side) => side !== i.as), 'invitation'];
  return (
    <ReportForm
      abouts={abouts}
      reasons={['money', 'changed_place', 'impersonation', 'behaviour', 'false_information', 'inappropriate_content', 'other']}
      target={{ invitation_id: i.id }}
      back={back}
      mayBlock={i.as === 'guardian'}
      adult={i.adult}
    />
  );
}

export function BlockFromInvitation() {
  const i = useLoaderData<Invitation>(),
    back = `/invitations/${i.id}`;
  const [who, setWho] = useState<Block['who']>(),
    [tried, setTried] = useState(false),
    [done, setDone] = useState(false);
  if (done)
    return (
      <Page title={t('اتعمل الحظر', 'Blocked')} back="/invitations">
        <p>{t('تقدر تشيله في أي وقت من حسابك.', 'You can remove it at any time from your account.')}</p>
        <Go to="/reports">{t('بلاغاتي والحظر', 'My reports and blocks')}</Go>
      </Page>
    );
  return (
    <Page title={t('حظر', 'Block')} back={back}>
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
            <Pick
              label={t('تحظر مين', 'Block whom')}
              options={{ coach: t(`المدرب ${i.coach_name}`, `Coach ${i.coach_name}`), club: t(`${i.club.name} وكل مدربينه`, `${i.club.name} and all its coaches`) }}
              value={who}
              onChange={setWho}
              error={tried && !who && t('اختار تحظر مين', 'Choose whom to block')}
            />
            <Submit busy={busy}>{t('احظر', 'Block')}</Submit>
          </>
        )}
      </Form>
      <Go to={`${back}/report`}>{t('فيه مشكلة أكبر؟ بلّغ عنها', 'A bigger problem? Report it')}</Go>
    </Page>
  );
}

/** From a player's card, for a coach who doubts it. */
export function ReportCard() {
  const { id, player } = useParams(),
    { candidates } = useLoaderData<{ candidates: Candidate[] }>(),
    back = `/needs/${id}/players/${player}`;
  return (
    <ReportForm
      abouts={['player_card']}
      reasons={['false_information', 'impersonation', 'inappropriate_content', 'other']}
      target={{ player_id: player }}
      back={back}
      adult={candidates.find((c) => c.id === player)?.adult}
    />
  );
}

/** The same, from the card that everyone with an account can open. */
export function ReportSeenCard() {
  const { id } = useParams(),
    card = useLoaderData<WholeCard | null>(),
    { adult_age } = useSession().meta;
  return (
    <ReportForm
      abouts={['player_card']}
      reasons={['false_information', 'impersonation', 'inappropriate_content', 'other']}
      target={{ player_id: id }}
      back={`/cards/${id}`}
      adult={!!card && card.age >= adult_age}
    />
  );
}

/** About anything, from anybody who is signed in. */
export function ReportAnything() {
  return (
    <ReportForm
      abouts={['general']}
      reasons={['behaviour', 'money', 'impersonation', 'inappropriate_content', 'false_information', 'changed_place', 'other']}
      target={{}}
      back={useWaits() ? '/waiting' : '/reports'}
    />
  );
}

export function MyReports() {
  const { reports, blocks } = useLoaderData<{ reports: MyReport[]; blocks: Block[] }>(),
    { revalidate } = useRevalidator(),
    waits = useWaits(),
    player = usePlayer();
  return (
    <Frame title={useTheirs()} back={waits ? '/waiting' : '/account'}>
      {!reports.length && !blocks.length && (
        <Empty title={player ? t('مفيش بلاغات', 'No reports') : t('مفيش بلاغات ولا حظر', 'No reports or blocks')}>
          {!waits && <p>{t('لو المشكلة في دعوة، بلّغ من صفحة الدعوة نفسها.', 'If the problem is about an invitation, report it from the invitation.')}</p>}
        </Empty>
      )}
      <Go to="/report">{t('بلّغ عن مشكلة', 'Report a problem')}</Go>
      {!!reports.length && !player && <h2>{t('بلاغاتي', 'My reports')}</h2>}
      {reports.map((r) => (
        <Box
          key={r.id}
          title={reportReasons[r.reason]}
          end={<Tag tone={r.status === 'open' ? 'wait' : 'good'}>{r.status === 'open' ? t('عند المراجع', 'In review') : t('اتقفل', 'Closed')}</Tag>}
        >
          <p className="quiet">
            {r.reason === 'looks_under_18' ? t('اللاعب', 'The player') : reportAbout[r.about]}
            {t('،', ',')} {dayAndTime(r.created_at)}
          </p>
        </Box>
      ))}
      {!!blocks.length && <h2>{t('محظورين', 'Blocked')}</h2>}
      {blocks.map((b) => (
        <Box key={b.id} title={b.name} end={<Tag>{b.who === 'club' ? t('نادي', 'Club') : t('مدرب', 'Coach')}</Tag>}>
          <Act
            aria-label={t(`شيل الحظر عن ${b.name}`, `Unblock ${b.name}`)}
            does={async () => {
              if (
                !(await sure(
                  t(`تشيل الحظر عن ${b.name}؟`, `Unblock ${b.name}?`),
                  t('هيقدروا يشوفوا الكارت المنشور ويبعتوا دعوات تاني.', "They'll be able to see the published card and send invitations again."),
                  t('شيل الحظر', 'Unblock'),
                ))
              )
                return;
              await api.unblock(b.id);
              await revalidate();
            }}
          >
            {t('شيل الحظر', 'Unblock')}
          </Act>
        </Box>
      ))}
    </Frame>
  );
}
