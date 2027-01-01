import { expect, test, type Browser, type Page } from '@playwright/test';
import { answer, coach2, enter, forgetCodes, look, officer, signIn, sql } from './helpers';

test.beforeEach(forgetCodes);

let n = 7000;
/** Somebody whom no other test needs. */
const number = () => `0190000${++n}`;
const adult = (more = '') => {
  const phone = number();
  sql(`INSERT INTO users (phone, name, is_reviewer) VALUES ('+2${phone}', 'هدى', ${more === 'reviewer'})`);
  return phone;
};
const left = (phone: string) => sql(`SELECT count(*) FROM users WHERE phone = '+2${phone}'`);
const open = async (browser: Browser) => (await browser.newContext()).newPage();
const code = async (page: Page) => (await page.getByText('نسخة تطوير').textContent())!.slice(-6);
const erase = (page: Page) => page.getByRole('button', { name: 'امسح حسابي' });
const done = (page: Page) => expect(page.getByRole('heading', { level: 1, name: 'حسابك اتمسح' })).toBeVisible();

async function signUp(page: Page, own: string) {
  await page.goto('/signup');
  await page.getByLabel('اسمك الأول').fill('تجربة');
  await page.getByLabel('تاريخ ميلادك').fill(`${new Date().getFullYear() - 14}-01-01`);
  await page.getByRole('button', { name: 'كمّل', exact: true }).click();
  await page.getByLabel('رقم موبايلك').fill(own);
  await page.getByLabel('رقم موبايل ولي أمرك').fill(number());
  await page.getByRole('button', { name: 'ابعت لي الكود' }).click();
  await page.getByLabel('الكود', { exact: true }).fill(await code(page));
  await page.getByRole('button', { name: 'ابعت لولي أمري' }).click();
  return (await page.locator('.link').textContent())!;
}
async function write(page: Page) {
  await page.getByLabel('اسمك').fill('أم');
  await page.getByLabel('الأم', { exact: true }).check();
  await page.getByLabel('أنا ولي الأمر').check();
}
async function agree(page: Page) {
  await page.getByRole('button', { name: 'موافق، ابعت لي كود التأكيد' }).click();
  await page.getByLabel('الكود', { exact: true }).fill(await code(page));
  await page.getByRole('button', { name: 'أكّد الموافقة' }).click();
  await expect(page.getByText('وصلتنا موافقتك').first()).toBeVisible();
}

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
    expect(await page.evaluate(() => `#${document.activeElement?.id}` === location.hash)).toBe(true); // The keyboard goes along.
  }
  await page.getByRole('button', { name: 'رجوع' }).click();
  await expect(page).toHaveURL('/signup');
  await expect(page.getByLabel('اسمك الأول')).toHaveValue('سليم');
});

test('the policy opens while the server is unwell', async ({ page }) => {
  await page.route('**/v1/**', (r) => r.fulfill({ status: 500, body: '{}' }));
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { level: 1, name: 'سياسة الخصوصية' })).toBeVisible();
});

test('the app chooses the language also where somebody is signed in, and their account keeps its own', async ({ browser }) => {
  const phone = adult(),
    page = await signIn(browser, phone, '/players');
  const kept = () => sql(`SELECT language FROM users WHERE phone = '+2${phone}'`);
  await expect.poll(kept).toBe('ar');
  await page.goto('/delete-account?lang=en');
  await expect(page.getByText('You are signed in as')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByRole('heading', { level: 1, name: 'Delete an account' })).toBeVisible();
  expect(kept()).toBe('ar');
});

test('an account is deleted from the public page, without the app', async ({ page, browser }) => {
  const phone = adult(),
    elsewhere = await signIn(browser, phone, '/players');
  await page.goto('/delete-account');
  await page.getByRole('link', { name: 'ادخل عشان تمسح' }).click();
  await enter(page, phone);
  await expect(page).toHaveURL('/delete-account');
  await expect(page.getByRole('button', { name: 'رجوع' })).toHaveCount(0); // It would lead to this same page.
  await look(page, '73-delete-signed-in');
  await erase(page).click();
  await expect(page.getByRole('dialog')).toContainText('هدى'); // The phone may be shared.
  await answer(page, 'رجوع');
  expect(left(phone)).toBe('1');
  await erase(page).click();
  await answer(page, 'امسح كل حاجة');
  await done(page);
  await look(page, '74-deleted');
  expect(left(phone)).toBe('0');
  await elsewhere.reload();
  await expect(elsewhere).toHaveURL(/login/);
  // The same address says nothing of the kind where nobody deleted anything.
  const other = await open(browser);
  await other.goto('/delete-account?done=1');
  await expect(other.getByRole('link', { name: 'ادخل عشان تمسح' })).toBeVisible();
});

test('somebody else signed in on this phone is only signed out', async ({ browser }) => {
  const phone = adult(),
    page = await signIn(browser, phone, '/players');
  await page.goto('/delete-account');
  await page.getByRole('button', { name: 'مش إنت؟' }).click();
  await expect(page).toHaveURL('/login?next=/delete-account');
  expect(left(phone)).toBe('1');
});

for (const state of ['waiting', 'held', 'open', 'closed'])
  test(`a player deletes an account that is ${state}`, async ({ browser }) => {
    const player = await open(browser),
      own = number(),
      link = await signUp(player, own);
    if (state !== 'waiting') {
      // A yes from the player's own browser is held.
      const guardian = state === 'held' ? await player.context().newPage() : await open(browser);
      await guardian.goto(link);
      await write(guardian);
      await agree(guardian);
    }
    if (state === 'closed')
      sql(`UPDATE consents SET expires_at = now() - interval '1 day', granted_at = now() - interval '366 days'
        WHERE account_id = (SELECT id FROM users WHERE phone = '+2${own}')`);
    await player.goto('/delete-account');
    await erase(player).click();
    const words = { waiting: 'اللينك اللي عند ولي أمرك هيقف', held: 'ولي أمرك هيعرف', open: 'ولي أمرك هيعرف', closed: 'ولي أمرك هيعرف' }[state]!;
    await expect(player.getByRole('dialog')).toContainText(words);
    await answer(player, 'امسح كل حاجة');
    await done(player);
    expect(left(own)).toBe('0');
  });

test('an adult player is told about their own card, and about no guardian', async ({ browser }) => {
  const page = await signIn(browser, adult(), '/players');
  await page.route('**/v1/me', async (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    const answer = await r.fetch();
    await r.fulfill({ response: answer, json: { ...(await answer.json()), adult_player: true } });
  });
  await page.goto('/delete-account');
  await erase(page).click();
  await expect(page.getByRole('dialog')).toContainText('وكارتك وصورتك');
  await expect(page.getByRole('dialog')).not.toContainText('ولي أمرك هيعرف');
});

test('a coach and an officer are told what ends with the account', async ({ browser }) => {
  for (const [phone, words] of [
    [coach2, 'الدعوات اللي بعتها'],
    [officer, 'دعوات ناديك'],
  ] as const) {
    const page = await signIn(browser, phone, '/account');
    await page.goto('/delete-account');
    await erase(page).click();
    await expect(page.getByRole('dialog')).toContainText(words);
  }
});

test('a reviewer is led to the passkey first', async ({ browser }) => {
  const phone = adult('reviewer'),
    page = await open(browser);
  await page.goto('/login?next=/delete-account');
  await enter(page, phone);
  await page.getByRole('link', { name: 'ادخل بالمفتاح الأول' }).click();
  await expect(page).toHaveURL('/second-step?next=/delete-account');
  sql(`DELETE FROM users WHERE phone = '+2${phone}'`);
});

test('without a connection nothing is deleted, and a lost answer is not called done', async ({ browser }) => {
  const phone = adult(),
    page = await signIn(browser, phone, '/players');
  await page.goto('/delete-account');
  await page.route('**/v1/me', (r) => (r.request().method() === 'DELETE' ? r.abort() : r.fallback()));
  await erase(page).click();
  await answer(page, 'امسح كل حاجة');
  await expect(erase(page)).not.toHaveAttribute('aria-busy', 'true');
  expect(left(phone)).toBe('1');
  await page.unroute('**/v1/me');
  await page.route('**/v1/me', async (r) => {
    if (r.request().method() !== 'DELETE') return r.fallback();
    await r.fetch();
    await r.abort();
  });
  const lost = page.waitForEvent('requestfailed', (r) => r.method() === 'DELETE');
  await erase(page).click();
  await answer(page, 'امسح كل حاجة');
  await lost;
  expect(left(phone)).toBe('0');
  await page.unroute('**/v1/me');
  await expect(erase(page)).not.toHaveAttribute('aria-busy', 'true');
  await erase(page).click();
  await answer(page, 'امسح كل حاجة');
  await expect(page).toHaveURL('/login?unsure=1');
});

test('a guardian reads both texts in the middle of answering and loses nothing', async ({ browser }) => {
  const link = await signUp(await open(browser), number()),
    guardian = await open(browser);
  await guardian.goto(link);
  await expect(guardian.getByText('الموافقة سارية ٣٦٥ يوم')).toBeVisible(); // The policy says that it is shown here.
  await expect(guardian.getByRole('link', { name: 'مسح الحساب' })).toHaveCount(0); // It isn't an answer to this question.
  await write(guardian);
  for (const name of ['سياسة الخصوصية', 'شروط الاستخدام']) {
    await guardian.getByRole('main').getByRole('link', { name }).click();
    await guardian.getByRole('navigation', { name: 'المحتويات' }).getByRole('link').last().click();
    await guardian.getByRole('button', { name: 'رجوع' }).click();
    await expect(guardian.getByLabel('اسمك')).toHaveValue('أم');
    await expect(guardian.getByLabel('أنا ولي الأمر')).toBeChecked();
  }
  await agree(guardian);
});

test('the terms on the page are the ones that the server keeps', async ({ browser }) => {
  // Lines of both, without what only marks a heading, a point or a gap.
  const lines = (text: string) =>
    text
      .split('\n')
      .map((l) =>
        l
          .replace(/^(#+|-) /, '')
          .replace(/[[\]]/g, '')
          .replace(/\s+/g, ' ')
          .trim(),
      )
      .filter(Boolean);
  const kept = (await (await (await open(browser)).request.get('/v1/terms')).json()) as { version: number; text_ar: string; text_en: string };
  for (const language of ['ar', 'en'] as const) {
    const page = await open(browser);
    if (language === 'en') await page.addInitScript(() => localStorage.setItem('lang', 'en'));
    await page.goto('/terms');
    await expect(page.locator('.version')).toHaveText(
      language === 'ar' ? `النسخة ${kept.version}`.replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]!) : `Version ${kept.version}`,
    );
    const shown = await page.locator('.legal').evaluate((all) => {
      all.querySelectorAll('.contents, .version').forEach((e) => e.remove());
      return (all as HTMLElement).innerText;
    });
    expect(lines(shown)).toEqual(lines(language === 'ar' ? kept.text_ar : kept.text_en));
  }
});
