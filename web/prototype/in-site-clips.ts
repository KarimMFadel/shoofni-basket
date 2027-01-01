/** In place of src/clips.ts: a clip chosen in the prototype stays in the page's memory. */
import type { Clip } from '../src/clips';

export const keep = (c: Clip) => Promise.resolve(!!site.clips.set(c.video, c.clip));
export const all = (): Promise<Clip[]> => Promise.resolve([]);
export const remove = (_: string) => Promise.resolve();
export const clear = () => Promise.resolve();
