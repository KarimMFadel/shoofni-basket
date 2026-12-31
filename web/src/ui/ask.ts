import { useSyncExternalStore } from 'react';

/** One value outside React that a component can follow. */
export function store<T>(start: T) {
  let value = start;
  const listeners = new Set<() => void>();
  const follow = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return {
    get: () => value,
    set(next: T) {
      value = next;
      for (const listener of listeners) listener();
    },
    use: () => useSyncExternalStore(follow, () => value),
  };
}

export const toast = store('');
let hide: ReturnType<typeof setTimeout> | undefined;

/** Shows a short message for a moment. */
export function say(message: string) {
  clearTimeout(hide);
  toast.set(message);
  hide = setTimeout(() => toast.set(''), 6000);
}

export interface Question {
  title: string;
  body?: string;
  yes: string;
  /** Present when the answer is a few words, not only a yes. */
  text?: { hint: string; start?: string; needed?: boolean; max?: number };
  bad?: boolean;
}
export const question = store<(Question & { answer: (text: string | null) => void }) | null>(null);

/** Asks for a few words, or for a yes. Gives null when the person goes back. */
export const askText = (q: Question) =>
  new Promise<string | null>((resolve) => {
    question.get()?.answer(null);
    question.set({
      ...q,
      answer(text) {
        question.set(null);
        resolve(text);
      },
    });
  });

/** Asks before something that can't be taken back. */
export const sure = async (title: string, body: string, yes: string) => (await askText({ title, body, yes, bad: true })) !== null;
