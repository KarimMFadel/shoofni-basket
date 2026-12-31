import { expect, test, type Page } from '@playwright/test';
import { answer, clip, coach, look, officer, reviewer, signIn } from './helpers';

// One player from an empty account to a confirmed trial, and back out again.
// Every person keeps their own browser open the whole time, as in real life.
test.describe.configure({ mode: 'serial' });

const mother = '01900000077';
let review: Page, guardian: Page, coaching: Page, club: Page;
let players: string, invitation: string;

test('a visitor sees no player and is led to the sign-in', async ({ page }) => {
  await page.goto('/');
  await look(page, '01-home');
  await page.setViewportSize({ width: 1280, height: 800 });
  await look(page, '01-home-wide');
  await page.goto('/players');
  await expect(page).toHaveURL('/login?next=%2Fplayers');
  await page.getByLabel('رقم الموبايل').fill('123');
  await page.getByRole('button', { name: 'ابعت الكود' }).click();
  await expect(page.getByText('اكتب رقم الموبايل كامل')).toBeVisible();
  await look(page, '02-sign-in');
});

test('the reviewer adds a guardian', async ({ browser }) => {
  review = await signIn(browser, reviewer);
  await expect(review.getByText('مفيش حاجة مستنية')).toBeVisible();
  await review.getByRole('link', { name: 'الحسابات' }).click();
  await look(review, '03-people');
  await review.setViewportSize({ width: 1280, height: 800 });
  await look(review, '03-people-wide');
  await review.setViewportSize({ width: 320, height: 640 });
  await look(review, '03-people-small');
  await review.setViewportSize({ width: 412, height: 839 });
  await review.getByRole('link', { name: 'حساب جديد' }).click();
  await review.getByLabel('الاسم').fill('والدة تجريبية');
  await review.getByLabel('رقم الموبايل').fill('٠١٩٠٠٠٠٠٠٧٧');
  await review.getByRole('button', { name: 'ضيف الحساب' }).click();
  await expect(review.getByRole('heading', { name: 'والدة تجريبية' })).toBeVisible();
  await look(review, '04-person');
});

test('the guardian writes a card', async ({ browser }) => {
  guardian = await signIn(browser, mother);
  await expect(guardian.getByText('لسه مفيش لاعيبة')).toBeVisible();
  await guardian.getByRole('link', { name: 'ضيف لاعب' }).click();
  await guardian.getByRole('button', { name: 'احفظ البطاقة' }).click();
  await expect(guardian.getByLabel('الاسم الأول')).toBeFocused();
  await expect(guardian.getByText('اختار المركز', { exact: true })).toBeVisible();
  await guardian.getByLabel('الاسم الأول').fill('نور');
  await guardian.getByLabel('تاريخ الميلاد').fill(`${new Date().getFullYear() - 14}-01-01`);
  await guardian.getByLabel('بنين').check();
  await guardian.getByRole('group', { name: 'المركز الأساسي' }).getByLabel('ارتكاز').check();
  await guardian.getByLabel('الطول بالسنتي').fill('١٨٨');
  await guardian.getByLabel('لعب فين وفي أنهي مواسم').fill('مركز شباب، موسمين');
  await guardian.getByLabel('مقيّد').check();
  await guardian.getByLabel('المحافظة').selectOption('إسكندرية');
  await guardian.getByLabel('الجمعة').check();
  await look(guardian, '05-card-form');
  await guardian.getByRole('button', { name: 'احفظ البطاقة' }).click();
  await expect(guardian.getByRole('heading', { name: 'بطاقة نور' })).toBeVisible();
  await expect(guardian.getByText('١٨٨ سم، اتقاس')).toBeVisible();
  players = new URL(guardian.url()).pathname;
});

test('the guardian agrees, cuts a clip and sends it over a broken line', async () => {
  await guardian.getByRole('link', { name: 'ضيف فيديو' }).click();
  await expect(guardian.getByText('موافق إن بطاقة اللاعب والفيديو')).toBeVisible();
  await look(guardian, '06-consent');
  await guardian.getByRole('button', { name: 'قريت وموافق' }).click();
  await guardian.getByLabel('اختار فيديو').setInputFiles(clip('phone', 20));
  await guardian.getByLabel(/^لحد/).fill('15000');
  await guardian.getByLabel(/^من/).fill('3000');
  await guardian.locator('video').evaluate((v: HTMLVideoElement) => (v.currentTime = 5));
  await guardian.getByRole('button', { name: '+ تسديد' }).click();
  await expect(guardian.getByText('تسديد ٠:٠٥')).toBeVisible();
  await guardian.getByLabel('ماتش', { exact: true }).check();
  await guardian.getByLabel('رقم القميص ولونه').fill('٧ أزرق');
  await look(guardian, '07-clip');

  // The first tries to reach the store fail, as on a weak line.
  let cut = 2, sent = 0;
  await guardian.route(/:8333\//, (route) => {
    sent = Math.max(sent, route.request().postDataBuffer()?.length ?? 0);
    return cut-- > 0 ? route.abort() : route.continue();
  });
  await guardian.getByRole('button', { name: 'ارفع ٠:١٢ دقيقة' }).click();
  await expect(guardian.getByText('الرفع بدأ')).toBeVisible({ timeout: 40_000 });
  await expect(guardian.getByText('ماتش، ٠:١٢')).toBeVisible();
  await expect(guardian.getByText('عند المراجع')).toBeVisible({ timeout: 30_000 });
  expect(cut).toBeLessThan(0);
  await guardian.unroute(/:8333\//);
  await guardian.getByRole('button', { name: 'شغّله' }).click();
  await expect.poll(() => guardian.locator('video').evaluate((v: HTMLVideoElement) => v.duration)).toBeCloseTo(12, 0);
  await look(guardian, '08-player');
  await guardian.getByRole('button', { name: 'ابعت البطاقة للمراجعة' }).click();
  await expect(guardian.getByText('محتاجة تعديل')).toBeHidden();
  await expect(guardian.getByRole('button', { name: 'ابعت البطاقة للمراجعة' })).toBeHidden();
});

test('the reviewer sends the card back, then publishes it with its clip', async () => {
  await review.goto('/review');
  await expect(review.getByRole('heading', { name: 'نور' })).toBeVisible();
  await expect.poll(() => review.locator('video').evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(0);
  await look(review, '09-queue');
  await review.getByRole('button', { name: 'رجّعها للتعديل: بطاقة نور' }).click();
  await expect(review.getByRole('dialog').getByRole('button', { name: 'رجّعها للتعديل' })).toBeDisabled();
  await answer(review, 'رجّعها للتعديل', 'اكتب اسم مركز الشباب');
  // Without its card, the clip still says whose it is.
  await expect(review.getByRole('heading', { name: 'نور، ١٤ سنة' }).or(review.getByRole('heading', { name: 'نور، ١٣ سنة' }))).toBeVisible();

  await guardian.reload();
  await expect(guardian.getByText('المراجع كتب: اكتب اسم مركز الشباب')).toBeVisible();
  await guardian.getByRole('link', { name: 'عدّل' }).click();
  await guardian.getByLabel('لعب فين وفي أنهي مواسم').fill('مركز شباب المثال، موسمين');
  await guardian.getByRole('button', { name: 'احفظ البطاقة' }).click();
  await guardian.getByRole('button', { name: 'ابعت البطاقة للمراجعة' }).click();
  await expect(guardian.getByRole('button', { name: 'ابعت البطاقة للمراجعة' })).toBeHidden();

  await review.reload();
  await review.getByRole('button', { name: 'انشر البطاقة' }).click();
  await review.getByRole('button', { name: 'اقبل الفيديو' }).click();
  await expect(review.getByText('مفيش حاجة مستنية')).toBeVisible();
  await guardian.reload();
  await expect(guardian.getByText('ظاهرة للمدربين')).toBeVisible();
  await expect(guardian.getByText('ظاهر للمدربين')).toBeVisible();
});

test('the coach finds the player and invites them', async ({ browser }) => {
  coaching = await signIn(browser, coach);
  await coaching.getByRole('link', { name: 'اكتب احتياج' }).click();
  await coaching.getByRole('button', { name: 'شوف اللاعيبة المناسبين' }).click();
  await expect(coaching.getByText('اختار المركز', { exact: true })).toBeVisible();
  await coaching.getByLabel('ارتكاز').check();
  await coaching.getByLabel('بنين').check();
  await coaching.getByLabel('أصغر سن').selectOption('13');
  await coaching.getByLabel('أكبر سن').selectOption('15');
  await coaching.getByLabel('أقل طول بالسنتي').fill('185');
  await look(coaching, '10-need');
  await coaching.getByRole('button', { name: 'شوف اللاعيبة المناسبين' }).click();
  await expect(coaching.getByText(/مستنيين ردك: ٣/)).toBeVisible();
  await look(coaching, '11-candidates');
  await coaching.getByRole('link', { name: /نور/ }).click();
  await expect.poll(() => coaching.locator('video').evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(0);
  await coaching.getByRole('button', { name: 'تسديد ٠:٠٢' }).click();
  await expect.poll(() => coaching.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(1.9);
  await look(coaching, '12-candidate');
  const text = await coaching.locator('main').innerText();
  expect(text).not.toContain('الميلاد');
  await coaching.getByRole('button', { name: 'محتاج معلومة' }).click();
  await answer(coaching, 'احفظ', 'عايز أشوف دفاعه');
  await expect(coaching.getByText('ملاحظتك: عايز أشوف دفاعه')).toBeVisible();
  await coaching.getByRole('button', { name: 'أشوفه في تمرينة' }).click();
  await coaching.getByRole('button', { name: 'ابعت الدعوة للنادي' }).click();
  await expect(coaching.getByText('اختار اليوم والساعة')).toBeVisible();
  await coaching.getByLabel('اليوم والساعة').fill(inDays(3));
  await coaching.getByLabel('المكان بالتفصيل').fill('الصالة المغطاة، بوابة ٢');
  await coaching.getByLabel('مين يستلم اللاعب ويسلّمه').fill('إداري السلة عند البوابة');
  await look(coaching, '13-invite');
  await coaching.getByRole('button', { name: 'ابعت الدعوة للنادي' }).click();
  await expect(coaching.getByRole('button', { name: 'أشوفه في تمرينة' })).toHaveAttribute('aria-pressed', 'true');
  await coaching.getByRole('link', { name: 'رجوع' }).click();
  await expect(coaching.getByText('رديت عليهم: ١')).toBeVisible();
});

const inDays = (days: number) => `${new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)}T18:00`;

test('the club confirms before the guardian sees it, and the guardian accepts', async ({ browser }) => {
  await guardian.goto('/invitations');
  await expect(guardian.getByText('مفيش دعوات لسه')).toBeVisible();

  club = await signIn(browser, officer);
  await club.getByRole('link', { name: /نور/ }).click();
  await expect(club.getByText('اللاعب مقيّد أو مش متأكد من قيده')).toBeVisible();
  await look(club, '14-club');
  await club.getByRole('button', { name: 'أكد الدعوة عن النادي' }).click();
  await expect(club.getByText('مستنية ولي الأمر')).toBeVisible();

  await guardian.getByRole('link', { name: 'الإشعارات' }).click();
  await look(guardian, '15-notices');
  await guardian.getByRole('link', { name: /النادي أكد دعوة/ }).click();
  await expect(guardian.getByText('الصالة المغطاة، بوابة ٢')).toBeVisible();
  invitation = guardian.url();
  await guardian.getByLabel('إداري النادي يشوف رقمي').check();
  await look(guardian, '16-guardian-invitation');
});

test('a yes to details that changed meanwhile does not count', async () => {
  await coaching.goto(invitation);
  await coaching.getByRole('link', { name: 'غيّر الميعاد أو المكان' }).click();
  await coaching.getByLabel('المكان بالتفصيل').fill('الملعب المكشوف، بوابة ٥');
  await coaching.getByRole('button', { name: 'ابعت التغيير للنادي' }).click();
  await expect(coaching.getByText('مستنية تأكيد النادي')).toBeVisible();

  await guardian.getByRole('button', { name: 'موافق إن نور يروح' }).click();
  await expect(guardian.getByText('الدعوة اتغيّرت وإنت فاتحها')).toBeVisible();
  await expect(guardian.getByText('الميعاد القديم اتلغى')).toBeVisible();
  await expect(guardian.getByText('بوابة')).toHaveCount(0);
  await look(guardian, '17-changed');

  await club.reload();
  await club.getByRole('button', { name: 'أكد الدعوة عن النادي' }).click();
  await expect(club.getByText('مستنية ولي الأمر')).toBeVisible();
  await guardian.reload();
  await expect(guardian.getByText('الملعب المكشوف، بوابة ٥')).toBeVisible();
  await guardian.getByLabel('إداري النادي يشوف رقمي').check();
  await guardian.getByRole('button', { name: 'موافق إن نور يروح' }).click();
  await expect(guardian.getByText('مؤكدة')).toBeVisible();
  await club.reload();
  await expect(club.getByRole('link', { name: /كلّم ولي الأمر/ })).toHaveAttribute('href', 'tel:+201900000077');
  await coaching.reload();
  await expect(coaching.getByRole('link', { name: /كلّم ولي الأمر/ })).toHaveCount(0);
});

test('taking the mandate away stops the coach at once', async () => {
  await coaching.goto('/needs');
  await coaching.getByRole('link', { name: /ارتكاز/ }).click();
  await expect(coaching.getByRole('link', { name: /آدم|حمزة/ }).first()).toBeVisible();
  await review.getByRole('link', { name: 'الحسابات' }).click();
  await review.getByLabel('دوّر بالاسم أو الموبايل').fill('مدرب تجريبي ١');
  await review.getByRole('link', { name: /مدرب تجريبي ١/ }).click();
  await look(review, '18-coach-account');
  await review.getByRole('button', { name: 'اسحب التفويض' }).click();
  await answer(review, 'اسحب التفويض');
  await expect(review.getByRole('button', { name: 'اسحب التفويض' })).toHaveCount(0);
  await coaching.reload();
  await expect(coaching.getByText('محتاج هوية متراجعة وتفويض ساري')).toBeVisible();
  await look(coaching, '19-no-mandate');
  await guardian.reload();
  await expect(guardian.getByText('اتلغت')).toBeVisible();

  // And giving a new one brings the right back.
  await review.getByRole('button', { name: 'تفويض من نادي' }).click();
  await review.getByRole('button', { name: 'ضيف التفويض' }).click();
  await expect(review.getByText('اختار النادي')).toBeVisible();
  await review.getByLabel('النادي').selectOption({ index: 1 });
  await review.getByLabel('مدرب', { exact: true }).check();
  await review.getByLabel('الصفة').fill('مدرب الناشئين');
  await look(review, '20-mandate');
  await review.getByRole('button', { name: 'ضيف التفويض' }).click();
  await expect(review.getByRole('button', { name: 'اسحب التفويض' })).toBeVisible();
  await coaching.getByRole('button', { name: 'جرّب تاني' }).click();
  await expect(coaching.getByRole('link', { name: /آدم|حمزة/ }).first()).toBeVisible();
  await review.getByRole('link', { name: 'سجل الحساب' }).click();
  await look(review, '21-history');
  await review.getByRole('link', { name: 'رجوع' }).click();
  await review.getByRole('link', { name: 'الأندية' }).click();
  await look(review, '22-clubs');
});

test('withdrawing the consent erases the clip and hides the card', async () => {
  await guardian.goto(players);
  await guardian.getByRole('button', { name: 'اسحب' }).click();
  await answer(guardian, 'اسحب الموافقة');
  await expect(guardian.getByText('لسه ما اتبعتتش')).toBeVisible();
  await expect(guardian.getByText('ماتش، ٠:١٢')).toHaveCount(0);
  await coaching.reload();
  await expect(coaching.getByRole('link', { name: /آدم|حمزة/ }).first()).toBeVisible();
  await expect(coaching.getByRole('link', { name: /نور/ })).toHaveCount(0);
});

test('suspending signs the person out on the next step', async () => {
  await review.goto('/people');
  await review.getByRole('link', { name: /والدة تجريبية/ }).click();
  await review.getByRole('button', { name: 'وقّف الحساب' }).click();
  await answer(review, 'وقّف الحساب');
  await expect(review.getByText('موقوف')).toBeVisible();
  await guardian.getByRole('link', { name: 'عدّل' }).click();
  await expect(guardian).toHaveURL(/login\?next=/);
});
