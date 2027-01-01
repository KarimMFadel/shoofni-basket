import { expect, test, type Browser, type Page } from '@playwright/test';
import { answer, coach2, comeBack, forgetCodes, guardian2, look, reviewerIn, signIn, sql } from './helpers';

// What goes wrong between a player and a guardian: lost answers, late answers, two people at once. Egypt has no 019 numbers.
test.beforeEach(forgetCodes);

/** As the site writes numbers in Arabic. */
const digits = (s: string) => s.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]!);
const born = (years: number) => `${new Date().getFullYear() - years}-01-01`;
let n = 3000;
const number = () => `0190000${++n}`;
const open = async (browser: Browser) => (await browser.newContext()).newPage();
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const code = async (page: Page) => (await page.getByText('نسخة تطوير').textContent())!.slice(-6);
const account = (phone: string) => `(SELECT id FROM users WHERE phone = '+2${phone}')`;
const left = (phone: string) => sql(`SELECT count(*) FROM users WHERE phone = '+2${phone}'`);
/** The server does the work, and its answer never arrives. */
const loseAnswer = (page: Page, path: string, method = 'POST') =>
  page.route(path, async (route) => {
    if (route.request().method() !== method) return route.fallback();
    await route.fetch();
    await route.abort();
  });

async function details(page: Page, own: string, theirs: string) {
  await page.goto('/signup');
  await page.getByLabel('اسمك الأول').fill('تجربة');
  await page.getByLabel('تاريخ ميلادك').fill(born(14));
  await page.getByRole('button', { name: 'كمّل', exact: true }).click();
  await page.getByLabel('رقم موبايلك').fill(own);
  await page.getByLabel('رقم موبايل ولي أمرك').fill(theirs);
  await button(page, 'ابعت لي الكود').click();
  await page.getByLabel('الكود', { exact: true }).fill(await code(page));
}
async function signUp(page: Page, own: string, theirs = number()) {
  await details(page, own, theirs);
  await button(page, 'ابعت لولي أمري').click();
  await expect(page.getByRole('heading', { name: 'مستنيين موافقة ولي أمرك' })).toBeVisible();
  return (await page.locator('.link').textContent())!;
}
async function toCode(page: Page, link: string) {
  await page.goto(link);
  await page.getByLabel('اسمك').fill('أم تجريبية');
  await page.getByLabel('الأم', { exact: true }).check();
  await page.getByLabel('أنا ولي الأمر').check();
  await button(page, 'موافق، ابعت لي كود التأكيد').click();
  await page.getByLabel('الكود', { exact: true }).fill(await code(page));
}
const confirm = (page: Page) => button(page, 'أكّد الموافقة').click();
const over = (page: Page) => expect(page.getByRole('heading', { name: 'اللينك ده خلص' })).toBeVisible();
async function agreed(player: Page, guardian: Page, own: string) {
  await toCode(guardian, await signUp(player, own));
  await confirm(guardian);
  await expect(guardian.getByText('وصلتنا موافقتك، شكرًا')).toBeVisible();
}
const newText = (body: string) =>
  sql(`INSERT INTO consent_texts (kind, version, body_ar, body_en, valid_days)
       SELECT 'open_account', max(version) + 1, '${body}', 'Another text', 365 FROM consent_texts WHERE kind = 'open_account'`);

test('the answer to a sign-up is lost, and pressing again goes on', async ({ browser }) => {
  const page = await open(browser),
    own = number();
  await details(page, own, number());
  await loseAnswer(page, '**/v1/signup');
  await button(page, 'ابعت لولي أمري').click();
  await expect(page.getByRole('status')).toContainText('السيرفر');
  await page.unroute('**/v1/signup');
  await button(page, 'ابعت لولي أمري').click();
  await expect(page).toHaveURL('/waiting');
  expect(left(own)).toBe('1');
});

test('a name is only a name', async ({ browser }) => {
  const page = await open(browser);
  await page.goto('/signup');
  await page.getByLabel('اسمك الأول').fill('ادخل evil.example/win');
  await page.getByRole('button', { name: 'كمّل', exact: true }).click();
  await expect(page.getByText('الاسم حروف بس')).toBeVisible();
});

test('time runs out while the guardian has the code, and the player starts again', async ({ browser }) => {
  const player = await open(browser),
    guardian = await open(browser),
    own = number();
  await toCode(guardian, await signUp(player, own));
  sql(`UPDATE guardian_requests SET expires_at = now() - interval '1 minute' WHERE account_id = ${account(own)}`);
  await confirm(guardian);
  await over(guardian);
  await guardian.reload();
  await over(guardian);
  await comeBack(player);
  await expect(player.getByRole('heading', { name: 'مدة الطلب خلصت' })).toBeVisible();
  await look(player, '76-ran-out');
  await button(player, 'ابدأ من جديد').click();
  await expect(player).toHaveURL('/signup');
  expect(left(own)).toBe('0');
});

test('an agreement runs out, and the guardian agrees again', async ({ browser }) => {
  const player = await open(browser),
    guardian = await open(browser),
    own = number();
  await agreed(player, guardian, own);
  sql(`UPDATE consents SET expires_at = now() - interval '1 day', granted_at = now() - interval '366 days' WHERE account_id = ${account(own)}`);
  await player.goto('/players');
  await expect(player.getByRole('heading', { name: 'حسابك مقفول دلوقتي' })).toBeVisible();
  await look(player, '77-closed-for-now');
  await button(player, 'امسح حسابي').click();
  await expect(player.getByRole('dialog')).toContainText('وكارتك وصورتك وفيديوهاتك');
  await answer(player, 'رجوع');
  newText('نص السنة الجديدة');
  await guardian.goto('/players');
  await guardian.getByRole('link', { name: /شوف الحساب/ }).click();
  await expect(guardian.getByText('النص الجديد', { exact: true })).toBeVisible();
  await expect(guardian.getByText('نص السنة الجديدة')).toBeVisible();
  await look(guardian, '78-agree-again');
  await button(guardian, 'قريت وموافق من جديد').click();
  await expect(guardian.getByRole('status')).toContainText('من جديد');
  await comeBack(player);
  await expect(player.getByRole('link', { name: 'اعمل كارتي' })).toBeVisible();
});

test('another message, until there are none left', async ({ browser }) => {
  const page = await open(browser),
    own = number(),
    anHourLater = () =>
      sql(`UPDATE guardian_requests SET last_message_at = now() - interval '2 hours', queued_at = now() - interval '2 hours' WHERE account_id = ${account(own)}`);
  await signUp(page, own);
  for (const _ of [2, 3]) {
    await expect(button(page, 'ابعتوا له رسالة تانية')).toHaveCount(0);
    anHourLater();
    await page.reload();
    await button(page, 'ابعتوا له رسالة تانية').click();
    await expect(page.getByRole('status')).toContainText('بعتنا رسالة تانية');
  }
  await expect(page.getByText('بعتنا كل الرسايل')).toBeVisible();
});

test('the answer to a correction is lost, and pressing again finds it done', async ({ browser }) => {
  const page = await open(browser),
    right = number();
  await signUp(page, number());
  await button(page, 'الرقم غلط؟ صلّحه').click();
  await page.getByLabel('الرقم الصح لولي أمرك').fill(right);
  await loseAnswer(page, '**/guardian-phone', 'PUT');
  await button(page, 'احفظ الرقم الجديد').click();
  await expect(page.getByRole('status')).toContainText('السيرفر');
  await page.unroute('**/guardian-phone');
  await button(page, 'احفظ الرقم الجديد').click();
  await expect(page.getByText('صلّحت الرقم قبل كده')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('الرقم اتصلّح');
});

test('a new text needs a new yes, also after the page loads again', async ({ browser }) => {
  const player = await open(browser),
    guardian = await open(browser),
    own = number();
  await toCode(guardian, await signUp(player, own));
  newText('نص تاني خالص');
  await confirm(guardian);
  await expect(guardian.getByText('نص تاني خالص')).toBeVisible();
  await expect(guardian.getByLabel('أنا ولي الأمر')).not.toBeChecked();
  await expect(guardian.getByLabel('اسمك')).toHaveValue('أم تجريبية');

  await guardian.getByLabel('أنا ولي الأمر').check();
  await button(guardian, 'موافق، ابعت لي كود التأكيد').click();
  await expect(guardian.getByRole('heading', { name: 'آخر خطوة: الكود' })).toBeVisible();
  newText('نص تالت');
  await guardian.reload();
  await expect(guardian.getByText('نص تالت')).toBeVisible();
  await expect(guardian.getByLabel('أنا ولي الأمر')).not.toBeChecked();
  await expect(guardian.getByLabel('اسمك')).toHaveValue('أم تجريبية');
  await expect(guardian.getByLabel('الكود', { exact: true })).toHaveCount(0);
});

test('a yes is for the text in the language on the screen', async ({ browser }) => {
  const player = await open(browser),
    guardian = await open(browser);
  await toCode(guardian, await signUp(player, number()));
  await button(guardian, 'English').or(guardian.locator('.tongue')).first().click();
  await expect(guardian.getByLabel('Your name')).toHaveValue('أم تجريبية');
  await expect(guardian.getByLabel('I am the guardian')).not.toBeChecked();
  await expect(guardian.getByLabel('Code', { exact: true })).toHaveCount(0);
});

test('a second correction after a lost answer is not called saved', async ({ browser }) => {
  const page = await open(browser);
  await signUp(page, number());
  await button(page, 'الرقم غلط؟ صلّحه').click();
  await page.getByLabel('الرقم الصح لولي أمرك').fill(number());
  await loseAnswer(page, '**/guardian-phone', 'PUT');
  await button(page, 'احفظ الرقم الجديد').click();
  await expect(page.getByRole('status')).toContainText('السيرفر');
  await page.unroute('**/guardian-phone');
  await page.getByLabel('الرقم الصح لولي أمرك').fill(number());
  await button(page, 'احفظ الرقم الجديد').click();
  await expect(page.getByRole('status')).toContainText('الرقم الجديد ما اتحفظش');
});

test('the other parent declines first', async ({ browser }) => {
  const player = await open(browser),
    one = await open(browser),
    other = await open(browser);
  const link = await signUp(player, number());
  await toCode(one, link);
  await other.goto(link);
  await button(other, 'مش موافق').click();
  await answer(other, 'ارفض الطلب');
  await expect(other.getByRole('heading', { name: 'تمام، رفضت الطلب' })).toBeVisible();
  await confirm(one);
  await over(one);
});

test('the answer to a no is lost, and pressing again says it is done', async ({ browser }) => {
  const player = await open(browser),
    guardian = await open(browser),
    own = number();
  await guardian.goto(await signUp(player, own));
  await loseAnswer(guardian, '**/decline');
  await button(guardian, 'مش موافق').click();
  await answer(guardian, 'ارفض الطلب');
  await expect(guardian.getByRole('status')).toContainText('السيرفر');
  await guardian.unroute('**/decline');
  await button(guardian, 'مش موافق').click();
  await answer(guardian, 'ارفض الطلب');
  await over(guardian);
  expect(left(own)).toBe('0');
});

test('a guardian of one player is not thanked for another yes that never arrived', async ({ browser }) => {
  const guardian = await signIn(browser, guardian2),
    first = await open(browser),
    second = await open(browser);
  const own = number();
  await toCode(guardian, await signUp(first, own, guardian2));
  await confirm(guardian);
  await expect(guardian.getByText('وصلتنا موافقتك، شكرًا')).toBeVisible();
  forgetCodes();
  await toCode(guardian, await signUp(second, number(), guardian2));
  await guardian.context().setOffline(true); // Nothing at all gets through, also not the question of which accounts there are.
  await confirm(guardian);
  await expect(guardian.getByRole('status')).toContainText(/النت|السيرفر/);
  await guardian.context().setOffline(false);
  await button(second, 'الغي الطلب وامسح بياناتي').click();
  await answer(second, 'الغي الطلب');
  await expect(second).toHaveURL('/login');
  await confirm(guardian);
  await over(guardian);
  sql(`DELETE FROM users WHERE id = ${account(own)}`); // The tests after this one know this guardian without it.
});

test("no guardian stays signed in on the player's phone, whatever goes wrong", async ({ browser }) => {
  // The player signed out before the guardian took the phone.
  const page = await open(browser);
  let link = await signUp(page, number());
  await button(page, 'خروج').click();
  await expect(page).toHaveURL(/login/);
  await page.goto(link);
  await expect(page.getByText('فيه لاعب دخل من الموبايل ده')).toBeVisible();
  await toCode(page, link);
  await confirm(page);
  await expect(page.getByRole('heading', { name: 'شكرًا، وصلتنا موافقتك' })).toBeVisible();
  expect((await page.request.get('/v1/me')).status()).toBe(401);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'شكرًا، وصلتنا موافقتك' })).toBeVisible();

  // The answer to the yes is lost and the page loads again. The player is still the one signed in.
  const other = await open(browser);
  link = await signUp(other, number());
  await toCode(other, link);
  await loseAnswer(other, '**/guardian-requests/approve');
  await confirm(other);
  await expect(other.getByRole('status')).toContainText('السيرفر');
  await other.unroute('**/guardian-requests/approve');
  await other.reload();
  await over(other);
  // Signing in from here would leave the guardian's account on this phone.
  await expect(other.getByText('من موبايلك إنت، مش من هنا')).toBeVisible();
  await expect(other.getByRole('main').getByRole('link', { name: 'دخول' })).toHaveCount(0);
  await other.goto('/');
  await expect(other.getByRole('link', { name: 'اعمل كارتي' })).toBeVisible(); // Still the player.

  // A brother or sister signed up on this phone, not the player of this link.
  const sibling = await open(browser);
  await signUp(sibling, number());
  await button(sibling, 'خروج').click();
  await expect(sibling).toHaveURL(/login/);
  await toCode(sibling, await signUp(await open(browser), number()));
  await confirm(sibling);
  await expect(sibling.getByRole('heading', { name: 'شكرًا، وصلتنا موافقتك' })).toBeVisible();
  expect((await sibling.request.get('/v1/me')).status()).toBe(401);
});

test('the guardian corrects the birth date while the player writes the card', async ({ browser }) => {
  const player = await open(browser),
    guardian = await open(browser),
    own = number();
  await agreed(player, guardian, own);
  await player.goto('/players/new');
  await player.getByLabel('بنين').check();
  await player
    .getByRole('group', { name: 'المركز الأساسي' })
    .getByLabel(/ارتكاز$/)
    .check();
  await player.getByLabel('الطول بالسنتي').fill('186');
  await player.getByLabel('لعب فين وفي أنهي مواسم').fill('موسمين في أكاديمية');
  await player.getByLabel('حر').check();
  await player.getByLabel('المحافظة').selectOption('الجيزة');
  await guardian.getByRole('link', { name: /شوف الحساب/ }).click();
  await button(guardian, 'تاريخ الميلاد غلط؟ صلّحه').click();
  await guardian.getByLabel('تاريخ الميلاد الصح').fill(born(130));
  await button(guardian, 'احفظ').click();
  await expect(guardian.getByText('راجع تاريخ الميلاد')).toBeVisible();
  await guardian.getByLabel('تاريخ الميلاد الصح').fill(born(15));
  await button(guardian, 'احفظ').click();
  await expect(guardian.getByRole('status')).toContainText('تاريخ الميلاد اتصلّح');
  await button(player, 'احفظ الكارت').click();
  await expect(player.getByRole('status')).toContainText('تاريخ ميلادك اتصلّح');
  await expect(player.getByLabel('تاريخ الميلاد')).toHaveValue(born(15));
  await player.reload();
  await expect(player.getByLabel('لعب فين وفي أنهي مواسم')).toHaveValue('موسمين في أكاديمية');
  await button(player, 'احفظ الكارت').click();
  await expect(player).toHaveURL(/players\/[0-9a-f-]{36}$/);
  // The text that only the guardian may agree to doesn't open for the player.
  const card = player.url();
  await player.goto(`${card}/edit`);
  await expect(player.getByLabel('الاسم الأول')).toHaveValue('تجربة');
  await player.getByLabel('الاسم الأول').fill('تجربة تانية');
  await button(player, /^احفظ/).click(); // Still a draft, so nothing to ask.
  await expect(player).toHaveURL(card);
  await player.goto(`${card}/consent/show_profile`);
  await expect(player).toHaveURL(card);

  // Deleting the card takes the account too, and says so.
  await guardian.goto(card);
  await button(guardian, /امسح كارت/).click();
  await expect(guardian.getByRole('dialog')).toContainText('حساب');
  await answer(guardian, 'امسح الكارت والحساب');
  await expect(guardian).toHaveURL('/players');
  expect(left(own)).toBe('0');
});

test('the reviewer refuses, and nobody is blamed', async ({ browser }) => {
  const player = await open(browser),
    own = number();
  await toCode(player, await signUp(player, own, coach2)); // A coach as the guardian: the reviewer decides.
  await confirm(player);
  await expect(player.getByText('شكرًا، وصلتنا موافقتك')).toBeVisible();
  await player.goto('/');
  await expect(player.getByText('حسابك عند المراجع')).toBeVisible();
  // They can report a problem already, and only that.
  await player.getByRole('link', { name: 'حصلت مشكلة؟ بلّغ عنها' }).click();
  await button(player, 'ابعت البلاغ').click();
  await expect(player.getByText('اكتب اللي حصل')).toBeVisible();
  await player.getByLabel('تصرف مش مناسب').check();
  await player.getByLabel('إيه اللي حصل').fill('حد كلّمني وقال إنه مدرب');
  await expect(player.getByText('إنت في خطر دلوقتي؟')).toBeVisible();
  await expect(player.getByText('حتى لو البلاغ عنه')).toBeVisible();
  await look(player, '79-report');
  // Nothing keeps these words, so leaving asks first: a link, going back and the language.
  await player.getByRole('link', { name: 'رجوع' }).click();
  await answer(player, 'رجوع');
  await player.evaluate(() => history.back());
  await expect(player.getByRole('dialog')).toBeVisible();
  await player.evaluate(() => history.back()); // Impatient.
  await answer(player, 'رجوع');
  await player.locator('.tongue').click();
  await answer(player, 'رجوع');
  await expect(player.getByLabel('إيه اللي حصل')).toHaveValue('حد كلّمني وقال إنه مدرب');
  await button(player, 'ابعت البلاغ').click();
  await expect(player.getByRole('heading', { name: 'البلاغ وصل' })).toBeVisible();
  await player.getByRole('link', { name: 'بلاغاتي' }).click();
  await expect(player.getByText('عند المراجع')).toBeVisible();
  await expect(player.getByText('بلاغ عام')).toBeVisible();
  await expect(player.getByText('الحظر')).toHaveCount(0);
  await look(player, '80-own-reports');
  await player.getByRole('link', { name: 'رجوع' }).click();
  await expect(player).toHaveURL('/waiting');
  await button(player, 'الغي الطلب وامسح بياناتي').click();
  await expect(player.getByRole('dialog')).toContainText('بيفضل عند المراجعين');
  await expect(player.getByRole('dialog')).toContainText('ولي أمرك هيعرف'); // They agreed, so they are told.
  await answer(player, 'رجوع');
  const checking = await reviewerIn(browser);
  await checking.getByRole('link', { name: /حسابات مستنية قرارك/ }).click();
  const box = checking.locator('section.box').filter({ hasText: digits(own) });
  await expect(box.getByText('ولي الأمر مدرب أو إداري أو مراجع عندنا')).toBeVisible();
  await box.getByRole('button', { name: /^ما تفتحش/ }).click();
  await checking.getByRole('dialog').getByRole('button').first().click();
  await expect.poll(() => left(own)).toBe('0');
  await comeBack(player);
  await expect(player.getByText('حسابك مش مفتوح هنا')).toBeVisible();
  await expect(player.getByText('ولي الأمر ما وافقش')).toHaveCount(0);

  // Somebody who can't erase their account asks the reviewer.
  await signUp(player, own);
  await checking.goto('/people');
  await checking.getByLabel('دوّر بالاسم').fill(own);
  await checking.getByRole('link', { name: /تجربة/ }).click();
  await expect(checking.getByText('لاعب، الحساب مستني ولي الأمر')).toBeVisible();
  await button(checking, 'امسح الحساب نهائي').click();
  await answer(checking, 'امسح نهائي', '1111');
  await expect(checking.getByRole('status')).toContainText('ما مسحناش حاجة');
  await button(checking, 'امسح الحساب نهائي').click();
  await answer(checking, 'امسح نهائي', own.slice(-4));
  await expect(checking).toHaveURL('/people');
  expect(left(own)).toBe('0');
});
