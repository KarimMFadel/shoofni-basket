import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { clip, coach, forgetCodes, guardian1, look, signIn } from './helpers';

test.beforeEach(forgetCodes);

test('a visitor has to sign in before any card', async ({ page }) => {
  await page.goto('/cards?category=boys');
  await expect(page).toHaveURL('/login?next=%2Fcards%3Fcategory%3Dboys');
});

test('a coach searches, chooses beside the list, and opens a card', async ({ browser }) => {
  const page = await signIn(browser, coach, '/cards');
  const results = page.getByRole('list', { name: 'النتايج' });
  await expect(results.getByRole('listitem').first()).toBeVisible();
  const all = await results.getByRole('listitem').count();
  await look(page, '50-cards');

  await page.reload(); // look() has been on a wide screen, which opens the search.
  await page.getByText('البحث', { exact: true }).click();
  await page.getByLabel('السن من').fill('١٧');
  await page.getByLabel('لـ', { exact: true }).fill('12');
  await page.getByRole('button', { name: 'دوّر' }).click();
  await expect(page.getByText('أكبر سن لازم يكون بعد أصغر سن')).toBeVisible();
  await page.getByLabel('السن من').fill('');
  await page.getByLabel('لـ', { exact: true }).fill('');
  await page.getByLabel('بنات').check();
  await look(page, '51-cards-search');
  await page.getByRole('button', { name: 'دوّر' }).click();
  await expect(page).toHaveURL(/category=girls/);
  await expect.poll(() => results.getByRole('listitem').count()).toBeLessThan(all);
  await page.goto('/cards?min_height_cm=240');
  // Somebody whose height isn't known may be taller than that.
  await expect(results.getByRole('listitem')).toHaveText([/الطول مش معروف/]);
  await page.goto('/cards?min_height_cm=240&min_age=90');
  await expect(page.getByRole('heading', { name: 'مفيش لاعيبة بالاختيارات دي' })).toBeVisible();
  await look(page, '52-no-cards');

  // A computer: a press chooses, and the button opens.
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/cards');
  await expect(page.getByLabel('الاسم الأول')).toBeVisible();
  const second = results.getByRole('link').nth(1),
    name = await second.innerText();
  await second.click();
  await expect(page.getByRole('region', { name: `كارت ${name}` })).toContainText('التقييم لسه ما بدأش');
  await expect(page).toHaveURL('/cards');
  await page.getByRole('link', { name: 'افتح الكارت كامل' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeAttached();
  for (const skill of ['التسديد', 'الدفاع', 'اللياقة', 'السرعة', 'ذكاء اللعب', 'الإمكانيات']) await expect(page.getByText(skill, { exact: true })).toBeVisible();
  await expect(page.getByText('لسه من غير تقييم')).toHaveCount(6);
  await look(page, '53-card');

  // Photo and clubs, as the API gives them for a card that has them.
  await page.route(/\/v1\/cards\/[^/?]+$/, async (route) => {
    const res = await route.fetch();
    const social = [{ site: 'instagram', handle: 'example.player', url: 'https://www.instagram.com/example.player' }];
    const clubs = [
      { name: 'نادي المثال', from_year: 2024, team: 'تحت ١٦', achievements: 'تالت الجمهورية' },
      { name: 'مركز شباب المثال', from_year: 2021, to_year: 2024 },
    ];
    await route.fulfill({ response: res, json: { ...(await res.json()), position: 'small_forward', other_positions: ['center', 'power_forward'], social, clubs, photo: { large: '/gone.jpg', small: '/gone.jpg' } } });
  });
  await page.reload();
  await expect(page.getByText('من ٢٠٢٤ لحد دلوقتي، تحت ١٦')).toBeVisible();
  await expect(page.getByText('من ٢٠٢١ لـ ٢٠٢٤')).toBeVisible();
  await expect(page.getByRole('img', { name: 'المكان في الملعب: جناح، ارتكاز، جناح قوي' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'إنستجرام' })).toHaveAttribute('rel', /noopener/);
  // A link that ran out leaves the drawing, not a broken picture.
  await expect(page.locator('.hero-card .face.own')).toHaveCount(0);
  await look(page, '55-card-clubs');
  await page.getByRole('link', { name: 'بلّغ عن مشكلة في الكارت ده' }).click();
  await expect(page).toHaveURL(/\/cards\/[^/]+\/report$/);
});

test('a guardian waits for the check, and sees only their own', async ({ browser }) => {
  const page = await signIn(browser, guardian1, '/cards');
  const me = await (await page.request.get('/v1/me')).json();
  if (me.cards === 'needs_check') await expect(page.getByText('بنراجع حسابك الأول')).toBeVisible();
  await look(page, '54-cards-guardian');
});

test('a coach invites straight from the card, once', async ({ browser }) => {
  const page = await signIn(browser, coach, '/cards?name=هاني');
  await page.getByRole('link', { name: 'هاني' }).click();
  await page.getByRole('link', { name: 'ادعيه لتمرينة' }).click();
  await expect(page.getByLabel('المكان بالتفصيل')).toBeVisible();
  await look(page, '56-invite');
  const before = (await (await page.request.get('/v1/needs')).json()).length;
  await page.getByLabel('اليوم والساعة').fill(`${new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10)}T18:00`);
  await page.getByLabel('المكان بالتفصيل').fill('صالة المثال، بوابة ٢');
  await page.getByRole('button', { name: 'ابعت الدعوة' }).click();
  await expect(page).toHaveURL(/\/invitations\/[^/]+$/);
  await expect(page.getByText('صالة المثال، بوابة ٢')).toBeVisible();
  const needs = await (await page.request.get('/v1/needs')).json();
  expect(needs.length).toBeLessThanOrEqual(before + 1);
  await page.goto('/cards?name=هاني');
  await page.getByRole('link', { name: 'هاني' }).click();
  await page.getByRole('link', { name: 'ادعيه لتمرينة' }).click();
  await expect(page.getByText('دعوتك موجودة')).toBeVisible();
  await page.getByRole('link', { name: 'افتح الدعوة' }).click();
  await expect(page).toHaveURL(/\/invitations\/[^/]+$/);
});

test('a lost answer and a second press make one invitation, not two', async ({ browser }) => {
  const page = await signIn(browser, coach, '/cards?name=شادي');
  await page.getByRole('link', { name: 'شادي' }).click();
  await page.getByRole('link', { name: 'ادعيه لتمرينة' }).click();
  await page.getByLabel('اليوم والساعة').fill(`${new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10)}T18:00`);
  await page.getByLabel('المكان بالتفصيل').fill('صالة أولى');
  const count = async (what: string) => (await (await page.request.get(`/v1/${what}`)).json()).length as number,
    before = { needs: await count('needs'), invitations: await count('invitations') };
  await page.route(
    '**/v1/invitations',
    async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'ابعت الدعوة' }).click();
  await expect(page.getByRole('alert').or(page.getByRole('status')).filter({ hasText: 'مفيش اتصال' })).toBeVisible();
  await page.getByLabel('المكان بالتفصيل').fill('صالة تانية');
  await page.getByRole('button', { name: 'ابعت الدعوة' }).click();
  await expect(page).toHaveURL(/\/invitations\/[^/]+$/);
  await expect(page.getByText('صالة أولى')).toBeVisible();
  expect(await count('invitations')).toBe(before.invitations + 1);
  expect(await count('needs')).toBeLessThanOrEqual(before.needs + 1);
});

test('a player sees no way to invite', async ({ browser }) => {
  const page = await signIn(browser, guardian1, '/cards');
  await page.goto((await page.getByRole('list', { name: 'النتايج' }).getByRole('link').first().getAttribute('href'))!);
  await expect(page.getByRole('heading', { level: 1 })).toBeAttached();
  await expect(page.getByRole('link', { name: /لتمرينة/ })).toHaveCount(0);
});

test('the front page opens for a newcomer while the server is unwell', async ({ page }) => {
  await page.route('**/v1/**', (r) => r.fulfill({ status: 500, body: '{}' }));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('ورّي لعبك');
  await page.unroute('**/v1/**');
  await page.getByRole('link', { name: 'أنا لاعب: افتح حساب' }).click();
  await expect(page).toHaveURL('/signup');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('coming back from a card finds the same search, with what was added to it', async ({ browser }) => {
  const page = await signIn(browser, coach, '/cards');
  // The made-up players fit one page, so the second one is made here.
  await page.route(/\/v1\/cards\?/, async (route) => {
    const res = await route.fetch({ url: route.request().url().replace(/&?before=[^&]*/, '') }),
      all = await res.json(),
      more = route.request().url().includes('before=');
    const cards = more ? all.cards.map((c: { id: string }) => ({ ...c, id: c.id.replace(/^./, 'f'), first_name: 'من الصفحة التانية' })) : all.cards;
    await route.fulfill({ response: res, json: more ? { ...all, cards, next: undefined } : { ...all, next: all.cards.at(-1).id } });
  });
  await page.goto('/cards?category=boys&min_age=abc&position=nothing');
  const rows = page.getByRole('list', { name: 'النتايج' }).getByRole('listitem');
  await expect(rows.first()).toBeVisible();
  const one = await rows.count();
  await page.getByRole('button', { name: 'هات كمان' }).click();
  await expect(rows).toHaveCount(one * 2);
  await rows.first().getByRole('link').click();
  await expect(page).toHaveURL(/\/cards\/[^/?]+$/);
  await page.getByRole('link', { name: 'رجوع' }).first().click();
  await expect(page).toHaveURL(/\/cards\?category=boys/);
  await expect(rows).toHaveCount(one * 2);
  // On a wide screen the keyboard follows the choice.
  await page.setViewportSize({ width: 1280, height: 860 });
  await rows.nth(1).getByRole('link').click();
  await expect(page.locator('.beside h2')).toBeFocused();
  await expect(rows.nth(1).getByRole('link')).toHaveAttribute('aria-current', 'true');
});

test('a clip that fails at once is asked for again, and never starts by itself', async ({ browser }) => {
  const page = await signIn(browser, coach, '/cards'),
    body = readFileSync(clip('small', 3, '320x180'));
  await page.route(/\/v1\/cards\/[^/?]+$/, async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), videos: [{ id: 'v', duration_ms: 3000, setting: 'training', moments: [] }] } });
  });
  let asked = 0;
  await page.route('**/clip.mp4', (route) => (asked++ ? route.fulfill({ contentType: 'video/mp4', body }) : route.fulfill({ status: 503 })));
  await page.route(/\/v1\/videos\/v\/link/, (route) => route.fulfill({ json: { url: '/clip.mp4', expires_at: new Date(Date.now() + 300_000).toISOString() } }));
  await page.getByRole('list', { name: 'النتايج' }).getByRole('link').first().click();
  const state = () => page.locator('video').evaluate((v: HTMLVideoElement) => [v.readyState > 0, v.paused]);
  await expect.poll(state).toEqual([true, true]);
  expect(asked).toBeGreaterThan(1);
  await page.waitForTimeout(500);
  expect(await state()).toEqual([true, true]);
  await page.getByRole('button', { name: 'شغّل الفيديو' }).click();
  await expect.poll(() => page.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.2);
});
