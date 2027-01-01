import { expect, test, type Browser, type Page } from '@playwright/test';
import { coach, enrolCode, fingerprint, forgetCodes, guardian2, look, officer, reviewer } from './helpers';

test.beforeAll(forgetCodes);

// The same site in English, read from left to right. It needs nothing from the other tests.

async function enter(page: Page, phone: string) {
  await page.getByLabel(/Mobile number|رقم الموبايل/).fill(phone);
  await page.getByRole('button', { name: /Send the code|ابعت لي الكود/ }).click();
  const code = (await page.getByText(/Development version|نسخة تطوير/).textContent())!.slice(-6);
  await page.getByLabel(/^(Code|الكود)$/).fill(code);
  await page.getByRole('button', { name: /^(Sign in|ادخل)$/ }).click();
  await expect(page.getByRole('link', { name: 'Account', exact: true })).toBeAttached();
}
async function english(browser: Browser, phone: string, prepare?: (page: Page) => Promise<unknown>) {
  const page = await (await browser.newContext()).newPage();
  await prepare?.(page);
  page.on('pageerror', (e) => {
    throw e;
  });
  const answers = ['اللغة العربية']; // The switch says both languages in both.
  written.set(page, answers);
  page.on('response', (r) => {
    if (r.url().includes('/v1/'))
      r.text().then(
        (text) => answers.push(text),
        () => {},
      );
  });
  await page.goto('/login');
  await page.getByRole('button', { name: 'EN' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await enter(page, phone);
  return page;
}

/** In English, the only Arabic left is what people wrote, so it must have come from the server. */
const written = new WeakMap<Page, string[]>();
async function lookEnglish(page: Page, name: string) {
  const left = (await page.locator('main').innerText()).match(/[\u0600-\u06ff]+/g) ?? [];
  const known = written.get(page)!.join(' ');
  expect(
    left.filter((word) => !known.includes(word)),
    `${name} has words in Arabic`,
  ).toEqual([]);
  await look(page, name);
}

test('a visitor turns the site to English and back', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.getByRole('button', { name: 'EN' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Show your game');
  await look(page, 'en-01-home');
  // Nothing was left in Arabic but the way back.
  expect(((await page.locator('body').innerText()).match(/[\u0600-\u06ff]+/g) ?? []).join(' ')).toBe('ع');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.getByRole('link', { name: 'Sign in' }).click();
  await look(page, 'en-02-sign-in');
  // Changing the language while waiting for the code keeps the number and the step.
  await page.getByLabel('Mobile number').fill(guardian2);
  await page.getByRole('button', { name: 'Send the code' }).click();
  await expect(page.getByLabel('Code', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'ع' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByText('بعتنالك كود على')).toBeVisible();
  await expect(page.getByLabel('الكود', { exact: true })).toBeVisible();
});

test('a guardian in English, and the language follows the account', async ({ browser }) => {
  const page = await english(browser, guardian2);
  await expect(page.getByRole('heading', { name: 'My players' })).toBeVisible();
  expect(await page.evaluate(async () => (await document.fonts.load('20px "Bebas Neue"', 'A')).length)).toBeGreaterThan(0);
  await lookEnglish(page, 'en-03-players');
  await page
    .getByRole('link', { name: /Open card/ })
    .first()
    .click();
  await lookEnglish(page, 'en-04-player');
  const card = page.url();
  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  await expect(page.getByLabel('Governorate')).not.toHaveValue('');
  // Stored in Arabic, shown in English.
  expect(await page.getByLabel('Governorate').inputValue()).toMatch(/[\u0600-\u06ff]/);
  expect(await page.getByLabel('Governorate').locator('option:checked').innerText()).toMatch(/^[A-Z]/);
  await lookEnglish(page, 'en-05-card-form');
  await page.getByRole('button', { name: 'Save card' }).click();
  await expect(page).toHaveURL(card);
  await page.goto(`${card}/consent/ask_previous_club`);
  await expect(page.locator('main')).toContainText(/I agree/);
  await lookEnglish(page, 'en-06-consent');
  await page.getByRole('button', { name: 'I have read this and agree' }).click();
  await expect(page).toHaveURL(card);
  const player = await (await page.request.get(`/v1${new URL(card).pathname}`)).json();
  expect(player.consents.filter((c: { kind: string }) => c.kind === 'ask_previous_club').at(-1).language).toBe('en');
  await page.goto('/account');
  await lookEnglish(page, 'en-07-account');

  const other = await (await browser.newContext()).newPage();
  await other.goto('/login');
  await expect(other.locator('html')).toHaveAttribute('dir', 'rtl');
  await enter(other, guardian2);
  await expect(other.locator('html')).toHaveAttribute('dir', 'ltr');
  await other.goto('/account');
  await other.getByLabel('العربية').click(); // It turns the page at once, so there is nothing left to check.
  await expect(other.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(other.getByRole('heading', { name: 'حسابي' })).toBeVisible();
});

test('a coach and a club officer in English', async ({ browser }) => {
  const page = await english(browser, coach);
  await page.getByRole('link', { name: /Post a need|New need/ }).click();
  await page.getByRole('button', { name: 'See players who fit' }).click();
  await expect(page.getByText('Choose the position')).toBeVisible();
  await page.getByLabel('Center').check();
  await page.getByLabel('Boys').check();
  await page.getByLabel('All ages').uncheck();
  await page.getByLabel('Youngest age').fill('13');
  await page.getByLabel('Minimum height in cm').fill('180');
  await lookEnglish(page, 'en-09-need');
  await page.getByRole('button', { name: 'See players who fit' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/fit/);
  await lookEnglish(page, 'en-10-candidates');
  await page
    .getByRole('link', { name: /Open card/ })
    .first()
    .click();
  await lookEnglish(page, 'en-11-candidate');
  await page.getByRole('button', { name: 'Invite to a tryout' }).click();
  await lookEnglish(page, 'en-12-invite');
  await page.getByLabel('Day and time').fill(`${new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)}T18:00`);
  await page.getByLabel('Exact place').fill('الصالة المغطاة، بوابة ٢');
  await page.getByLabel(/^Who meets/).fill('إداري السلة عند البوابة');
  await page.getByRole('button', { name: 'Send the invitation' }).click();
  await expect(page.getByRole('button', { name: 'Invite to a tryout' })).toHaveAttribute('aria-pressed', 'true');
  const club = await english(browser, officer);
  await club
    .getByRole('link', { name: /Waiting for the guardian/ })
    .first()
    .click();
  await expect(club.getByText('This invitation does not wait for you')).toBeVisible();
  await lookEnglish(club, 'en-13-club');
  await club.getByRole('link', { name: 'Report a problem' }).click();
  await lookEnglish(club, 'en-14-report');
  await page.goto('/needs');
  await expect(page.getByRole('link', { name: /Center/ }).first()).toBeVisible();
  await lookEnglish(page, 'en-08-needs');
});

test('the reviewer in English', async ({ browser }) => {
  const page = await english(browser, reviewer, (page) => fingerprint(page));
  // The first passkey of all needs no code. Another one does.
  const lost = page.getByRole('button', { name: 'I lost my passkey' }),
    name = page.getByLabel('Device name');
  await expect(lost.or(name)).toBeVisible();
  if (await lost.isVisible()) {
    await lost.click();
    await page.getByLabel('Activation code').fill(enrolCode(reviewer));
  }
  await name.fill('phone');
  await page.getByRole('button', { name: 'Make a passkey' }).click();
  await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible();
  await lookEnglish(page, 'en-15-review');
  await page.getByRole('link', { name: "Coaches' answers" }).click();
  await lookEnglish(page, 'en-16-answers');
  await page.goto('/review/invitations');
  await page.getByRole('link', { name: /Coach/ }).first().click();
  await expect(page.getByRole('button', { name: 'Cancel the invitation' })).toBeVisible();
  await lookEnglish(page, 'en-19-follow');
  await page.goto('/people');
  await lookEnglish(page, 'en-17-people');
  await page.goto('/passkeys');
  await lookEnglish(page, 'en-18-passkeys');
});
