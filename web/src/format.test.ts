import { describe, expect, test } from 'vitest';
import { ageOn, digits, latinDigits, localTime, minutes, phoneToWire, remaining, wireDate } from './format';

test('digits go both ways', () => {
  expect(digits('12:30')).toBe('١٢:٣٠');
  expect(latinDigits('٠١٩ ۴5')).toBe('019 45');
});

test('phones typed in the usual ways', () => {
  for (const typed of ['01900000005', '٠١٩٠٠٠٠٠٠٠٥', '019 0000-0005', '+201900000005', '00201900000005'])
    expect(phoneToWire(typed)).toBe('+201900000005');
  for (const typed of ['', '0190000000', 'abc', '1234567']) expect(phoneToWire(typed)).toBeUndefined();
});

test('age changes on the birthday', () => {
  expect(ageOn('2011-05-30', new Date(2026, 4, 29))).toBe(14);
  expect(ageOn('2011-05-30', new Date(2026, 4, 30))).toBe(15);
});

test('dates follow the clock of the person', () => {
  const t = new Date(2027, 0, 5, 18, 7);
  expect(wireDate(t)).toBe('2027-01-05');
  expect(localTime(t)).toBe('2027-01-05T18:07');
  expect(minutes(65_900)).toBe('١:٠٥');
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
