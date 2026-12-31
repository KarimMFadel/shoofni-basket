import { useEffect, useRef, useState } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import { api, ApiError, counts, Offline, roomLeft, type Moment, type Player, type VideoInput } from '../api';
import { digits, minutes, wireDate } from '../format';
import { t } from '../lang';
import { uploads } from '../uploads';
import { say } from '../ui/ask';
import { Icon } from '../ui/icon';
import { Page, useSession } from '../ui/page';
import { Act, Box, Empty, Field, Go, Pick, Tag } from '../ui/parts';
import { moments, settings } from '../words';

const loadShrink = () => import('../shrink');

/** A clip this small gains nothing from being shrunk again. */
const smallEnough = 4_000_000; // bits per second

/** Choose a clip, keep the best part, mark the moments, send. All times are milliseconds. */
export function NewClip() {
  const player = useLoaderData<Player>(),
    { meta, me } = useSession(),
    navigate = useNavigate();
  const back = `/players/${player.id}`,
    room = Math.floor(roomLeft(player, meta));
  const [file, setFile] = useState<File>(),
    [url, setUrl] = useState<string>();
  const [total, setTotal] = useState(0),
    [part, setPart] = useState({ from: 0, to: 0 });
  const [marked, setMarked] = useState<Moment[]>([]);
  const [setting, setSetting] = useState<VideoInput['setting']>(),
    [jersey, setJersey] = useState(''),
    [recorded, setRecorded] = useState('');
  const [shrinking, setShrinking] = useState<number>();
  const preview = useRef<HTMLVideoElement>(null);
  const here = useRef(true),
    made = useRef<{ of: string; clip: Blob }>(undefined);

  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  // While there is a connection, so a weak line later can't stop the cutting.
  useEffect(() => void loadShrink().catch(() => {}), []);
  useEffect(() => () => URL.revokeObjectURL(url ?? ''), [url]);

  function choose(files: FileList | null) {
    const next = files?.[0];
    if (!next) return;
    setFile(next);
    setUrl(URL.createObjectURL(next));
    setTotal(0);
    setMarked([]);
    made.current = undefined;
  }

  /** Moving one end past the limit pulls the other end along. */
  function move(end: 'from' | 'to', value: number) {
    let { from, to } = end === 'from' ? { ...part, from: value } : { ...part, to: value };
    if (to - from > room) {
      if (end === 'from') to = from + room;
      else from = to - room;
    }
    if (to - from < 1000) return;
    setPart({ from, to });
    if (preview.current) preview.current.currentTime = value / 1000;
  }

  function mark(kind: Moment['kind']) {
    const at_ms = Math.round((preview.current?.currentTime ?? 0) * 1000);
    if (at_ms < part.from || at_ms > part.to) return say(t('اللحظة دي بره الجزء اللي اخترته', 'That moment is outside the part you chose'));
    setMarked([...marked, { kind, at_ms }]);
  }

  async function send() {
    if (!file || !setting) return;
    preview.current?.pause();
    const { from, to } = part,
      whole = from === 0 && to === total;
    const of = `${from}-${to}`;
    let clip: Blob = file;
    if (made.current?.of === of)
      clip = made.current.clip; // Cut before, and the upload didn't start.
    else if (!whole || (file.size * 8000) / total > smallEnough) {
      const { shrink } = await loadShrink().catch(() => {
        throw new Offline();
      });
      setShrinking(0);
      try {
        clip = await shrink(file, from, to, setShrinking);
        made.current = { of, clip };
      } catch {
        if (!whole) {
          setShrinking(undefined);
          return say(
            t(
              'المتصفح ده مش بيقدر يقص الفيديو. قصّه من تطبيق الصور على موبايلك، وارجع اختاره.',
              "This browser can't cut videos. Cut it in your phone's photos app, then choose it here.",
            ),
          );
        }
        // The whole clip fits the time, so it can go as it is, only slower.
      }
      if (!here.current) return; // The person left meanwhile.
    }
    try {
      await start(clip);
    } finally {
      setShrinking(undefined);
    }
  }

  async function start(clip: Blob) {
    const { from, to } = part;
    if (clip.size > meta.max_upload_bytes) throw new ApiError(422, 'file_too_big');
    const { video_id } = await api.startVideo(player.id, {
      size_bytes: clip.size,
      duration_ms: Math.round(to - from),
      setting: setting!,
      recorded_on: recorded || undefined,
      jersey: jersey.trim(),
      moments: marked.filter((m) => m.at_ms >= from && m.at_ms <= to).map((m) => ({ kind: m.kind, at_ms: Math.round(m.at_ms - from) })),
    });
    const kept = await uploads.start(me!.id, video_id, clip);
    say(
      kept
        ? t('الرفع بدأ. لو النت قطع هيكمّل لوحده.', 'The upload has started. If the internet drops, it goes on by itself.')
        : t('الرفع بدأ. سيب الصفحة مفتوحة لحد ما يخلص.', 'The upload has started. Keep the page open until it finishes.'),
    );
    await navigate(back, { replace: true });
  }

  if (room < 1000 || (player.videos ?? []).filter(counts).length >= meta.max_clips)
    return (
      <Page title={t('فيديو جديد', 'New video')} back={back}>
        <Empty title={t('مفيش مكان لفيديو جديد', 'No room for a new video')}>
          <p>{t(`امسح فيديو من كارت ${player.first_name} الأول.`, `Delete a video from ${player.first_name}'s card first.`)}</p>
          <Go to={back}>{t('ارجع للكارت', 'Back to the card')}</Go>
        </Empty>
      </Page>
    );
  if (shrinking !== undefined)
    return (
      <Page title={t('فيديو جديد', 'New video')} back={back}>
        <Empty title={t('بنصغّر الفيديو عشان يترفع أسرع', 'Making the video smaller so it uploads faster')}>
          <p>{t('ده بيوفّر باقة النت. سيب الصفحة مفتوحة شوية.', 'This saves your data. Keep the page open for a little while.')}</p>
          <progress value={shrinking || undefined} aria-label={t('تصغير الفيديو', 'Making the video smaller')} />
        </Empty>
      </Page>
    );

  const picker = (text: string, look: string, camera?: boolean) => (
    <label className={`btn choice ${look}`}>
      <input type="file" accept="video/*" capture={camera ? 'environment' : undefined} aria-label={text} onChange={(e) => choose(e.target.files)} />
      {text}
    </label>
  );
  if (!url)
    return (
      <Page title={t('فيديو جديد', 'New video')} back={back}>
        <Box title={t(`فاضل ${minutes(room)} دقيقة لـ${player.first_name}`, `${minutes(room)} left for ${player.first_name}`)}>
          <ul className="sure tips">
            {[
              t('من ماتش أحسن من تمرين', 'A game is better than a practice'),
              t('رقم القميص باين، والموبايل بالعرض', 'Shirt number visible, phone held sideways'),
              t('لقطات بالكورة، ومن غيرها، وتسديد', 'Clips with the ball, off the ball, and shooting'),
              t('لو الفيديو طويل، هتختار الجزء اللي يترفع', "If the video is long, you'll choose the part to upload"),
            ].map((tip) => (
              <li key={tip}>
                <Icon name="ok" />
                {tip}
              </li>
            ))}
          </ul>
        </Box>
        {picker(t('اختار فيديو', 'Choose a video'), 'main')}
        {matchMedia('(pointer: coarse)').matches && picker(t('صوّر دلوقتي', 'Film now'), '', true)}
      </Page>
    );

  const slider = (end: 'from' | 'to', name: string) => (
    <input
      type="range"
      dir="ltr"
      aria-label={`${name} ${minutes(part[end])}`}
      min={0}
      max={total}
      step={100}
      value={part[end]}
      aria-valuetext={minutes(part[end])}
      onChange={(e) => move(end, Number(e.target.value))}
    />
  );
  return (
    <Page
      title={t('فيديو جديد', 'New video')}
      back={back}
      bottom={
        <Act look="main wide" disabled={!setting || !total} does={send}>
          {setting
            ? t(`ارفع ${minutes(part.to - part.from)} دقيقة`, `Upload ${minutes(part.to - part.from)}`)
            : t('اختار ماتش ولا تمرين الأول', 'Choose game or practice first')}
        </Act>
      }
    >
      <div className="video">
        <video
          ref={preview}
          aria-label={t('الفيديو اللي اخترته', 'The video you chose')}
          src={url}
          controls
          playsInline
          muted
          onLoadedMetadata={(e) => {
            const length = Math.round(e.currentTarget.duration * 1000);
            if (!Number.isFinite(length) || length < 1000 || !e.currentTarget.videoWidth) return e.currentTarget.dispatchEvent(new Event('error'));
            // The player also loads again after a try that didn't get through. The chosen part stays.
            if (!total) setPart({ from: 0, to: Math.min(length, room) });
            setTotal(length);
          }}
          onError={() => {
            setUrl(undefined);
            setFile(undefined);
            say(t('المتصفح مش قادر يقرا الفيديو ده. جرّب واحد تاني.', "The browser can't read this video. Try another one."));
          }}
        />
      </div>
      {total > 0 && (
        <>
          <Box title={t('الجزء اللي هيترفع', 'The part to upload')} end={<Tag>{minutes(part.to - part.from)}</Tag>}>
            {total > room && (
              <p>{t(`الفيديو أطول من المتاح. اختار أحسن ${minutes(room)} دقيقة فيه.`, `The video is longer than the time left. Choose the best ${minutes(room)}.`)}</p>
            )}
            {/* Time runs from left to right on every player. A handle is 28px wide. */}
            <div className="trim">
              <i style={{ left: `calc((100% - 28px) * ${part.from / total})`, right: `calc((100% - 28px) * ${1 - part.to / total})` }} />
              {slider('from', t('من', 'From'))}
              {slider('to', t('لحد', 'Until'))}
            </div>
            <div className="time spread" aria-hidden="true">
              <span>
                {t('من', 'From')} {minutes(part.from)}
              </span>
              <span>
                {t('لحد', 'Until')} {minutes(part.to)}
              </span>
            </div>
          </Box>
          <Box title={t('علّم اللحظات المهمة', 'Mark the important moments')}>
            <p>
              {t('شغّل الفيديو، ولما توصل للحظة دوس عليها. المدرب هيروحلها بدوسة.', 'Play the video and press when a moment comes. The coach jumps to it with one press.')}
            </p>
            <div className="wrap">
              {(Object.keys(moments) as Moment['kind'][]).map((kind) => (
                <button key={kind} type="button" className="btn small" disabled={marked.length >= 20} onClick={() => mark(kind)}>
                  <Icon name="plus" />
                  {moments[kind]}
                </button>
              ))}
            </div>
            {marked.map((m, i) => (
              <div key={i} className="row">
                <span className="grow">
                  {digits(i + 1)}. {moments[m.kind]} {minutes(m.at_ms)}
                </span>
                <button type="button" className="btn text bad" onClick={() => setMarked(marked.filter((x) => x !== m))}>
                  {t('شيل', 'Remove')}
                </button>
              </div>
            ))}
          </Box>
          <Box title={t('عن الفيديو', 'About the video')}>
            <Pick label={t('ماتش ولا تمرين؟', 'Game or practice?')} options={settings} value={setting} onChange={setSetting} />
            <Field
              label={t('رقم القميص ولونه', 'Shirt number and colour')}
              maxLength={60}
              placeholder={t('مثال: ٧ أزرق', 'Example: 7 blue')}
              value={jersey}
              onChange={setJersey}
            />
            <Field label={t('اتصوّر إمتى؟ (اختياري)', 'When was it filmed? (optional)')} type="date" max={wireDate(new Date())} value={recorded} onChange={setRecorded} />
          </Box>
        </>
      )}
      {picker(t('اختار فيديو تاني', 'Choose another video'), 'text')}
    </Page>
  );
}
