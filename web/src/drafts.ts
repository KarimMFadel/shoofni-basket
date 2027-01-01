/** Half-written forms, kept in this tab only, so going back or signing in again doesn't lose them. */
const prefix = 'draft:';

const pack = (value: unknown) => JSON.stringify(value, (_, v: unknown) => (v === undefined ? null : v));

export function readDraft<T extends object>(key: string, start: T): T | undefined {
  try {
    const kept = JSON.parse(sessionStorage.getItem(prefix + key) ?? 'null') as { start: string; now: Record<string, unknown> } | null;
    // What it was a change of has changed itself, so it no longer fits.
    if (kept?.start !== pack(start)) return undefined;
    return Object.fromEntries(Object.entries(kept.now).map(([k, v]) => [k, v ?? undefined])) as T;
  } catch {
    return undefined;
  }
}

export function eraseDraft(key: string) {
  try {
    sessionStorage.removeItem(prefix + key);
  } catch {
    // See keepDraft().
  }
}

export function keepDraft<T extends object>(key: string, start: T, now: T) {
  try {
    if (pack(now) === pack(start)) sessionStorage.removeItem(prefix + key);
    else sessionStorage.setItem(prefix + key, JSON.stringify({ start: pack(start), now: JSON.parse(pack(now)) as unknown }));
  } catch {
    // Storage may be off or full. The form still works, it is only not kept.
  }
}

/** How long a guardian's half-given answer is kept. */
export const answerLasts = 15 * 60_000;
function fresh(value: string | null) {
  try {
    return Date.now() - (JSON.parse(value ?? '') as { now: { at: number } }).now.at < answerLasts;
  } catch {
    return false;
  }
}

/** When nobody is signed in, a half-given answer goes at the first page after its time. */
export function eraseOldAnswer() {
  try {
    if (!fresh(sessionStorage.getItem(`${prefix}approve`))) eraseDraft('approve');
  } catch {
    // See keepDraft().
  }
}

/** Erases every draft, or those of everybody but one person. A guardian's answer to a link belongs to the link, not to who is signed in. */
export function eraseDrafts(butOf?: string) {
  try {
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith(prefix) && !(butOf && (key.startsWith(`${prefix}${butOf}:`) || (key === `${prefix}approve` && fresh(sessionStorage.getItem(key))))))
        sessionStorage.removeItem(key);
  } catch {
    // See keepDraft().
  }
}
