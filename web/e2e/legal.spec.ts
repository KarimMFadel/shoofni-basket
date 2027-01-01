import { expect, test } from '@playwright/test';
import { answer, enter, forgetCodes, look, signIn, sql } from './helpers';

test.beforeEach(forgetCodes);

const leaving = '01900000077'; // Nobody else's tests need this person.
const left = () => sql(`SELECT count(*) FROM users WHERE phone = '+2${leaving}'`);

const pages = [
  ['/privacy', 'سياسة الخصوصية', 'Privacy policy', '70-privacy'],
  ['/terms', 'شروط الاستخدام', 'Terms of use', '71-terms'],
  ['/delete-account', 'مسح الحساب', 'Delete an account', '72-delete'],
] as const;

test('anyone reads the three pages by their address, in both languages', async ({ page }) => {
  for (const [path, arabic, english, shot] of pages) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: arabic })).toBeVisible();
    await expect(page.getByText('دي مسودة، ولسه مش سارية.')).toBeVisible();
    await expect(page.getByText('لسه هيتحدد').first()).toBeVisible(); // Nobody has said who runs the site.
    await expect(page.getByRole('button', { name: 'رجوع' })).toHaveCount(0);
    await look(page, shot);
    await page.locator('.tongue').click();
    await expect(page.getByRole('heading', { level: 1, name: english })).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/[\u0600-\u06ff]/);
    await look(page, `${shot}-en`);
    await page.locator('.tongue').click();
    await expect(page.getByRole('heading', { level: 1, name: arabic })).toBeVisible();
  }
});

test('the app opens a page in its own language', async ({ page }) => {
  await page.goto('/privacy?lang=en#keep');
  await expect(page).toHaveURL('/privacy#keep');
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'How long we keep it' })).toBeInViewport();
});

test('every link of the contents leads to its part, and back leads out', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('اسمك الأول').fill('سليم');
  await page.getByRole('main').getByRole('link', { name: 'سياسة الخصوصية' }).click();
  const links = page.getByRole('navigation', { name: 'المحتويات' }).getByRole('link');
  for (const link of await links.all()) {
    await link.click();
    await expect(page.getByRole('heading', { level: 2, name: (await link.textContent())!, exact: true })).toBeInViewport();
  }
  await page.getByRole('button', { name: 'رجوع' }).click();
  await expect(page).toHaveURL('/signup');
  await expect(page.getByLabel('اسمك الأول')).toHaveValue('سليم');
});

test('an account is deleted from the public page, without the app', async ({ page, browser }) => {
  sql(`INSERT INTO users (phone, name) VALUES ('+2${leaving}', 'هدى')`);
  const elsewhere = await signIn(browser, leaving, '/players');
  await page.goto('/delete-account');
  await page.getByRole('link', { name: 'ادخل عشان تمسح' }).click();
  await enter(page, leaving);
  await expect(page).toHaveURL('/delete-account');
  await page.getByRole('button', { name: 'امسح حسابي' }).click();
  await look(page, '73-delete-sure');
  await answer(page, 'رجوع');
  expect(left()).toBe('1');
  await page.getByRole('button', { name: 'امسح حسابي' }).click();
  await answer(page, 'امسح كل حاجة');
  await expect(page).toHaveURL('/delete-account?done=1');
  await expect(page.getByRole('heading', { name: 'حسابك اتمسح' })).toBeVisible();
  expect(left()).toBe('0');
  await elsewhere.reload();
  await expect(elsewhere).toHaveURL(/login/);
});
