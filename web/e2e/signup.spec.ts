import { expect, test, type Browser, type Page } from '@playwright/test';
import { answer, coach2, comeBack, enrolCode, enter, fingerprint, forgetCodes, look, officer, reviewer, signIn } from './helpers';

test.beforeEach(forgetCodes);

// A player signs up alone, and the guardian answers from a link. Egypt has no 019 numbers.
test.describe.configure({ mode: 'serial' });

const born = (years: number) => `${new Date().getFullYear() - years}-01-01`;
let player: Page, guardian: Page, checking: Page;

/** A phone that belongs to nobody yet. */
async function phone(browser: Browser, english = false) {
  const page = await (await browser.newContext()).newPage();
  page.on('pageerror', (e) => {
    throw e;
  });
  if (english) await page.addInitScript(() => localStorage.setItem('lang', 'en'));
  return page;
}
const code = async (page: Page) => (await page.getByText(/نسخة تطوير|Development version/).textContent())!.slice(-6);

async function signUp(page: Page, name: string, own: string, theirs: string, years = 14) {
  await page.goto('/signup');
  await page.getByLabel('اسمك الأول').fill(name);
  await page.getByLabel('تاريخ ميلادك').fill(born(years));
  await page.getByLabel('رقم موبايلك').fill(own);
  await page.getByLabel('رقم موبايل ولي أمرك').fill(theirs);
  await page.getByRole('button', { name: 'ابعت لي الكود' }).click();
  await page.getByLabel('الكود', { exact: true }).fill(await code(page));
  await page.getByRole('button', { name: 'ابعت لولي أمري' }).click();
  await expect(page.getByRole('heading', { name: 'مستنيين موافقة ولي أمرك' })).toBeVisible();
  return (await page.locator('.link').textContent())!;
}
async function approve(page: Page, link: string, name: string) {
  await page.goto(link);
  await page.getByLabel('اسمك').fill(name);
  await page.getByLabel('الأم', { exact: true }).check();
  await page.getByLabel('أنا ولي الأمر').check();
  await page.getByRole('button', { name: 'موافق، ابعت لي كود التأكيد' }).click();
  await page.getByLabel('الكود', { exact: true }).fill(await code(page));
  await page.getByRole('button', { name: 'أكّد الموافقة' }).click();
}

test('a player signs up and can only wait', async ({ browser }) => {
  player = await phone(browser);
  await player.goto('/');
  await player.getByRole('link', { name: 'أنا لاعب: افتح حساب' }).click();
  await player.getByRole('button', { name: 'ابعت لي الكود' }).click();
  await expect(player.getByText('اكتب اسمك الأول')).toBeVisible();
  await player.getByLabel('اسمك الأول').fill('سليم');
  await player.getByLabel('تاريخ ميلادك').fill(born(11));
  await expect(player.getByText('ولي الأمر هو اللي بيفتح الحساب')).toBeVisible();
  await expect(player.getByRole('button', { name: 'ابعت لي الكود' })).toBeDisabled();
  await player.getByLabel('تاريخ ميلادك').fill(born(14));
  await player.getByLabel('رقم موبايلك').fill('01900000101');
  await player.getByLabel('رقم موبايل ولي أمرك').fill('01900000101');
  await player.getByRole('button', { name: 'ابعت لي الكود' }).click();
  await expect(player.getByText('ده نفس رقمك')).toBeVisible();
  await look(player, '60-sign-up');

  const first = await signUp(player, 'سليم', '01900000101', '01900000199');
  await expect(player.getByText(/(بعتنا|بنبعت) له رسالة.*آخره ١٩٩/)).toBeVisible();
  await expect(player.getByText('٠١٩٠٠٠٠٠١٩٩')).toHaveCount(0); // Mostly hidden.
  await expect(player.getByText('أي حد يفتحه هيشوف اسمك الأول وسنك')).toBeVisible();
  await look(player, '61-waiting');
  // Nothing else opens.
  for (const path of ['/players', '/invitations', '/account', '/']) {
    await player.goto(path);
    await expect(player).toHaveURL('/waiting');
  }
  // One correction, and the first link stops working.
  await player.getByRole('button', { name: 'الرقم غلط؟ صلّحه' }).click();
  await player.getByLabel('الرقم الصح لولي أمرك').fill('01900000102');
  await player.getByRole('button', { name: 'احفظ الرقم الجديد' }).click();
  await expect(player.getByText('صلّحت الرقم قبل كده')).toBeVisible();
  await expect(player.locator('.link')).not.toHaveText(first);
  guardian = await phone(browser);
  await guardian.goto(first);
  await expect(guardian.getByRole('heading', { name: 'اللينك ده خلص' })).toBeVisible();
  await look(guardian, '62-link-over');
  await guardian.goto('/approve#short');
  await expect(guardian.getByRole('heading', { name: 'اللينك ناقص' })).toBeVisible();
});

test('the guardian reads, agrees with a code, and the player goes on', async () => {
  const link = (await player.locator('.link').textContent())!;
  await guardian.goto(link);
  await expect(guardian.getByRole('heading', { name: 'محتاجين موافقتك على حساب سليم' })).toBeVisible();
  await expect(guardian.getByLabel('أنا ولي الأمر')).not.toBeChecked();
  await look(guardian, '63-guardian');
  await guardian.getByRole('button', { name: 'موافق، ابعت لي كود التأكيد' }).click();
  await expect(guardian.getByText('علّم إنك قريت وموافق الأول')).toBeVisible();
  await guardian.getByLabel('اسمك').fill('ولي أمر تجريبي');
  await guardian.getByLabel('الأب').check();
  await guardian.getByLabel('أنا ولي الأمر').check();
  await guardian.getByRole('button', { name: 'موافق، ابعت لي كود التأكيد' }).click();
  await expect(guardian.getByRole('heading', { name: 'آخر خطوة: الكود' })).toBeVisible();
  // They leave to read the message, and WhatsApp's browser loads the page again.
  await guardian.reload();
  await expect(guardian.getByRole('heading', { name: 'آخر خطوة: الكود' })).toBeVisible();
  await look(guardian, '64-guardian-code');
  await guardian.getByLabel('الكود', { exact: true }).fill('000000');
  await guardian.getByRole('button', { name: 'أكّد الموافقة' }).click();
  await expect(guardian.getByRole('status')).toContainText('الكود غلط');
  // The answer gets lost on the way, though the server took the yes.
  await guardian.route('**/approve', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await guardian.getByLabel('الكود', { exact: true }).fill(await code(guardian));
  await guardian.getByRole('button', { name: 'أكّد الموافقة' }).click();
  await expect(guardian.getByRole('status')).toContainText(/النت|السيرفر/);
  await guardian.unroute('**/approve');
  await guardian.getByRole('button', { name: 'أكّد الموافقة' }).click();
  await expect(guardian.getByText('وصلتنا موافقتك، شكرًا')).toBeVisible();
  await expect(guardian.getByText('لما اللاعب يعمل كارته')).toBeVisible();
  await look(guardian, '65-agreed');

  await comeBack(player);
  await expect(player.getByRole('link', { name: 'اعمل كارتي' })).toBeVisible();
  await player.getByRole('link', { name: 'اعمل كارتي' }).click();
  await expect(player.getByLabel('الاسم الأول')).toHaveValue('سليم');
  await expect(player.getByLabel('تاريخ الميلاد')).toHaveValue(born(14));
  await expect(player.getByLabel('تاريخ الميلاد')).not.toBeEditable();
  await player.getByLabel('بنين').check();
  await player
    .getByRole('group', { name: 'المركز الأساسي' })
    .getByLabel(/ارتكاز$/)
    .check();
  await player.getByLabel('الطول بالسنتي').fill('186');
  await player.getByLabel('لعب فين وفي أنهي مواسم').fill('أكاديمية موسمين');
  await player.getByLabel('حر').check();
  await player.getByLabel('المحافظة').selectOption('الجيزة');
  await look(player, '66-own-card');
  await player.getByRole('button', { name: 'احفظ الكارت' }).click();
  await expect(player.getByRole('heading', { name: 'كارتي' }).first()).toBeAttached();
  await expect(player.getByText('ولي أمرك يوافق على عرض الكارت والفيديو')).toBeVisible();
  // What only the guardian may do isn't there.
  for (const name of ['ابعت الكارت للمراجعة', 'اقرا وقرر', /امسح كارت/])
    await expect(player.getByRole('button', { name }).or(player.getByRole('link', { name }))).toHaveCount(0);
  await expect(player.getByRole('link', { name: 'ضيف فيديو' })).toHaveAttribute('href', /clip$/);
  await look(player, '67-my-card');
  await player.goto('/account');
  await player.getByRole('button', { name: 'امسح حسابي' }).click();
  await expect(player.getByRole('dialog')).toContainText('ولي أمرك هيعرف');
  await answer(player, 'رجوع');
});

test('the card waits for a second yes and for the call', async ({ browser }) => {
  await guardian.goto('/notices');
  await guardian.getByRole('link', { name: /اللاعب عمل كارته/ }).click();
  await guardian.getByRole('link', { name: 'ابعت الكارت للمراجعة' }).click();
  await guardian.getByRole('button', { name: 'قريت وموافق، ابعت الكارت' }).click();
  await expect(guardian.getByText('عند المراجع').first()).toBeVisible();
  await guardian.getByRole('link', { name: /حساب سليم/ }).click();
  await expect(guardian.getByText('مفتوح', { exact: true })).toBeVisible();
  await look(guardian, '68-the-account');

  checking = await signIn(browser, reviewer, '/', (page) => fingerprint(page));
  // The first passkey of all needs no code. Another one does.
  const lost = checking.getByRole('button', { name: 'المفتاح ضاع مني' }),
    device = checking.getByLabel('اسم الجهاز');
  await expect(lost.or(device)).toBeVisible();
  if (await lost.isVisible()) {
    await lost.click();
    await checking.getByLabel('كود التفعيل').fill(enrolCode(reviewer));
  }
  await device.fill('موبايل');
  await checking.getByRole('button', { name: 'اعمل مفتاح دخول' }).click();
  const card = checking.locator('section.box').filter({ hasText: 'سليم' });
  await expect(card.getByText('اللاعب سجّل بنفسه')).toBeVisible();
  await card.getByRole('button', { name: /انشر الكارت/ }).click();
  await expect(checking.getByRole('status')).toContainText('كلّم ولي الأمر الأول');
  await look(checking, '69-review-own');
  await card.getByRole('button', { name: 'كلّمته، سجّل المكالمة' }).click();
  await answer(checking, 'أيوه، سجّل المكالمة');
  await expect(card.getByText('اتسجّلت')).toBeVisible();
  await card.getByRole('button', { name: /انشر الكارت/ }).click();
  await expect(card).toHaveCount(0);
  await player.goto('/');
  await expect(player.getByText('ظاهر للمدربين').first()).toBeVisible();
});

test('the player reads an invitation without phones, and only the guardian answers', async ({ browser }) => {
  const coaching = await signIn(browser, coach2),
    club = await signIn(browser, officer);
  /** The coach's own steps are tested elsewhere, so here they go straight to the server. */
  const post = (page: Page, path: string, body: object) =>
    page.evaluate(
      async ([path, body]) => {
        const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
        if (!r.ok) throw new Error(await r.text());
        return (await r.json()) as { id: string; revision: number };
      },
      [path, JSON.stringify(body)] as const,
    );
  const me = (await (await coaching.request.get('/v1/me')).json()) as { mandates: { club_id: string }[] },
    [card] = (await (await player.request.get('/v1/players')).json()) as { id: string }[];
  const need = await post(coaching, '/v1/needs', { club_id: me.mandates[0]!.club_id, category: 'boys', position: 'center', min_age: 10, max_age: 17 });
  const sent = await post(coaching, '/v1/invitations', {
    need_id: need.id,
    player_id: card!.id,
    starts_at: new Date(Date.now() + 5 * 86_400_000).toISOString(),
    venue: 'الصالة المغطاة',
    handover: 'إداري السلة عند البوابة',
    cost_note: 'مفيش',
  });
  await player.goto('/invitations');
  await expect(player.getByText('مفيش دعوات لسه')).toBeVisible(); // The club has not confirmed it.
  await post(club, `/v1/invitations/${sent.id}/club-decision`, { revision: sent.revision, approve: true, reason: '' });
  await player.goto(`/invitations/${sent.id}`);
  await expect(player.getByText('ولي أمرك هو اللي بيرد على الدعوة')).toBeVisible();
  await expect(player.getByText('الصالة المغطاة')).toBeVisible();
  await expect(player.locator('a[href^="tel:"]')).toHaveCount(0);
  for (const name of [/موافق/, 'الغي الدعوة', /احظر/]) await expect(player.getByRole('button', { name }).or(player.getByRole('link', { name }))).toHaveCount(0);
  await look(player, '75-own-invitation');
  await guardian.goto(`/invitations/${sent.id}`);
  await guardian.getByRole('button', { name: 'موافق إن سليم يروح' }).click();
  await answer(guardian, 'أيوه، موافق');
  await expect(guardian.getByText('مؤكدة')).toBeVisible();
  await player.reload();
  await expect(player.getByText('مؤكدة')).toBeVisible();
});

test("a yes on the player's own phone waits for a call, and signs no guardian in there", async ({ browser }) => {
  const same = await phone(browser);
  const link = await signUp(same, 'ياسين', '01900000103', '01900000104');
  await same.goto(link);
  await expect(same.getByText('فيه لاعب دخل من الموبايل ده')).toBeVisible();
  await approve(same, link, 'أم تجريبية');
  await expect(same.getByRole('heading', { name: 'شكرًا، وصلتنا موافقتك' })).toBeVisible();
  expect(((await (await same.request.get('/v1/me')).json()) as { player_account?: string }).player_account).toBe('held');
  await look(same, '70-same-phone');
  await same.goto('/');
  await expect(same.getByRole('heading', { name: 'ولي أمرك وافق' })).toBeVisible();
  await look(same, '71-held');

  await checking.goto('/review');
  await checking.getByRole('link', { name: /حسابات مستنية مكالمة/ }).click();
  // Other tests may have left approvals here too.
  await expect(checking.locator('section.box').filter({ hasText: 'ياسين' }).getByText('الموافقة جت من نفس الجهاز')).toBeVisible();
  await look(checking, '72-approvals');
  await checking.getByRole('button', { name: 'افتح حساب ياسين', exact: true }).click();
  await answer(checking, 'أيوه، افتح الحساب');
  await expect(checking.getByRole('button', { name: 'افتح حساب ياسين', exact: true })).toHaveCount(0);
  await comeBack(same);
  await expect(same.getByRole('link', { name: 'اعمل كارتي' })).toBeVisible();
  await checking.goto('/people');
  await checking.getByLabel('دوّر بالاسم').fill('ولي أمر تجريبي');
  await checking.getByRole('link', { name: /ولي أمر تجريبي \+/ }).click();
  await expect(checking.getByRole('heading', { name: 'سليم' })).toBeVisible();
  await look(checking, '73-person');
});

test('a no erases everything, and the player hears it in neutral words', async ({ browser }) => {
  const child = await phone(browser),
    parent = await phone(browser);
  const link = await signUp(child, 'مروان', '01900000105', '01900000106');
  await parent.goto(link);
  await parent.getByRole('button', { name: 'ما أعرفش اللاعب ده' }).click();
  await answer(parent, 'أيوه، ما أعرفوش');
  await expect(parent.getByRole('heading', { name: 'تمام، رفضت الطلب' })).toBeVisible();
  await parent.reload(); // WhatsApp's browser does it by itself.
  await expect(parent.getByRole('heading', { name: 'تمام، رفضت الطلب' })).toBeVisible();
  await comeBack(child);
  await expect(child).toHaveURL(/login/);
  await expect(child.getByText('حسابك مش مفتوح هنا')).toBeVisible();
  await look(child, '74-closed');
  const kept = await child.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
  expect(kept).not.toMatch(/مروان|190000010/);
  await child.getByRole('button', { name: 'تمام' }).click();
  await child.reload();
  await expect(child.getByText('حسابك مش مفتوح هنا')).toHaveCount(0);

  // The player can also call it off. That needs no explanation afterwards.
  await signUp(child, 'مروان', '01900000107', '01900000108');
  await child.getByRole('button', { name: 'الغي الطلب وامسح بياناتي' }).click();
  await answer(child, 'الغي الطلب');
  await expect(child).toHaveURL('/login');
  await expect(child.getByText('حسابك مش مفتوح هنا')).toHaveCount(0);
});

test('the guardian withdraws, and the player is out', async () => {
  await guardian.goto('/players');
  await guardian.getByRole('link', { name: /افتح الكارت/ }).click();
  await guardian.getByRole('link', { name: /حساب سليم/ }).click();
  await guardian.getByRole('button', { name: 'اسحب موافقتي وامسح الحساب' }).click();
  await answer(guardian, 'اسحب وامسح كل حاجة');
  await expect(guardian.getByText('لسه مفيش لاعيبة')).toBeVisible();
  await player.goto('/players');
  await expect(player).toHaveURL(/login/);
  await expect(player.getByText('حسابك مش مفتوح هنا')).toBeVisible();
});

test('sign-up, waiting and the approval in English', async ({ browser }) => {
  const child = await phone(browser, true),
    parent = await phone(browser, true);
  const clean = async (page: Page, name: string) => {
    expect(((await page.locator('main').innerText()).match(/[\u0600-\u06ff]+/g) ?? []).join(' '), name).toBe('');
    await look(page, name);
  };
  await child.goto('/signup');
  await clean(child, 'en-60-sign-up');
  await child.getByLabel('Your first name').fill('Omar');
  await child.getByLabel('Your date of birth').fill(born(15));
  await child.getByLabel('Your mobile number', { exact: true }).fill('01900000109');
  await child.getByLabel("Your guardian's mobile number").fill('01900000110');
  await child.getByRole('button', { name: 'Send me the code' }).click();
  await child.getByLabel('Code', { exact: true }).fill(await code(child));
  await child.getByRole('button', { name: 'Ask my guardian' }).click();
  await expect(child.getByRole('heading', { name: 'Waiting for your guardian to agree' })).toBeVisible();
  await clean(child, 'en-61-waiting');
  await parent.goto((await child.locator('.link').textContent())!);
  await expect(parent.getByRole('heading', { name: "We need your approval for Omar's account" })).toBeVisible();
  await clean(parent, 'en-63-guardian');
});
