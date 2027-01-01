import { lang, t } from './lang';

/** Digits the way they are written in Egypt, or as they are in English. */
export const digits = (value: string | number) => (lang === 'en' ? String(value) : String(value).replace(/[0-9]/g, (d) => String.fromCharCode(+d + 0x0660)));
/** Between the parts of a line. */
export const comma = t('، ', ', ');

/** Turns ٠١٢ typed on an Arabic keyboard into 012. */
export const latinDigits = (value: string) => value.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) - (d.charCodeAt(0) >= 0x06f0 ? 0x06f0 : 0x0660)));

/** Tryouts are in Egypt, so every time is Egypt's, wherever the phone is and whatever its clock is set to. */
const timeZone = 'Africa/Cairo';
const words = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat(t('ar-EG', 'en-GB'), { ...options, timeZone });
  return (time: string | number | Date) => format.format(new Date(time));
};
const dayOnly = words({ weekday: 'long', day: 'numeric', month: 'long' });
const clock = words({ hour: 'numeric', minute: '2-digit', hour12: true });
export const dayAndTime = (time: string) => `${dayOnly(time)}${comma}${clock(time)}`;
export const shortDate = words({ day: 'numeric', month: 'long', year: 'numeric' });
const month = words({ month: 'long', year: 'numeric' });

/** A date without a time, such as 2011-05-30, is the same day everywhere. */
export const wireDay = (date: string) => shortDate(`${date}T12:00Z`);
/** Only the month, for the height, which nobody checked. */
export const wireMonth = (date: string) => month(`${date}T12:00Z`);

const two = (n: number) => String(n).padStart(2, '0');
const cairo = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone });
/** What <input type="datetime-local"> holds: 2027-01-09T18:00, in Egypt. */
export const localTime = (t: Date) => cairo.format(t).replace(' ', 'T');
/** 2011-05-30, the day in Egypt. */
export const wireDate = (t: Date) => localTime(t).slice(0, 10);
/** The moment that <input type="datetime-local"> means in Egypt. */
export function fromLocalTime(typed: string) {
  const asked = Date.parse(`${typed}Z`);
  const ahead = (at: number) => Date.parse(`${localTime(new Date(at))}Z`) - at;
  return new Date(asked - ahead(asked - ahead(asked)));
}

export function addMonths(t: Date, months: number) {
  const next = new Date(t);
  next.setMonth(next.getMonth() + months);
  return next;
}

export const height = (cm: number | null | undefined) => (cm == null ? t('مش معروف', 'Not known') : `${digits(cm)} ${t('سم', 'cm')}`);
/** In the future, or longer ago than anyone has lived: a typing mistake. There is no other limit on age. */
export const notABirthday = (date: string) => {
  const age = ageOn(date);
  return date > wireDate(new Date()) || !(age >= 0) || date < wireDate(addMonths(new Date(), -1200));
};
export const weight = (kg: number) => `${digits(kg)} ${t('كجم', 'kg')}`;
export const years = (n: number) => t(`${digits(n)} ${n >= 3 && n <= 10 ? 'سنين' : 'سنة'}`, `${n} years old`);

/** 65000 becomes ١:٠٥ */
export function minutes(ms: number) {
  const seconds = Math.floor(Math.max(ms, 0) / 1000);
  return digits(`${Math.floor(seconds / 60)}:${two(seconds % 60)}`);
}

export function remaining(until: string) {
  const hours = (Date.parse(until) - Date.now()) / 3_600_000;
  if (hours < 0) return t('وقت الرد خلص', 'The time to answer has passed');
  const h = Math.floor(hours),
    d = Math.floor(hours / 24);
  if (lang === 'en') return `${d >= 2 ? `${d} days` : d ? '1 day' : h > 1 ? `${h} hours` : h ? '1 hour' : 'Less than an hour'} left to answer`;
  if (hours >= 72) return `باقي ${digits(d)} ${d <= 10 ? 'أيام' : 'يوم'} للرد`;
  if (hours >= 48) return 'باقي يومين للرد';
  if (hours >= 24) return 'باقي يوم للرد';
  if (hours >= 11) return `باقي ${digits(h)} ساعة للرد`;
  if (hours >= 3) return `باقي ${digits(h)} ساعات للرد`;
  if (hours >= 2) return 'باقي ساعتين للرد';
  if (hours >= 1) return 'باقي ساعة للرد';
  return 'باقي أقل من ساعة للرد';
}

export function ageOn(birth: string, day = new Date()) {
  const [y = 0, m = 0, d = 0] = birth.split('-').map(Number);
  const [year = 0, month = 0, date = 0] = wireDate(day).split('-').map(Number);
  return year - y - (month > m || (month === m && date >= d) ? 0 : 1);
}

/** 01012345678 becomes +201012345678. Undefined when it can't be a phone. */
export function phoneToWire(typed: string) {
  let p = latinDigits(typed).replace(/[\s()-]/g, '');
  if (p.startsWith('00')) p = `+${p.slice(2)}`;
  if (/^01[0-9]{9}$/.test(p)) p = `+2${p}`;
  return /^\+201[0-9]{9}$/.test(p) ? p : undefined; // Only Egyptian mobiles, as on the server.
}

/** Only addresses of this site, so a link can't send anyone elsewhere after signing in. */
export function safeNext(next: string | null) {
  const here = 'https://here.invalid';
  // The browser's own rules, because it drops some characters and turns \ into /.
  try {
    const url = new URL(next?.startsWith('/') ? next : '/', here);
    if (url.origin === here && !url.pathname.startsWith('//')) return url.pathname + url.search + url.hash;
  } catch {
    // Not an address at all.
  }
  return '/';
}
