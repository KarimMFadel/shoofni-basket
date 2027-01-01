import { useEffect, useRef, useState } from 'react';
import { api, type Video } from '../api';
import { minutes, wireDay } from '../format';
import { t } from '../lang';
import { Icon } from './icon';
import { errorText, moments, settings } from '../words';

/**
 * Links from the server stop working after a few minutes, so this asks for a new
 * one when playing breaks, and goes on from the same second.
 */
export function Watch({ video }: { video: Pick<Video, 'id' | 'duration_ms' | 'setting' | 'moments'> & Partial<Pick<Video, 'recorded_on' | 'jersey'>> }) {
  const player = useRef<HTMLVideoElement>(null);
  const [quality, setQuality] = useState<'480' | '720'>('480');
  const [link, setLink] = useState<string>(),
    [problem, setProblem] = useState(''),
    [turn, setTurn] = useState(0);
  const [started, setStarted] = useState(false);
  const from = useRef({ at: 0, playing: false, breaks: 0 });

  useEffect(() => {
    let here = true;
    setProblem('');
    api.watchLink(video.id, quality).then(
      (url) => here && setLink(url),
      (error) => here && setProblem(errorText(error)),
    );
    return () => void (here = false);
  }, [video.id, quality, turn]);

  /** Keeps the place, for the next link. */
  function mark(playing = !player.current?.paused) {
    from.current.at = player.current?.currentTime || from.current.at;
    from.current.playing = playing;
  }
  /** Two links signed in the same second are the same text, which would load nothing again. So the old one goes first. */
  function again() {
    setLink(undefined);
    setTurn((n) => n + 1);
  }
  function broke() {
    mark(started); // Never by itself, before the person has pressed play.
    if (from.current.breaks++ < 3) again();
    else setProblem(t('الفيديو مش راضي يشتغل', "The video won't play"));
  }
  function start() {
    setStarted(true);
    void player.current?.play().catch(() => {});
  }
  function goTo(ms: number) {
    const p = player.current;
    if (!p) return;
    p.currentTime = ms / 1000;
    start();
  }

  return (
    <div className="stack">
      {problem ? (
        <div className="box empty">
          <p>{problem}</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              from.current.breaks = 0;
              again();
            }}
          >
            {t('جرّب تاني', 'Try again')}
          </button>
        </div>
      ) : (
        <div className="video">
          <video
            ref={player}
            src={link}
            controls={started}
            aria-label={t('الفيديو', 'Video')}
            playsInline
            preload="metadata"
            controlsList="nodownload"
            onError={broke}
            onLoadedMetadata={(e) => {
              e.currentTarget.currentTime = from.current.at || 0.01; // Safari shows no picture before the first move.
              if (from.current.playing) void e.currentTarget.play().catch(() => {});
            }}
          />
          {!started && (
            <button type="button" className="start" aria-label={t('شغّل الفيديو', 'Play the video')} disabled={!link} onClick={start}>
              <Icon name="play" />
            </button>
          )}
        </div>
      )}
      {!!video.moments?.length && (
        <>
          <div className="time" aria-hidden="true">
            <span>{minutes(0)}</span>
            <div>
              {video.moments.map((m, i) => (
                <i key={i} style={{ left: `${Math.min(100, (m.at_ms / video.duration_ms) * 100)}%` }} />
              ))}
            </div>
            <span>{minutes(video.duration_ms)}</span>
          </div>
          <div className="wrap moments">
            {video.moments.map((m, i) => (
              <button key={i} type="button" className="btn" disabled={!link || !!problem} onClick={() => goTo(m.at_ms)}>
                <Icon name="play" />
                <span>
                  {moments[m.kind]} <b>{minutes(m.at_ms)}</b>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      <div className="row">
        <p className="grow quiet">
          {[
            (settings as Record<string, string>)[video.setting],
            minutes(video.duration_ms),
            video.recorded_on && wireDay(video.recorded_on),
            video.jersey && t(`القميص: ${video.jersey}`, `Shirt: ${video.jersey}`),
          ]
            .filter(Boolean)
            .join(t('، ', ', '))}
        </p>
        <button
          type="button"
          className="btn text"
          onClick={() => {
            mark();
            setQuality(quality === '480' ? '720' : '480');
          }}
        >
          {quality === '480' ? t('أوضح', 'Sharper') : t('وفّر النت', 'Save data')}
        </button>
      </div>
    </div>
  );
}
