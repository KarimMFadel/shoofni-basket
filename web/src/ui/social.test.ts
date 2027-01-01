import { expect, test } from 'vitest';
import { isWrong, nameIn } from './social';

test('a name or the link of an account gives the name', () => {
  for (const typed of ['nour.ball', '@nour.ball', ' https://www.instagram.com/nour.ball/?igsh=abc ', 'instagram.com/nour.ball'])
    expect(nameIn('instagram', typed)).toBe('nour.ball');
  expect(nameIn('tiktok', 'https://www.tiktok.com/@nour/video/12')).toBe('nour');
  expect(nameIn('youtube', 'https://youtube.com/@%D9%86%D9%88%D8%B1')).toBe('نور');
  expect(nameIn('facebook', 'https://www.facebook.com/profile.php?id=1000123')).toBe('1000123');
  expect(nameIn('facebook', 'https://www.facebook.com/people/Nour-Adel/61550001/')).toBe('61550001');
  expect(nameIn('x', 'https://twitter.com/nour')).toBe('nour');
});

test('a link to something else is asked again', () => {
  expect(isWrong('instagram', 'https://evil.example/nour')).toBe(true);
  expect(isWrong('instagram', 'https://instagram.com/p/abc')).toBe(true);
  expect(isWrong('youtube', 'https://youtube.com/channel/UC123')).toBe(true);
  expect(isWrong('facebook', 'profile.php')).toBe(true);
  for (const [site, link] of [
    ['tiktok', 'https://vm.tiktok.com/ZMhKqW8xB/'],
    ['tiktok', 'https://www.tiktok.com/t/ZMhKqW8xB'],
    ['facebook', 'https://www.facebook.com/share/1AbCdEf/'],
    ['facebook', 'https://www.facebook.com/photo?fbid=1'],
    ['youtube', 'https://youtube.com/playlist?list=1'],
    ['instagram', 'instagram.com'],
    ['x', 'https://x.com/home'],
  ] as const)
    expect(isWrong(site, link), link).toBe(true);
  expect(isWrong('x', 'نور')).toBe(true);
  expect(isWrong('x', '')).toBe(false);
});
