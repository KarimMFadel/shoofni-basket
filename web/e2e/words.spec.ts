import { expect, test, type Browser, type Page } from '@playwright/test';
import { coach, guardian2, look, officer } from './helpers';

// The same site in English, read from left to right. It needs nothing from the other tests.

async function enter(page: Page, phone: string) {
  await page.getByLabel(/Mobile number|رقم الموبايل/).fill(phone);
  await page.getByRole('button', { name: /Send the code|ابعت الكود/ }).click();
  const code = (await page.getByText(/Development version|نسخة تطوير/).textContent())!.slice(-6);
  await page.getByLabel(/^(Code|الكود)$/).fill(code);
  await page.getByRole('button', { name: /^(Sign in|دخول)$/ }).click();
  await expect(page.getByRole('link', { name: 'Account' })).toBeAttached();
}
async function english(browser: Browser, phone: string) {
  const page = await (await browser.newContext()).newPage();
  page.on('pageerror', (e) => { throw e; });
  await page.goto('/login');
  await page.getByRole('button', { name: 'EN' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await enter(page, phone);
  return page;
}

test('a visitor turns the site to English and back', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.getByRole('button', { name: 'EN' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Find your child a chance');
  await look(page, 'en-01-home');
  // Nothing was left in Arabic but the way back.
  expect(((await page.locator('body').innerText()).match(/[\u0600-\u06ff]+/g) ?? []).join(' ')).toBe('ع');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.getByRole('link', { name: 'Sign in' }).click();
  await look(page, 'en-02-sign-in');
  await page.getByRole('button', { name: 'ع' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
});

test('a guardian in English, and the language follows the account', async ({ browser }) => {
  const page = await english(browser, guardian2);
  await expect(page.getByRole('heading', { name: 'My players' })).toBeVisible();
  await look(page, 'en-03-players');
  await page.getByRole('link', { name: /Open card/ }).first().click();
  await look(page, 'en-04-player');
  const card = page.url();
  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  await expect(page.getByLabel('Governorate')).not.toHaveValue('');
  // Stored in Arabic, shown in English.
  expect(await page.getByLabel('Governorate').inputValue()).toMatch(/[\u0600-\u06ff]/);
  expect(await page.getByLabel('Governorate').locator('option:checked').innerText()).toMatch(/^[A-Z]/);
  await look(page, 'en-05-card-form');
  await page.getByRole('button', { name: 'Save the card' }).click();
  await expect(page).toHaveURL(card);
  await page.goto(`${card}/consent/ask_previous_club`);
  await expect(page.locator('main')).toContainText(/I agree/);
  await look(page, 'en-06-consent');
  await page.getByRole('button', { name: "I've read it and agree" }).click();
  await expect(page).toHaveURL(card);
  const player = await (await page.request.get(`/v1${new URL(card).pathname}`)).json();
  expect(player.consents.filter((c: { kind: string }) => c.kind === 'ask_previous_club').at(-1).language).toBe('en');
  await page.goto('/account');
  await look(page, 'en-07-account');

  const other = await (await browser.newContext()).newPage();
  await other.goto('/login');
  await expect(other.locator('html')).toHaveAttribute('dir', 'rtl');
  await enter(other, guardian2);
  await expect(other.locator('html')).toHaveAttribute('dir', 'ltr');
  await other.goto('/account');
  await other.getByLabel('العربية').check();
  await expect(other.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(other.getByRole('heading', { name: 'حسابي' })).toBeVisible();
});

test('a coach and a club officer in English', async ({ browser }) => {
  const page = await english(browser, coach);
  await page.getByRole('link', { name: 'Write a need' }).click();
  await page.getByRole('button', { name: 'See players who fit' }).click();
  await expect(page.getByText('Choose the position')).toBeVisible();
  await page.getByLabel('Center').check();
  await page.getByLabel('Boys').check();
  await page.getByLabel('Youngest age').selectOption('13');
  await page.getByLabel('Least height in cm').fill('180');
  await look(page, 'en-09-need');
  await page.getByRole('button', { name: 'See players who fit' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/fit/);
  await look(page, 'en-10-candidates');
  await page.getByRole('link', { name: /Open card/ }).first().click();
  await look(page, 'en-11-candidate');
  await page.getByRole('button', { name: 'Invite to a tryout' }).click();
  await look(page, 'en-12-invite');
  await page.getByLabel('Day and time').fill(`${new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)}T18:00`);
  await page.getByLabel('Exact place').fill('الصالة المغطاة، بوابة ٢');
  await page.getByLabel(/^Who receives/).fill('إداري السلة عند البوابة');
  await page.getByRole('button', { name: 'Send the invitation to the club' }).click();
  await expect(page.getByRole('button', { name: 'Invite to a tryout' })).toHaveAttribute('aria-pressed', 'true');
  const club = await english(browser, officer);
  await club.getByRole('link', { name: /Waiting for the club/ }).first().click();
  await expect(club.getByRole('button', { name: 'Confirm for the club' })).toBeVisible();
  await look(club, 'en-13-club');
  await club.getByRole('link', { name: 'Report a problem' }).click();
  await look(club, 'en-14-report');
  await page.goto('/needs');
  await expect(page.getByRole('link', { name: /Center/ })).toBeVisible();
  await look(page, 'en-08-needs');
});
