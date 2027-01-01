import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { answer, clip, coach2, enter, forgetCodes, guardian1, guardian2, look, officer, signIn } from './helpers';

test.beforeAll(forgetCodes);

// Rules that protect the family, each of which could be lost in a change without anybody noticing.
test.describe.configure({ mode: 'serial' });

let guardian: Page, coaching: Page;
let session: Awaited<ReturnType<BrowserContext['cookies']>>; // Of guardian1. A phone may ask for three codes in 15 minutes.
const clipsHere = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((done) => {
        const open = indexedDB.open('clips');
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('clips')) return done(0);
          const count = db.transaction('clips').objectStore('clips').count();
          count.onsuccess = () => (db.close(), done(count.result));
        };
      }),
  );

test('a guardian who hears that it is cancelled never sees what the coach wrote', async ({ browser }) => {
  coaching = await signIn(browser, coach2);
  guardian = await signIn(browser, guardian1);
  const mine: { first_name: string; position: string; status: string }[] = await (await guardian.request.get('/v1/players')).json();
  const { first_name: name, position } = mine.find((p) => p.status === 'published')!;
  const place = { center: 'ارتكاز', power_forward: 'جناح قوي', small_forward: 'جناح', shooting_guard: 'مدافع مسدد', point_guard: 'صانع ألعاب' }[position]!;
  await coaching.getByRole('link', { name: 'اكتب احتياج' }).click();
  await coaching.getByLabel(new RegExp(`${place}$`)).check();
  await coaching.getByLabel('بنين').check();
  await coaching.getByLabel('أصغر سن').selectOption('10');
  await coaching.getByLabel('أكبر سن').selectOption('17');
  await coaching.getByRole('button', { name: 'شوف اللاعيبة المناسبين' }).click();
  await coaching.getByRole('link', { name: new RegExp(name) }).click();
  await coaching.getByRole('button', { name: 'أحفظه لبعدين' }).click();
  await expect(coaching.getByRole('button', { name: 'أحفظه لبعدين' })).toHaveAttribute('aria-pressed', 'true');
  await coaching.getByRole('button', { name: 'مش مناسب' }).click();
  await answer(coaching, 'مش مناسب', 'محتاج أطول');
  await expect(coaching.getByRole('button', { name: 'مش مناسب' })).toHaveAttribute('aria-pressed', 'true');

  await coaching.getByRole('button', { name: 'أشوفه في تمرينة' }).click();
  await coaching.getByLabel('اليوم والساعة').fill(`${new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10)}T18:00`);
  await coaching.getByLabel('المكان بالتفصيل').fill('ملعب المدرسة');
  // Going back by mistake keeps what was written.
  await coaching.goBack();
  await coaching.getByRole('button', { name: 'أشوفه في تمرينة' }).click();
  await expect(coaching.getByText('رجّعنالك اللي كنت كاتبه')).toBeVisible();
  await expect(coaching.getByLabel('المكان بالتفصيل')).toHaveValue('ملعب المدرسة');
  await coaching.getByLabel('مين يستلم من الأهل ويرجّع لهم').fill('إداري السلة');
  await coaching.getByRole('button', { name: 'ابعت الدعوة للنادي' }).click();
  await expect(coaching.getByRole('button', { name: 'أشوفه في تمرينة' })).toHaveAttribute('aria-pressed', 'true');

  const club = await signIn(browser, officer);
  await club.getByRole('link', { name: new RegExp(`${name}.*مستنية تأكيد النادي`) }).click();
  await club.getByRole('button', { name: 'أكد الدعوة عن النادي' }).click();
  await expect(club.getByText('مستنية ولي الأمر')).toBeVisible();

  await guardian.goto(new URL(club.url()).pathname);
  await expect(guardian.getByText('ملعب المدرسة')).toBeVisible();
  // The number is not shared unless the box is ticked. With the keyboard, to see where it goes when the button disappears.
  await guardian.getByRole('button', { name: `موافق إن ${name} يروح` }).focus();
  await guardian.keyboard.press('Enter');
  await expect(guardian.getByRole('dialog')).toContainText('المكان: ملعب المدرسة');
  await guardian.getByRole('dialog').getByRole('button', { name: 'أيوه، موافق' }).press('Enter');
  await expect(guardian.getByText('مؤكدة')).toBeVisible();
  await expect(guardian.locator('main')).toBeFocused();
  await club.reload();
  await expect(club.getByText('مؤكدة')).toBeVisible();
  await expect(club.getByRole('link', { name: /كلّم ولي الأمر/ })).toHaveCount(0);

  await coaching.goto(new URL(club.url()).pathname);
  await coaching.getByRole('link', { name: 'غيّر الميعاد أو المكان' }).click();
  await coaching.getByLabel('المكان بالتفصيل').fill('شقة في شارع تاني');
  await coaching.getByRole('button', { name: 'ابعت التغيير للنادي' }).click();
  await coaching.getByRole('button', { name: 'الغي الدعوة' }).click();
  await answer(coaching, 'الغي الدعوة', 'كلّمني على ٠١٩٠٠٠٠٠٠٩٩');
  await expect(coaching.getByText('مفيش تمرينة.', { exact: true })).toBeVisible();
  await guardian.reload();
  await expect(guardian.getByText('مفيش تمرينة، ما تروحوش')).toBeVisible();
  const seen = await guardian.locator('main').innerText();
  expect(seen).not.toMatch(/شقة|كلّمني|٠١٩٠٠٠٠٠٠٩٩/);
  await expect(guardian.getByText('المدرب لغى الدعوة')).toBeVisible();
  await expect(guardian.getByRole('link', { name: /كلّم النادي/ })).toHaveAttribute('href', /^tel:/);
  await look(guardian, '50-cancelled');
  await guardian.goto('/invitations');
  await expect(guardian.getByRole('link', { name: new RegExp(name) })).toContainText('مفيش تمرينة');

  // A girl is spoken of as a girl. The made-up players are all boys, so one answer is changed on its way.
  await coaching.route('**/v1/needs/*/players', async (route) => {
    const answer = await route.fetch();
    const list = ((await answer.json()) as object[]).map((c) => ({ ...c, category: 'girls' }));
    await route.fulfill({ response: answer, json: list });
  });
  await coaching.goto('/needs');
  await coaching.getByRole('link', { name: new RegExp(place) }).click();
  await coaching.getByRole('link', { name: new RegExp(name) }).click();
  for (const words of ['أشوفها في تمرينة', 'أحفظها لبعدين', 'مش مناسبة']) await expect(coaching.getByRole('button', { name: words })).toBeVisible();
  await expect(coaching.getByText('كلام اللاعبة')).toBeVisible();
  await look(coaching, '53-a-girl');
  await coaching.unroute('**/v1/needs/*/players');
  await coaching.goto('/account');
  await coaching.getByRole('button', { name: 'امسح حسابي' }).click();
  await expect(coaching.getByRole('dialog')).toContainText('الدعوات اللي بعتها هتتلغي');
  await answer(coaching, 'رجوع');

  await coaching.goto('/needs');
  await coaching.getByRole('link', { name: new RegExp(place) }).click();
  await coaching.getByRole('button', { name: 'اقفل الاحتياج' }).click();
  await answer(coaching, 'اقفله');
  await expect(coaching.getByText('اتقفل')).toBeVisible();
  await expect(coaching.getByRole('link', { name: new RegExp(place) })).toHaveCount(0);
});

test('a card survives a lost session', async () => {
  await guardian.goto('/players/new');
  await guardian.getByLabel('بنات').check();
  await expect(guardian.getByLabel('لعبت فين وفي أنهي مواسم')).toBeVisible();
  await guardian.getByLabel('الاسم الأول').fill('كارت للمسح');
  await guardian.getByLabel('تاريخ الميلاد').fill(`${new Date().getFullYear() - 13}-01-01`);
  await guardian.getByRole('group', { name: 'المركز الأساسي' }).getByLabel(/جناح$/).check();
  await guardian.getByLabel('مش عارف الطول').check();
  await guardian.getByLabel('لعبت فين وفي أنهي مواسم').fill('أول مرة');
  await guardian.getByLabel('حرة').check();
  await guardian.getByLabel('المحافظة').selectOption('الجيزة');
  await guardian.context().clearCookies();
  await guardian.getByRole('button', { name: 'احفظ الكارت' }).click();
  await expect(guardian).toHaveURL('/login?next=%2Fplayers%2Fnew');
  await enter(guardian, guardian1);
  await expect(guardian.getByLabel('الاسم الأول')).toHaveValue('كارت للمسح');
  await look(guardian, '51-kept');
  await guardian.getByRole('button', { name: 'احفظ الكارت' }).click();
  await expect(guardian.getByRole('heading', { name: 'كارت كارت للمسح' })).toBeVisible();
  await expect(guardian.getByText('فاضل خطوتين')).toBeVisible();
  await look(guardian, '52-steps-left');
});

test('a chosen part stays when the upload could not start, and a missing part of the site does not end it', async () => {
  await guardian.goto('/players');
  await guardian.getByRole('link', { name: /كارت للمسح/ }).click();
  await guardian.getByRole('link', { name: 'ضيف فيديو' }).click();
  await guardian.getByRole('button', { name: 'قريت وموافق' }).click();
  await expect(guardian.getByLabel('اختار فيديو')).toBeAttached();
  // The page of reports was never opened here, and now there is no connection to fetch it.
  await guardian.goto('/account');
  await guardian.context().setOffline(true);
  await guardian.getByRole('link', { name: /بلاغاتي/ }).click();
  await expect(guardian.getByText('مفيش اتصال بالسيرفر')).toBeVisible();
  await guardian.waitForTimeout(500); // Time for a wrong reload.
  await expect(guardian.getByText('مفيش اتصال بالسيرفر')).toBeVisible();
  await guardian.context().setOffline(false);
  await guardian.getByRole('button', { name: 'جرّب تاني' }).click();
  await expect(guardian.getByText('مفيش بلاغات ولا حظر')).toBeVisible();

  await guardian.goto('/players');
  await guardian.getByRole('link', { name: /كارت للمسح/ }).click();
  await guardian.getByRole('link', { name: 'ضيف فيديو' }).click();
  await guardian.getByLabel('اختار فيديو').setInputFiles(clip('phone', 20));
  await guardian.getByLabel(/^لحد/).fill('9000');
  await guardian.getByLabel(/^من/).fill('4000');
  await guardian.getByLabel('تمرين', { exact: true }).check();
  let down = true;
  await guardian.context().route(/\/v1\/players\/[^/]+\/videos$/, (route) => (down ? route.abort() : route.continue()));
  await guardian.context().route(/:8333\//, (route) => route.abort());
  await guardian.getByRole('button', { name: 'ارفع ٠:٠٥ دقيقة' }).click();
  await expect(guardian.getByText('مفيش اتصال بالسيرفر')).toBeVisible({ timeout: 40_000 });
  await expect(guardian.getByLabel(/^من/)).toHaveValue('4000');
  down = false;
  await guardian.getByRole('button', { name: 'ارفع ٠:٠٥ دقيقة' }).click();
  await expect(guardian.getByText('النت واقف')).toBeVisible({ timeout: 40_000 });
  expect(await clipsHere(guardian)).toBe(1);
});

test('signing out leaves nothing of the family on a shared phone', async () => {
  const second = await guardian.context().newPage();
  await second.goto('/players');
  await expect(second.getByRole('heading', { name: 'كارت للمسح' })).toBeVisible();
  await guardian.goto('/players/new');
  await guardian.getByLabel('الاسم الأول').fill('سر');
  await guardian.goto('/account');
  // The answer gets lost, so the person presses again.
  let lose = true;
  await guardian.route('**/v1/auth/logout', async (route) => {
    if (!lose) return route.continue();
    lose = false;
    await route.fetch();
    await route.abort();
  });
  await guardian.getByRole('button', { name: 'خروج', exact: true }).click();
  await expect(guardian.getByText('مفيش اتصال بالسيرفر')).toBeVisible();
  await guardian.getByRole('button', { name: 'خروج', exact: true }).click();
  await expect(guardian).toHaveURL('/login');
  await expect(second).toHaveURL('/login');
  expect(await clipsHere(guardian)).toBe(0);
  expect(await guardian.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith('draft:')))).toEqual([]);
  await second.close();
});

test('a tab left open never saves the words of one person under another', async ({ browser }) => {
  guardian = await signIn(browser, guardian1);
  const other = await guardian.context().newPage();
  await other.goto('/players/new');
  await other.getByLabel('الاسم الأول').fill('طفل الأول');
  // The session goes without a word to the other tab, and somebody else signs in.
  session = await guardian.context().cookies();
  await guardian.context().clearCookies();
  await guardian.goto('/login');
  await enter(guardian, guardian2);
  await expect(guardian.getByRole('link', { name: 'حسابي' })).toBeAttached();
  await expect(other).toHaveURL('/players');
  await other.goto('/players/new');
  await expect(other.getByLabel('الاسم الأول')).toHaveValue('');

  // Nor a report, which asks before it is left, but not when somebody else is here.
  const write = async (page: Page) => {
    await page.goto('/reports');
    await page.getByRole('link', { name: 'بلّغ عن مشكلة' }).click();
    await page.getByLabel('تصرف مش مناسب').check();
    await page.getByLabel('إيه اللي حصل').fill('كلام اللي قبله');
  };
  await write(other);
  other.on('dialog', (dialog) => void dialog.dismiss()); // The browser's own question, answered with "stay".
  await guardian.evaluate(() => localStorage.setItem('here', 'somebody else'));
  await expect(other).toHaveURL('/players');
  // Going back twice and then leaving.
  await write(other);
  await other.evaluate(() => history.back());
  await expect(other.getByRole('dialog')).toBeVisible();
  await other.evaluate(() => history.back());
  await answer(other, 'اخرج');
  await expect(other.getByLabel('إيه اللي حصل')).toHaveCount(0);

  // Two people, or two phones, on one card.
  const [card] = (await (await guardian.request.get('/v1/players')).json()) as { id: string }[];
  await guardian.goto(`/players/${card!.id}/edit`);
  await guardian.getByLabel('أقوى حاجة', { exact: true }).fill('الدفاع');
  await other.goto(`/players/${card!.id}/edit`);
  await other.getByLabel('بيشتغل على تحسين إيه').fill('التسديد');
  await other.getByRole('button', { name: 'احفظ الكارت' }).click();
  await expect(other).toHaveURL(`/players/${card!.id}`);
  await guardian.getByRole('button', { name: 'احفظ الكارت' }).click();
  await expect(guardian.getByText('الكارت اتعدّل من مكان تاني')).toBeVisible();
  await guardian.getByRole('button', { name: /هات الكارت الجديد/ }).click();
  await expect(guardian.getByLabel('بيشتغل على تحسين إيه')).toHaveValue('التسديد');
});

test('a lost answer never makes two of the same card', async () => {
  const before = ((await (await guardian.request.get('/v1/players')).json()) as unknown[]).length;
  await guardian.goto('/players/new');
  await guardian.getByLabel('الاسم الأول').fill('مرة واحدة');
  await guardian.getByLabel('تاريخ الميلاد').fill(`${new Date().getFullYear() - 13}-01-01`);
  await guardian.getByLabel('بنين').check();
  await guardian
    .getByRole('group', { name: 'المركز الأساسي' })
    .getByLabel(/ارتكاز$/)
    .check();
  await guardian.getByLabel('مش عارف الطول').check();
  await guardian.getByLabel('لعب فين وفي أنهي مواسم').fill('أول مرة');
  await guardian.getByLabel('حر', { exact: true }).check();
  await guardian.getByLabel('المحافظة').selectOption('الجيزة');
  let lose = true;
  await guardian.route('**/v1/players', async (route) => {
    if (route.request().method() !== 'POST' || !lose) return route.continue();
    lose = false;
    await route.fetch();
    await route.abort();
  });
  await guardian.getByRole('button', { name: 'احفظ الكارت' }).click();
  await expect(guardian.getByText('مفيش اتصال بالسيرفر')).toBeVisible();
  await guardian.getByRole('button', { name: 'احفظ الكارت' }).click();
  await expect(guardian.getByRole('heading', { name: 'كارت مرة واحدة' })).toBeVisible();
  expect(((await (await guardian.request.get('/v1/players')).json()) as unknown[]).length).toBe(before + 1);
  await guardian.request.delete(`/v1${new URL(guardian.url()).pathname}`, { headers: { origin: new URL(guardian.url()).origin } });
});

test('a card and an account can be deleted', async ({ browser }) => {
  const context = await browser.newContext();
  await context.addCookies(session);
  guardian = await context.newPage();
  await guardian.goto('/players');
  await guardian.getByRole('link', { name: /كارت للمسح/ }).click();
  await guardian.getByRole('button', { name: 'امسح كارت كارت للمسح' }).click();
  await answer(guardian, 'امسح الكارت');
  await expect(guardian).toHaveURL('/players');
  await expect(guardian.getByRole('heading', { name: 'كارت للمسح' })).toHaveCount(0);
  await guardian.goto('/account');
  await guardian.getByRole('button', { name: 'امسح حسابي' }).click();
  await expect(guardian.getByRole('dialog')).toContainText('كروت اللاعيبة وصورهم وفيديوهاتهم');
  await answer(guardian, 'امسح كل حاجة');
  await expect(guardian).toHaveURL('/login');
  expect((await guardian.request.get('/v1/me')).status()).toBe(401);
});
