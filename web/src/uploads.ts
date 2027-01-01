/**
 * Sends clips to storage in small parts, and carries on after a lost connection
 * or a closed page. The server is the only one that knows which parts have
 * arrived: we ask it, send what is missing, and ask again. The clip itself waits
 * in this browser until it is sent, and is erased at sign-out.
 */
import { api, ApiError, type UploadPart } from './api';
import * as clips from './clips';
import { store } from './ui/store';

export interface UploadState {
  /** From 0 to 1. */
  progress: number;
  /** waiting: no connection, trying again. signed_out: goes on after the next sign-in. */
  problem?: 'waiting' | 'signed_out';
}

const states = store<Readonly<Record<string, UploadState>>>({});
const running = new Map<string, AbortController>();
const finished = new EventTarget();

function show(video: string, state: UploadState | undefined) {
  const { [video]: _, ...rest } = states.get();
  states.set(state ? { ...rest, [video]: state } : rest);
}

/** Resolves when it's worth trying again: after a while, or when the connection is back. */
const pause = (ms: number, stop: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      removeEventListener('online', done);
      stop.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    addEventListener('online', done);
    stop.addEventListener('abort', done);
  });

/** fetch can't tell how much was sent, so this uses the older way. */
function put(part: UploadPart, clip: Blob, sent: (bytes: number) => void, stop: AbortSignal) {
  return new Promise<boolean>((resolve) => {
    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    request.open('PUT', part.url);
    request.upload.onprogress = (e) => {
      sent(e.loaded);
      stalled();
    };
    // A dead line doesn't always report itself.
    let timer: ReturnType<typeof setTimeout>;
    const stalled = () => {
      clearTimeout(timer);
      timer = setTimeout(abort, 60_000);
    };
    request.onloadend = () => {
      clearTimeout(timer);
      stop.removeEventListener('abort', abort);
      resolve(request.status >= 200 && request.status < 300);
    };
    stop.addEventListener('abort', abort);
    stalled();
    request.send(clip.slice(part.offset, part.offset + part.size));
  });
}

/** One round: asks what is missing and sends it. True when the server has the whole clip. */
async function round(video: string, clip: Blob, moved: () => void, stop: AbortSignal) {
  const { missing } = await api.upload(video);
  const parts = [...(missing ?? [])];
  let arrived = clip.size - parts.reduce((sum, p) => sum + p.size, 0),
    failed = false;
  const moving = new Map<number, number>();
  const count = () => {
    const now = [...moving.values()].reduce((a, b) => a + b, arrived);
    if (!stop.aborted) show(video, { progress: Math.min(now / clip.size, 0.99) });
  };
  count();
  // Two at a time: enough to fill a phone line, little to repeat.
  await Promise.all(
    [0, 1].map(async () => {
      for (let part = parts.shift(); part && !failed && !stop.aborted; part = parts.shift()) {
        const { number, size } = part;
        const ok = await put(part, clip, (bytes) => (moving.set(number, bytes), count()), stop);
        moving.delete(number);
        if (ok) {
          arrived += size;
          moved();
        } else failed = true;
        count();
      }
    }),
  );
  if (failed || stop.aborted) return false;
  await api.completeVideo(video);
  return true;
}

/** Tries until the clip is sent, gone, or needs a new sign-in. */
async function send(video: string, clip: Blob, stop: AbortSignal): Promise<'sent' | 'gone' | 'signed_out' | 'stopped'> {
  for (let tries = 0; !stop.aborted; tries++) {
    try {
      if (await round(video, clip, () => (tries = 0), stop)) return 'sent';
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) return 'signed_out';
        if (error.status === 404) return 'gone'; // Deleted, or the consent was withdrawn.
        if (error.code === 'not_uploading') return 'sent'; // Finished earlier, and the answer got lost.
      }
    }
    if (stop.aborted) break;
    show(video, { progress: states.get()[video]?.progress ?? 0, problem: 'waiting' });
    await pause(Math.min(2 ** tries, 60) * 1000, stop);
  }
  return 'stopped';
}

/** Phones stop a page's work when the screen turns off, so keep it on meanwhile. */
let awake: WakeLockSentinel | undefined;
async function keepAwake() {
  if (!running.size) {
    await awake?.release().catch(() => {});
    awake = undefined;
  } else if (!document.hidden && (!awake || awake.released)) {
    awake = await navigator.wakeLock?.request('screen').catch(() => undefined);
    if (!running.size) await keepAwake();
  }
}

function run(video: string, clip: Blob) {
  if (running.has(video)) return;
  const control = new AbortController();
  running.set(video, control);
  show(video, { progress: 0 });
  const work = async () => {
    void keepAwake();
    const end = await send(video, clip, control.signal);
    if (running.get(video) === control) running.delete(video);
    void keepAwake();
    if (end === 'stopped') return;
    if (end === 'signed_out') return show(video, { progress: states.get()[video]?.progress ?? 0, problem: 'signed_out' });
    await clips.remove(video);
    show(video, undefined);
    finished.dispatchEvent(new Event('finished'));
  };
  // Another tab may be sending the same clip already.
  if (navigator.locks) {
    void navigator.locks.request(`clip-${video}`, { ifAvailable: true }, (lock) => {
      if (lock) return work();
      running.delete(video);
      show(video, undefined);
      return undefined;
    });
  } else void work();
}

export const uploads = {
  use: states.use,
  busy: () => running.size > 0,
  onFinished(then: () => void) {
    finished.addEventListener('finished', then);
    return () => finished.removeEventListener('finished', then);
  },

  /** Takes over the clip and starts sending it. False: it can't go on after the page is closed. */
  async start(user: string, video: string, clip: Blob) {
    const kept = await clips.keep({ user, video, clip });
    run(video, clip);
    return kept;
  },

  /** Picks up what isn't finished. Clips of somebody else who used this browser are erased. */
  async resume(user: string) {
    for (const c of await clips.all()) {
      if (c.user === user) run(c.video, c.clip);
      else await clips.remove(c.video);
    }
  },

  async cancel(video: string) {
    running.get(video)?.abort();
    running.delete(video);
    show(video, undefined);
    await clips.remove(video);
  },

  /** Only in this tab. What is kept stays. */
  stop() {
    for (const control of running.values()) control.abort();
    running.clear();
    states.set({});
  },

  async cancelAll() {
    uploads.stop();
    await clips.clear();
  },
};

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => void keepAwake());
  addEventListener('beforeunload', (event) => {
    if (running.size) event.preventDefault(); // The browser asks before closing the page.
  });
}
