/**
 * Arabic or English. Arabic is the default. A change loads the page again, so
 * the rest of the site can treat the language as fixed. main.tsx loads this
 * first, before anything is drawn.
 */
export type Lang = 'ar' | 'en';

function saved(): Lang {
  try {
    return localStorage.getItem('lang') === 'en' ? 'en' : 'ar';
  } catch {
    return 'ar'; // Storage may be off.
  }
}

export const lang = saved();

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

if (typeof document !== 'undefined') Object.assign(document.documentElement, { lang, dir: t('rtl', 'ltr') });
