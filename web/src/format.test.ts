import { describe, expect, test } from 'vitest';
import { ageOn, dayAndTime, digits, fromLocalTime, latinDigits, localTime, minutes, phoneToWire, remaining, safeNext, wireDate } from './format';

test('digits go both ways', () => {
  expect(digits('12:30')).toBe('١٢:٣٠');
  expect(latinDigits('٠١٩ ۴5')).toBe('019 45');
});

test('phones typed in the usual ways', () => {
  for (const typed of ['01900000005', '٠١٩٠٠٠٠٠٠٠٥', '019 0000-0005', '+201900000005', '00201900000005']) expect(phoneToWire(typed)).toBe('+201900000005');
  for (const typed of ['', '0190000000', 'abc', '1234567', '+966512345678']) expect(phoneToWire(typed)).toBeUndefined();
});

test('age changes on the birthday', () => {
  expect(ageOn('2011-05-30', new Date('2026-05-29T12:00Z'))).toBe(14);
  expect(ageOn('2011-05-30', new Date('2026-05-30T12:00Z'))).toBe(15);
});

test('times are those of Egypt, wherever the phone is', () => {
  const winter = new Date('2027-01-05T22:30Z'),
    summer = new Date('2027-07-05T15:07Z');
  expect(wireDate(winter)).toBe('2027-01-06');
  expect(localTime(summer)).toBe('2027-07-05T18:07');
  expect(dayAndTime('2027-01-09T16:00Z')).toContain('٦:٠٠');
  for (const typed of ['2027-01-09T18:00', '2027-07-09T18:00', '2027-01-01T00:15']) expect(localTime(fromLocalTime(typed))).toBe(typed);
  expect(fromLocalTime('2027-01-09T18:00').toISOString()).toBe('2027-01-09T16:00:00.000Z');
  expect(minutes(65_900)).toBe('١:٠٥');
});

test('a link leads only to this site', () => {
  for (const good of ['/players', '/needs/1?a=b#c', '/players/1/consent/show_profile?then=clip']) expect(safeNext(good)).toBe(good);
  for (const bad of [null, '', 'players', 'https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example', '/\n//evil.example', '/.//evil.example'])
    expect(safeNext(bad)).toBe('/');
});

describe('time left to answer', () => {
  const inHours = (h: number) => remaining(new Date(Date.now() + h * 3_600_000 + 1000).toISOString());
  test.each([
    [-1, 'وقت الرد خلص'],
    [0.5, 'باقي أقل من ساعة للرد'],
    [5, 'باقي ٥ ساعات للرد'],
    [2, 'باقي ساعتين للرد'],
    [20, 'باقي ٢٠ ساعة للرد'],
    [24, 'باقي يوم للرد'],
    [50, 'باقي يومين للرد'],
    [72, 'باقي ٣ أيام للرد'],
  ])('%d hours', (h, text) => expect(inHours(h)).toBe(text));
});
