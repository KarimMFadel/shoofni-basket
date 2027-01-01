import { expect, test, type Browser, type Page } from '@playwright/test';
import { answer, coach2, comeBack, forgetCodes, guardian1, guardian2, look, officer, reviewerIn, signIn, sql, acceptTerms } from './helpers';

// Players of 18 and over, who answer for themselves, and the birthday between the two. Egypt has no 019 numbers.
test.beforeEach(forgetCodes);
test.describe.configure({ mode: 'serial' });

const born = (years: number) => `${new Date().getFullYear() - years}-01-01`;
const open = async (browser: Browser, english = false) => {
  const page = await (await browser.newContext()).newPage();
  page.on('pageerror', (e) => {
    throw e;
  });
  if (english) await page.addInitScript(() => localStorage.setItem('lang', 'en'));
  return page;
};
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const link = (page: Page, name: string | RegExp) => page.getByRole('link', { name });
const code = async (page: Page) => (await page.getByText(/نسخة تطوير|Development version/).textContent())!.slice(-6);
const next = (page: Page) => page.getByRole('button', { name: 'كمّل', exact: true }).click();
/** The steps of others, tested elsewhere, go straight to the server. */
const post = (page: Page, path: string, body: object) =>
  page.evaluate(
    async ([path, body]) => {
      const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      if (!r.ok) throw new Error(await r.text());
      return (await r.json()) as { id: string; revision: number };
    },
    [path, JSON.stringify(body)] as const,
  );

async function adultSignsUp(page: Page, name: string, own: string, years = 24) {
  await page.goto('/signup');
  await expect(page.getByLabel('اسمك الأول').or(page.getByLabel('رقم موبايلك'))).toBeVisible();
  const back = button(page, 'ارجع للاسم'); // What was written before is still here.
  if (await back.isVisible()) await back.click();
  await page.getByLabel('اسمك الأول').fill(name);
  await page.getByLabel('تاريخ ميلادك').fill(born(years));
  await next(page);
  await page.getByLabel('رقم موبايلك').fill(own);
  await expect(page.getByLabel('رقم موبايل ولي أمرك')).toHaveCount(0);
  await page.getByLabel('قريت الموافقة').check();
  await button(page, 'ابعت لي الكود').click();
  await page.getByLabel('الكود', { exact: true }).fill(await code(page));
  await button(page, 'افتح حسابي').click();
}
async function makeCard(page: Page) {
  await link(page, 'اعمل كارتي').click();
  await page.getByLabel('بنين').check();
  await page
    .getByRole('group', { name: 'المركز الأساسي' })
    .getByLabel(/ارتكاز$/)
    .check();
  const also = page.getByRole('group', { name: 'بيلعب كمان في' });
  await expect(also.getByLabel('ارتكاز')).toHaveCount(0); // The main one isn't offered again.
  await also.getByLabel('جناح قوي').check();
  await also.getByLabel('صانع ألعاب').check();
  await page.getByLabel('إنستجرام').fill('https://example.org/karam');
  await page.getByLabel('الطول بالسنتي').fill('201');
  await page.getByLabel('الوزن بالكيلو').fill('٩٥');
  await page.getByLabel('لعب فين وفي أنهي مواسم').fill('دوري الجامعات');
  await page.getByLabel('حر').check();
  await page.getByLabel('المحافظة').selectOption('الجيزة');
}

let adult: Page, checking: Page, coaching: Page, invitation: string;

test('an adult signs up alone, agrees for themselves and is published without a call', async ({ browser }) => {
  adult = await open(browser);
  await adult.goto('/signup');
  await adult.getByLabel('اسمك الأول').fill('كرم');
  await adult.getByLabel('تاريخ ميلادك').fill(born(24));
  await next(adult);
  await button(adult, 'ابعت لي الكود').click();
  await expect(adult.getByText('علّم إنك قريت وموافق الأول')).toBeVisible();
  await look(adult, '81-adult-sign-up');
  await adultSignsUp(adult, 'كرم', '01900000201');
  await expect(link(adult, 'اعمل كارتي')).toBeVisible();
  await expect(adult.getByText(/ولي أمر/)).toHaveCount(0);

  await makeCard(adult);
  await expect(adult.getByLabel('تاريخ الميلاد')).toHaveValue(born(24));
  await expect(adult.getByLabel('تاريخ الميلاد')).not.toBeEditable();
  await button(adult, 'احفظ الكارت').click();
  // A link to somewhere else never gets on a card. One copied from the site's own app gives its name.
  await expect(adult.getByText('اكتب اسم الحساب على إنستجرام بس')).toBeVisible();
  await adult.getByLabel('إنستجرام').fill('https://www.instagram.com/karam.ball/?igsh=abc');
  await adult.getByLabel('تيك توك').fill('@karam');
  await button(adult, 'احفظ الكارت').click();
  await expect(adult.getByText('جناح قوي، صانع ألعاب', { exact: true })).toBeVisible();
  await expect(link(adult, 'إنستجرام')).toHaveAttribute('href', 'https://www.instagram.com/karam.ball');
  await button(adult, 'شيل تيك توك').click();
  await expect(link(adult, 'تيك توك')).toHaveCount(0);
  await link(adult, 'ابعت الكارت للمراجعة').click();
  await expect(adult.getByText('عن نفسك')).toBeVisible();
  await look(adult, '82-own-consent');
  await button(adult, 'قريت وموافق، ابعت الكارت').click();
  await expect(adult.getByText('عند المراجع').first()).toBeVisible();
  await expect(adult.getByText('٩٥ كجم')).toBeVisible();
  await expect(adult.getByText(/ولي أمر/)).toHaveCount(0);
  await look(adult, '83-own-card');

  checking = await reviewerIn(browser);
  const card = checking.locator('section.box').filter({ has: button(checking, 'انشر الكارت: كارت كرم') });
  await expect(card.getByText('سجّل إنه ١٨ سنة أو أكتر')).toBeVisible();
  await expect(card.getByRole('link', { name: 'إنستجرام' })).toBeVisible();
  await expect(card.getByText('ولي الأمر', { exact: true })).toHaveCount(0);
  await look(checking, '84-review-adult');
  await card.getByRole('button', { name: /انشر الكارت/ }).click();
  await expect(card).toHaveCount(0);
});

test('a coach invites an adult without a handover, and they answer themselves', async ({ browser }) => {
  coaching = await signIn(browser, coach2);
  const club = await signIn(browser, officer);
  await coaching.goto('/needs/new');
  await expect(coaching.getByLabel('كل الأعمار')).toBeChecked();
  const me = (await (await coaching.request.get('/v1/me')).json()) as { mandates: { club_id: string }[] },
    [card] = (await (await adult.request.get('/v1/players')).json()) as { id: string }[];
  const need = await post(coaching, '/v1/needs', { club_id: me.mandates[0]!.club_id, category: 'boys', position: 'center', min_age: 0, max_age: 100 });
  await coaching.goto(`/needs/${need.id}/players/${card!.id}`);
  await expect(coaching.getByText('ولي الأمر')).toHaveCount(0);
  await look(coaching, '85-adult-candidate');
  await expect(coaching.getByText('جناح قوي، صانع ألعاب').first()).toBeVisible();
  await coaching.goto(`/needs/${need.id}/players/${card!.id}/invite`);
  await expect(coaching.getByLabel('مين يستلم من الأهل')).toHaveCount(0);
  const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  await coaching.getByLabel('اليوم والساعة').fill(`${day}T18:00`);
  await coaching.getByLabel('المكان بالتفصيل').fill('الصالة المغطاة');
  await look(coaching, '86-invite-adult');
  await button(coaching, 'ابعت الدعوة').click();
  await expect(coaching).toHaveURL(new RegExp(`${card!.id}$`));

  await club.goto('/invitations');
  await link(club, /كرم/).click();
  await expect(club.getByText('مش مستنية تأكيد منك')).toBeVisible();
  invitation = new URL(club.url()).pathname;
  await expect(club.getByText(/الأهل|ولي الأمر/)).toHaveCount(0);
  await look(club, '87-club-adult');
  await expect(club.getByText('مستنية اللاعب')).toBeVisible();

  await link(adult, 'الدعوات').first().click();
  await link(adult, /نادي المثال/).click();
  await expect(adult.getByText('نادي المثال عايز يشوفك')).toBeVisible();
  await expect(adult.getByText(/ولي أمر|يستلم/)).toHaveCount(0);
  await look(adult, '88-adult-invitation');
  await adult.getByLabel('إداري النادي يشوف رقمي').check();
  await button(adult, 'موافق أروح').click();
  await expect(adult.getByRole('dialog')).not.toContainText('يستلم');
  await answer(adult, 'أيوه، موافق');
  await expect(adult.getByText('اللاعب وافق')).toBeVisible();
  await club.reload();
  await expect(link(club, /كلّم اللاعب/)).toHaveAttribute('href', 'tel:+201900000201');
  await link(adult, /احظر المدرب/).click();
  await expect(adult.getByText('الحظر بيلغي الدعوات')).toBeVisible();
  await adult.goto(`${invitation}/report`);
  await expect(link(adult, 'كلّم ١٢٢')).toHaveAttribute('href', 'tel:122');

  // The coach doubts the age.
  await coaching.goto(`/needs/${need.id}/players/${card!.id}/report`);
  await coaching.getByLabel('شكله أصغر من ١٨ سنة').check();
  await button(coaching, 'ابعت البلاغ').click();
  await expect(coaching.getByRole('heading', { name: 'البلاغ وصل' })).toBeVisible();
});

test('the reviewer sends a player who looks younger back to wait for a guardian', async ({ browser }) => {
  await checking.goto('/people');
  await checking.getByLabel('دوّر بالاسم').fill('01900000201');
  await link(checking, /كرم/).click();
  await button(checking, /شكله أصغر من ١٨/).click();
  await button(checking, 'رجّعه يستنى').click();
  await expect(checking.getByText('اكتب تاريخ يبيّن إنه أصغر من ١٨ سنة')).toBeVisible();
  await checking.getByLabel('تاريخ الميلاد الصح').fill(born(16));
  await checking.getByLabel('السبب').fill('شكله صغير في الفيديو');
  await look(checking, '89-looks-younger');
  await button(checking, 'رجّعه يستنى').click();
  await expect(checking.getByText('لاعب، الحساب مستني ولي الأمر')).toBeVisible();
  await expect(checking.getByText('شكله صغير في الفيديو')).toBeVisible();

  await comeBack(adult);
  await expect(adult).toHaveURL('/waiting');
  await expect(adult.getByRole('heading', { name: 'حسابك محتاج موافقة ولي أمرك' })).toBeVisible();
  await expect(adult.getByText('شكله صغير')).toHaveCount(0);
  await look(adult, '90-guardian-needed');
  await adult.getByLabel('رقم موبايل ولي أمرك').fill('01900000202');
  await button(adult, 'ابعت لولي أمري').click();
  await expect(adult.getByRole('heading', { name: 'مستنيين موافقة ولي أمرك' })).toBeVisible();

  const guardian = await open(browser);
  await guardian.goto((await adult.locator('.link').textContent())!);
  await guardian.getByLabel('اسمك').fill('أب تجريبي');
  await guardian.getByLabel('الأب').check();
  await guardian.getByLabel('أنا ولي الأمر').check();
  await button(guardian, 'موافق، ابعت لي كود التأكيد').click();
  await guardian.getByLabel('الكود', { exact: true }).fill(await code(guardian));
  await button(guardian, 'أكّد الموافقة').click();
  await expect(guardian.getByText('وصلتنا موافقتك، شكرًا')).toBeVisible();
  await comeBack(adult);
  await expect(adult.getByText('ولي أمرك يوافق على عرض الكارت والفيديو')).toBeVisible();
  await expect(link(adult, 'اقرا وقرر')).toHaveCount(0);

  // Their 18th birthday.
  await link(guardian, /افتح الكارت/).click();
  await link(guardian, 'ابعت الكارت للمراجعة').click();
  await button(guardian, 'قريت وموافق، ابعت الكارت').click();
  await expect(guardian.getByText('عند المراجع').first()).toBeVisible();
  sql(`UPDATE players SET status = 'published', birth_date = '${born(18)}' WHERE first_name = 'كرم'`);
  await comeBack(adult);
  await expect(adult.getByRole('heading', { name: 'الحساب بقى بتاعك إنت' })).toBeVisible();
  await look(adult, '91-eighteen');
  await button(adult, 'موافق، افتح حسابي').click();
  await expect(adult.getByText('علّم إنك قريت وموافق الأول')).toBeVisible();
  await adult.getByLabel('قريت الموافقة').check();
  await button(adult, 'موافق، افتح حسابي').click();
  await expect(adult.getByText('مفيش حد شايف الكارت دلوقتي')).toBeVisible();
  await look(adult, '92-hidden-card');
  await link(adult, 'اقرا وقرر').first().click();
  await button(adult, 'قريت وموافق').click();
  await expect(adult.getByText('ظاهر لكل المشتركين').first()).toBeVisible();
  await expect(adult.getByText('مفيش حد شايف الكارت دلوقتي')).toHaveCount(0);
  await guardian.goto('/players');
  await expect(guardian.getByText('كرم')).toHaveCount(0);
  await guardian.goto('/notices');
  await expect(guardian.getByText('بقى مسؤول عن حسابه بنفسه')).toBeVisible();
});

test('a photo is made smaller, waits for the reviewer and then shows, and clubs are written one by one', async () => {
  const size = await adult.evaluate(() => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [3000, 2000];
    const pen = c.getContext('2d')!;
    pen.fillStyle = '#c60';
    pen.fillRect(0, 0, 3000, 2000);
    return c.toDataURL('image/png').split(',')[1]!;
  });
  await adult.goto('/players'); // A whole new page, so that the one before it can't take the file.
  await expect(adult.getByRole('heading', { name: 'الصورة' })).toBeVisible();
  await expect(adult).toHaveURL(/players\/[\w-]+$/);
  const choose = adult.locator('input[type=file]');
  await choose.setInputFiles({ name: 'note.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
  await expect(adult.getByText('الصورة دي مش نوع نقدر نفتحه')).toBeVisible();
  const sent = adult.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/photo'));
  await choose.setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(size, 'base64') });
  expect((await sent).headers()['content-type']).toBe('application/octet-stream');
  const photo = adult.getByRole('img', { name: 'صورة كرم' });
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1080);
  await look(adult, '95-photo-waits');

  await checking.goto('/review');
  await expect(checking.getByRole('img', { name: 'صورة كرم' })).toBeVisible();
  await look(checking, '96-review-photo');
  await button(checking, 'اقبل الصورة: صورة كرم').click();
  await expect(button(checking, 'اقبل الصورة: صورة كرم')).toHaveCount(0);
  await adult.reload();
  await expect(adult.locator('.face.own')).toBeVisible();
  await button(adult, 'امسح الصورة').click();
  await answer(adult, 'امسح الصورة');
  await expect(adult.locator('.face.own')).toHaveCount(0);

  await link(adult, 'عدّل').click();
  await button(adult, 'ضيف نادي').click();
  await button(adult, 'احفظ الكارت').click();
  await expect(adult.getByText('اكتب اسم النادي')).toBeVisible();
  await adult.getByLabel('اسم النادي').fill('نادي الجزيرة التجريبي');
  await adult.getByLabel('من سنة').fill('٢٠٢٠');
  await adult.getByLabel('لسنة', { exact: true }).fill('2019');
  await expect(adult.getByText('سنة الخروج قبل سنة الدخول')).toBeVisible();
  await look(adult, '97-clubs');
  await adult.getByLabel('لسنة', { exact: true }).fill('2023');
  await button(adult, 'ضيف نادي').click();
  const second = adult.getByRole('group', { name: 'نادي ٢' });
  await second.getByLabel('اسم النادي').fill('نادي النيل التجريبي');
  await second.getByLabel('من سنة').fill('2023');
  await second.getByLabel('لسه في النادي ده').check();
  await second.getByLabel('حقق إيه').fill('بطولة الجيزة');
  await button(adult, 'احفظ الكارت').click();
  await expect(adult.getByText('من ٢٠٢٠ لـ ٢٠٢٣')).toBeVisible();
  await expect(adult.getByText('من ٢٠٢٣ ولسه فيه')).toBeVisible();
  await look(adult, '98-clubs-on-card');
});

test('a yes to the older text leaves the card with coaches until a new one', async ({ browser }) => {
  const guardian = await signIn(browser, guardian1),
    [card] = (await (await guardian.request.get('/v1/players')).json()) as { id: string }[];
  sql(`UPDATE consents SET version = 1 WHERE kind = 'show_profile' AND player_id = '${card!.id}'`);
  await guardian.goto(`/players/${card!.id}`);
  await expect(guardian.getByText('الكارت ظاهر للمدربين بس')).toBeVisible();
  await look(guardian, '93-older-yes');
  await link(guardian, 'اقرا وقرر').first().click();
  await expect(guardian.getByText('مش المدربين بس')).toBeVisible();
  await button(guardian, 'قريت وموافق').click();
  await expect(guardian.getByText('ظاهر لكل المشتركين')).toBeVisible();
  await expect(guardian.getByText('الكارت ظاهر للمدربين بس')).toHaveCount(0);
});

test('the reviewer lets an adult see the cards, and shuts them out', async () => {
  await checking.goto('/review');
  await link(checking, /هاني/).click();
  await look(checking, '94-see-the-cards');
  await button(checking, 'خليه يشوف الكروت').click();
  await answer(checking, 'أيوه، يشوفها');
  await expect(checking.getByText('بيشوف كروت اللاعيبة التانيين')).toBeVisible();
  await button(checking, 'امنعه من الكروت').click();
  await expect(checking.getByText('ممنوع يشوف كروت اللاعيبة')).toBeVisible();
});

test('no photo leaves before the first yes, and a child is warned about the current club', async ({ browser }) => {
  const guardian = await signIn(browser, guardian2);
  await guardian.goto('/players/new');
  await guardian.getByLabel('الاسم الأول').fill('زين');
  await guardian.getByLabel('تاريخ الميلاد').fill(born(9));
  await guardian.getByLabel('بنين').check();
  await guardian
    .getByRole('group', { name: 'المركز الأساسي' })
    .getByLabel(/ارتكاز$/)
    .check();
  await guardian.getByLabel('مش عارف الطول').check();
  await guardian.getByLabel('لعب فين وفي أنهي مواسم').fill('أول مرة');
  await guardian.getByLabel('حر').check();
  await guardian.getByLabel('المحافظة').selectOption('الجيزة');
  await button(guardian, 'ضيف نادي').click();
  await guardian.getByLabel('اسم النادي').fill('نادي تجريبي');
  await guardian.getByLabel('من سنة').fill('2025');
  await guardian.getByLabel('لسه في النادي ده').check();
  await expect(guardian.getByText('ناديك الحالي هيظهر لكل اللي عندهم حساب')).toBeVisible();
  await button(guardian, 'احفظ الكارت').click();
  await link(guardian, 'ضيف صورة').click();
  await expect(guardian).toHaveURL(/consent\/show_profile/);
});

test('a coach can doubt the age from the card that everyone opens, and being shut out does not stop a coach', async () => {
  const [card] = (await (await coaching.request.get('/v1/cards?min_age=18')).json()).cards as { id: string }[];
  await coaching.goto(`/cards/${card!.id}/report`);
  await expect(coaching.getByLabel('شكله أصغر من ١٨ سنة')).toBeVisible();
  await expect(link(coaching, 'كلّم ١٢٢')).toBeVisible();
  const me = (await (await coaching.request.get('/v1/me')).json()) as { id: string };
  await checking.goto(`/people/${me.id}`);
  await expect(checking.getByText('بس ده مدرب')).toBeVisible();
});

test('a coach who has not accepted new terms can still call off a tryout', async () => {
  const [one] = (await (await coaching.request.get('/v1/invitations')).json()) as { id: string; state: string; over: boolean }[];
  sql(`UPDATE invitations SET state = 'accepted' WHERE id = '${one!.id}'`);
  sql(`DELETE FROM terms_accepted WHERE user_id = (SELECT coach_id FROM invitations WHERE id = '${one!.id}')`);
  await coaching.goto('/needs');
  await expect(coaching.getByRole('heading', { name: 'اقرا الشروط ووافق عشان تكمّل' })).toBeVisible();
  const off = coaching.getByRole('button', { name: /^الغي دعوة/ }),
    before = await off.count();
  expect(before).toBeGreaterThan(0);
  await off.first().click();
  await answer(coaching, 'الغي الدعوة', 'سفر مفاجئ');
  await expect(off).toHaveCount(before - 1);
  await acceptTerms(coaching, '/needs');
});

test('new terms come before the rest, and the ways out stay open', async ({ browser }) => {
  const guardian = await signIn(browser, guardian2);
  sql(`DELETE FROM terms_accepted WHERE user_id = (SELECT id FROM users WHERE phone = '+2${guardian2}')`);
  await guardian.goto('/invitations');
  await expect(guardian.getByRole('heading', { name: 'اقرا الشروط ووافق عشان تكمّل' })).toBeVisible();
  await expect(guardian.getByText('في التسويق للموقع')).toBeVisible();
  await expect(guardian.getByLabel('قريت شروط الاستخدام')).not.toBeChecked();
  await look(guardian, '100-accept-terms');
  // Hiding a card needs no yes to the terms.
  const hide = guardian.getByRole('button', { name: /^اخفي كارت/ });
  const shownNow = await hide.count();
  expect(shownNow).toBeGreaterThan(0);
  await hide.first().click();
  await answer(guardian, 'اسحب الموافقة');
  await expect(hide).toHaveCount(shownNow - 1);
  await button(guardian, 'امسح كارت زين').click();
  await answer(guardian, 'امسح');
  await expect(button(guardian, 'امسح كارت زين')).toHaveCount(0);
  await button(guardian, 'موافق، كمّل').click();
  await expect(guardian.getByText('علّم إنك قريت وموافق الأول')).toBeVisible();
  // Newer terms than the page knows: it loads again, says why, and the tick is empty.
  await guardian.route(
    '**/v1/terms/accept',
    (route) => route.fulfill({ status: 409, contentType: 'application/problem+json', body: '{"code":"terms_changed","status":409}' }),
    {
      times: 1,
    },
  );
  await guardian.getByLabel('قريت شروط الاستخدام').check();
  await button(guardian, 'موافق، كمّل').click();
  await expect(guardian.getByText('الشروط اتغيّرت من شوية')).toBeVisible();
  await expect(guardian.getByLabel('قريت شروط الاستخدام')).not.toBeChecked();
  await guardian.getByLabel('قريت شروط الاستخدام').check();
  await button(guardian, 'موافق، كمّل').click();
  await expect(guardian).toHaveURL('/invitations');
});

test('terms that change during a sign-up keep the answers and ask for the tick again', async ({ browser }) => {
  const page = await open(browser);
  await page.route('**/v1/signup', (route) => route.fulfill({ status: 409, contentType: 'application/problem+json', body: '{"code":"terms_changed","status":409}' }), {
    times: 1,
  });
  await adultSignsUp(page, 'سامي', '01900000219');
  await expect(page.getByText('الشروط اتغيّرت من شوية')).toBeVisible();
  await expect(page.getByLabel('قريت الموافقة')).not.toBeChecked();
  await expect(page.getByLabel('رقم موبايلك')).toHaveValue('01900000219');
  await page.getByLabel('قريت الموافقة').check();
  await button(page, 'ابعت لي الكود').click();
  await page.getByLabel('الكود', { exact: true }).fill(await code(page));
  await button(page, 'افتح حسابي').click();
  await expect(link(page, 'اعمل كارتي')).toBeVisible();
});

test('an older date after a younger one waits for the reviewer', async ({ browser }) => {
  const page = await open(browser);
  await page.goto('/signup');
  await page.getByLabel('اسمك الأول').fill('نور');
  await page.getByLabel('تاريخ ميلادك').fill(born(13));
  await next(page);
  await expect(page.getByLabel('رقم موبايل ولي أمرك')).toBeVisible();
  await adultSignsUp(page, 'نور', '01900000203', 19);
  await expect(page.getByRole('heading', { name: 'حسابك عند المراجع' })).toBeVisible();
  await expect(page.getByText(/ولي أمر|١٨/)).toHaveCount(0);
  await look(page, '71-held');
  await checking.goto('/review/approvals');
  const box = checking.locator('section.box').filter({ hasText: 'نور' });
  await expect(box.getByText('كتب قبلها سن أصغر من ١٨')).toBeVisible();
  await look(checking, '72-approvals');
  await box.getByRole('button', { name: /^افتح حساب/ }).click();
  await answer(checking, 'أيوه، افتح الحساب');
  await comeBack(page);
  await expect(link(page, 'اعمل كارتي')).toBeVisible();
  await page.goto('/account');
  await button(page, 'امسح حسابي').click();
  await expect(page.getByRole('dialog')).not.toContainText('ولي أمرك');
  await answer(page, 'امسح كل حاجة');
  await expect(page).toHaveURL(/login/);
});

test('an adult in English', async ({ browser }) => {
  const page = await open(browser, true);
  const clean = async (name: string) => {
    expect(((await page.locator('main').innerText()).match(/[\u0600-\u06ff]+/g) ?? []).join(' '), name).toBe('');
    await look(page, name);
  };
  await page.goto('/signup');
  await page.getByLabel('Your first name').fill('Adam');
  await page.getByLabel('Your date of birth').fill(born(30));
  await button(page, 'Continue').click();
  await clean('en-81-adult-sign-up');
  await page.getByLabel('Your mobile number').fill('01900000204');
  await page.getByLabel('I have read the text above').check();
  await button(page, 'Send me the code').click();
  await page.getByLabel('Code', { exact: true }).fill(await code(page));
  await button(page, 'Open my account').click();
  await expect(link(page, 'Make my card')).toBeVisible();
  await clean('en-83-own-card');
});
