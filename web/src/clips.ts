/** Clips on their way, kept in this browser so that closing the page doesn't lose them. */
export interface Clip {
  video: string;
  user: string;
  clip: Blob;
}

const done = <T,>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function open(mode: IDBTransactionMode) {
  const request = indexedDB.open('clips', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('clips', { keyPath: 'video' });
  const db = await done(request);
  const tx = db.transaction('clips', mode);
  const ended = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  }).finally(() => db.close());
  ended.catch(() => {}); // Whoever needs it awaits it.
  return { clips: tx.objectStore('clips'), ended };
}

/** False when the browser has no room or doesn't allow it, as in private windows. */
export async function keep(clip: Clip) {
  try {
    const { clips, ended } = await open('readwrite');
    clips.put(clip);
    await ended;
    return true;
  } catch {
    return false;
  }
}

export async function all(): Promise<Clip[]> {
  try {
    return await done((await open('readonly')).clips.getAll());
  } catch {
    return [];
  }
}

async function change(work: (clips: IDBObjectStore) => void) {
  try {
    const { clips, ended } = await open('readwrite');
    work(clips);
    await ended;
  } catch {
    // Nothing could be kept, so there is nothing to erase.
  }
}
export const remove = (video: string) => change((clips) => clips.delete(video));
export const clear = () => change((clips) => clips.clear());
