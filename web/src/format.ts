/** Digits the way they are written in Egypt. */
export const ar = (value: string | number) => String(value).replace(/[0-9]/g, (d) => String.fromCharCode(+d + 0x0660));

/** Turns ٠١٢ typed on an Arabic keyboard into 012. */
export const latinDigits = (value: string) =>
  value.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) - (d.charCodeAt(0) >= 0x06f0 ? 0x06f0 : 0x0660)));

const words = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('ar-EG', options);
  return (time: string | number | Date) => format.format(new Date(time));
};
const dayOnly = words({ weekday: 'long', day: 'numeric', month: 'long' });
const clock = words({ hour: 'numeric', minute: '2-digit' });
export const dayAndTime = (time: string) => `${dayOnly(time)}، ${clock(time)}`;
export const shortDate = words({ day: 'numeric', month: 'long', year: 'numeric' });

/** A date without a time, such as 2011-05-30, is the same day everywhere. */
export const wireDay = (date: string) => shortDate(`${date}T00:00`);

const two = (n: number) => String(n).padStart(2, '0');
/** 2011-05-30, by the person's own clock. */
export const wireDate = (t: Date) => `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())}`;
/** What <input type="datetime-local"> holds. */
export const localTime = (t: Date) => `${wireDate(t)}T${two(t.getHours())}:${two(t.getMinutes())}`;

export function addMonths(t: Date, months: number) {
  const next = new Date(t);
  next.setMonth(next.getMonth() + months);
  return next;
}

export const height = (cm: number | null | undefined) => (cm == null ? 'مش معروف' : `${ar(cm)} سم`);
export const years = (n: number) => `${ar(n)} ${n >= 3 && n <= 10 ? 'سنين' : 'سنة'}`;

/** 65000 becomes ١:٠٥ */
export function minutes(ms: number) {
  const seconds = Math.floor(Math.max(ms, 0) / 1000);
  return ar(`${Math.floor(seconds / 60)}:${two(seconds % 60)}`);
}

export function remaining(until: string) {
  const hours = (Date.parse(until) - Date.now()) / 3_600_000;
  if (hours < 0) return 'وقت الرد خلص';
  if (hours >= 72) {
    const n = Math.floor(hours / 24);
    return `باقي ${ar(n)} ${n <= 10 ? 'أيام' : 'يوم'} للرد`;
  }
  if (hours >= 48) return 'باقي يومين للرد';
  if (hours >= 24) return 'باقي يوم للرد';
  if (hours >= 11) return `باقي ${ar(Math.floor(hours))} ساعة للرد`;
  if (hours >= 3) return `باقي ${ar(Math.floor(hours))} ساعات للرد`;
  if (hours >= 2) return 'باقي ساعتين للرد';
  if (hours >= 1) return 'باقي ساعة للرد';
  return 'باقي أقل من ساعة للرد';
}

export function ageOn(birth: string, day = new Date()) {
  const [y = 0, m = 0, d = 0] = birth.split('-').map(Number);
  const month = day.getMonth() + 1;
  return day.getFullYear() - y - (month > m || (month === m && day.getDate() >= d) ? 0 : 1);
}

/** 01012345678 becomes +201012345678. Undefined when it can't be a phone. */
export function phoneToWire(typed: string) {
  let p = latinDigits(typed).replace(/[\s()-]/g, '');
  if (p.startsWith('00')) p = `+${p.slice(2)}`;
  if (/^01[0-9]{9}$/.test(p)) p = `+2${p}`;
  return /^\+[1-9][0-9]{7,14}$/.test(p) ? p : undefined;
}

/** Only addresses of this site, so a link can't send anyone elsewhere after signing in. */
export const safeNext = (next: string | null) => (next && /^\/(?![/\\])/.test(next) ? next : '/');
