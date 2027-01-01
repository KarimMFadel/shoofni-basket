import { t } from '../lang';
import { store } from './store';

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

/** Words on this page that are kept nowhere, so leaving loses them. */
export const unsaved = { here: false };
/** Asks before those words are lost. */
export async function mayLeave() {
  if (!unsaved.here) return true;
  const yes = await sure(t('تخرج من غير حفظ؟', 'Leave without saving?'), t('اللي كتبته هنا هيضيع.', 'What you wrote here will be lost.'), t('اخرج', 'Leave'));
  if (yes) unsaved.here = false;
  return yes;
}
