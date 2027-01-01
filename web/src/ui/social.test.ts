import { expect, test } from 'vitest';
import { isWrong, nameIn } from './social';

test('a name or the link of an account gives the name', () => {
  for (const typed of ['nour.ball', '@nour.ball', ' https://www.instagram.com/nour.ball/?igsh=abc ', 'instagram.com/nour.ball'])
    expect(nameIn('instagram', typed)).toBe('nour.ball');
  expect(nameIn('tiktok', 'https://www.tiktok.com/@nour/video/12')).toBe('nour');
  expect(nameIn('youtube', 'https://youtube.com/@%D9%86%D9%88%D8%B1')).toBe('نور');
  expect(nameIn('facebook', 'https://www.facebook.com/profile.php?id=1000123')).toBe('1000123');
  expect(nameIn('x', 'https://twitter.com/nour')).toBe('nour');
});

test('a link to something else is asked again', () => {
  expect(isWrong('instagram', 'https://evil.example/nour')).toBe(true);
  expect(isWrong('instagram', 'https://instagram.com/p/abc')).toBe(true);
  expect(isWrong('youtube', 'https://youtube.com/channel/UC123')).toBe(true);
  expect(isWrong('facebook', 'profile.php')).toBe(true);
  expect(isWrong('x', 'نور')).toBe(true);
  expect(isWrong('x', '')).toBe(false);
});
