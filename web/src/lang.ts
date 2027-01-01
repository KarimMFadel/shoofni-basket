/**
 * Arabic or English. Arabic is the default. A change loads the page again, so
 * the rest of the site can treat the language as fixed. main.tsx loads this
 * first, before anything is drawn.
 */
export type Lang = 'ar' | 'en';

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // Storage may be off. The site then stays in Arabic.
  }
}

/** The app opens our pages in its own language, with ?lang= in the address. It is kept as a visitor's choice would be, and leaves the address. */
function fromAddress() {
  if (typeof location === 'undefined') return;
  const here = new URL(location.href),
    wanted = here.searchParams.get('lang');
  if (wanted !== 'ar' && wanted !== 'en') return;
  here.searchParams.delete('lang');
  history.replaceState(history.state, '', here);
  try {
    localStorage.setItem('lang', wanted);
  } catch {
    // See read().
  }
  return wanted;
}

const asked = fromAddress();
export const lang: Lang = asked ?? (read('lang') === 'en' ? 'en' : 'ar');

/** The same words in both languages, side by side, so neither can be forgotten. */
export const t = <const A, const E>(arabic: A, english: E): A | E => (lang === 'ar' ? arabic : english);

export function setLang(next: Lang) {
  if (next === lang) return;
  try {
    localStorage.setItem('lang', next);
  } catch {
    return; // Nothing would remember it after loading again.
  }
  location.reload();
}

/** A visitor's choice. It goes to their account at the next sign-in. */
export function chooseBeforeSignIn(next: Lang) {
  try {
    localStorage.setItem('lang-chosen', next);
  } catch {
    // See read().
  }
  setLang(next);
}

let followed: string | undefined;
/** Once for each person who signs in here: their own language, unless they have just chosen another. */
export function followAccount(me: { id: string; language?: Lang }, save: (language: Lang) => Promise<unknown>) {
  if (followed === me.id) return;
  followed = me.id;
  const chosen = !!read('lang-chosen');
  if (chosen || !me.language) {
    save(lang).then(
      () => chosen && localStorage.removeItem('lang-chosen'),
      () => {}, // Tried again when the site opens next.
    );
  } else if (!asked) setLang(me.language); // A page opened from the app stays in the app's language until it loads again.
}

if (typeof document !== 'undefined') Object.assign(document.documentElement, { lang: t('ar-EG', 'en'), dir: t('rtl', 'ltr') });
