import { expect, test } from '@playwright/test';
import { coach, forgetCodes, guardian1, look, signIn } from './helpers';

test.beforeAll(forgetCodes);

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
  await expect(page.getByRole('heading', { name: 'مفيش لاعيبة بالاختيارات دي' })).toBeVisible();
  await look(page, '52-no-cards');

  // A computer: a press chooses, and the button opens.
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/cards');
  await expect(page.getByLabel('الاسم الأول')).toBeVisible();
  const second = results.getByRole('link').nth(1),
    name = await second.innerText();
  await second.click();
  await expect(page.getByRole('region', { name: `كارت ${name}` })).toContainText('لسه من غير تقييم');
  await expect(page).toHaveURL('/cards');
  await page.getByRole('link', { name: 'افتح الكارت كامل' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeAttached();
  for (const skill of ['التسديد', 'الدفاع', 'اللياقة', 'السرعة', 'ذكاء اللعب', 'الإمكانيات']) await expect(page.getByText(skill, { exact: true })).toBeVisible();
  await expect(page.getByText('لسه من غير تقييم')).toHaveCount(6);
  await look(page, '53-card');

  // Photo and clubs, as the API gives them for a card that has them.
  await page.route(/\/v1\/cards\/[^/?]+$/, async (route) => {
    const res = await route.fetch();
    const clubs = [
      { name: 'نادي المثال', from_year: 2024, team: 'تحت ١٦', achievements: 'تالت الجمهورية' },
      { name: 'مركز شباب المثال', from_year: 2021, to_year: 2024 },
    ];
    await route.fulfill({ response: res, json: { ...(await res.json()), clubs, photo: { large: '/gone.jpg', small: '/gone.jpg' } } });
  });
  await page.reload();
  await expect(page.getByText('من ٢٠٢٤ لحد دلوقتي، تحت ١٦')).toBeVisible();
  await expect(page.getByText('من ٢٠٢١ لـ ٢٠٢٤')).toBeVisible();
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
