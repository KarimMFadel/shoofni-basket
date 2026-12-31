import { useEffect, useRef, useState } from 'react';
import { api, type Video } from '../api';
import { minutes, wireDay } from '../format';
import { errorText, moments, settings } from '../words';

/**
 * Links from the server stop working after a few minutes, so this asks for a new
 * one when playing breaks, and goes on from the same second.
 */
export function Watch({ video }: { video: Omit<Video, '$schema'> }) {
  const player = useRef<HTMLVideoElement>(null);
  const [quality, setQuality] = useState<'480' | '720'>('480');
  const [link, setLink] = useState<string>(), [problem, setProblem] = useState(''), [turn, setTurn] = useState(0);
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
  function broke() {
    mark(true);
    if (from.current.breaks++ < 3) setTurn((n) => n + 1);
    else setProblem('الفيديو مش راضي يشتغل');
  }
  function goTo(ms: number) {
    const p = player.current;
    if (!p) return;
    p.currentTime = ms / 1000;
    void p.play().catch(() => {});
  }

  return (
    <div className="stack">
      {problem ? (
        <div className="empty">
          <p>{problem}</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              from.current.breaks = 0;
              setTurn((n) => n + 1);
            }}
          >
            جرّب تاني
          </button>
        </div>
      ) : (
        <video
          ref={player}
          className="video"
          src={link}
          controls
          playsInline
          preload="metadata"
          controlsList="nodownload"
          onError={broke}
          onLoadedMetadata={(e) => {
            e.currentTarget.currentTime = from.current.at;
            if (from.current.playing) void e.currentTarget.play().catch(() => {});
          }}
        />
      )}
      {!!video.moments?.length && (
        <div className="wrap">
          {video.moments.map((m, i) => (
            <button key={i} type="button" className="btn" disabled={!link || !!problem} onClick={() => goTo(m.at_ms)}>
              {moments[m.kind]} {minutes(m.at_ms)}
            </button>
          ))}
        </div>
      )}
      <div className="row">
        <p className="grow quiet">
          {[
            (settings as Record<string, string>)[video.setting],
            minutes(video.duration_ms),
            video.recorded_on && wireDay(video.recorded_on),
            video.jersey && `القميص: ${video.jersey}`,
          ]
            .filter(Boolean)
            .join('، ')}
        </p>
        <button
          type="button"
          className="btn text"
          onClick={() => {
            mark();
            setQuality(quality === '480' ? '720' : '480');
          }}
        >
          {quality === '480' ? 'أوضح' : 'وفّر النت'}
        </button>
      </div>
    </div>
  );
}
