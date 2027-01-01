import { expect, test, type Page } from '@playwright/test';
import { answer, clip, coach, comeBack, enrolCode, fingerprint, forgetCodes, look, officer, reviewer, signIn } from './helpers';

test.beforeAll(forgetCodes);

// One player from an empty account to a confirmed trial, and back out again.
// Every person keeps their own browser open the whole time, as in real life.
test.describe.configure({ mode: 'serial' });

const mother = '01900000077';
let review: Page, guardian: Page, coaching: Page, club: Page;
let players: string, candidate: string, invitation: string;
let reader: Awaited<ReturnType<typeof fingerprint>>;

test('a visitor sees no player and is led to the sign-in', async ({ page }) => {
  await page.goto('/');
  await look(page, '01-home');
  await page.goto('/players');
  await expect(page).toHaveURL('/login?next=%2Fplayers');
  await page.getByLabel('رقم الموبايل').fill('123');
  await page.getByRole('button', { name: 'ابعت لي الكود' }).click();
  await expect(page.getByText('اكتب رقم موبايل مصري كامل')).toBeVisible();
  await look(page, '02-sign-in');
});

test('the reviewer adds a guardian', async ({ browser }) => {
  review = await signIn(browser, reviewer, '/', async (page) => (reader = await fingerprint(page)));
  await expect(review.getByRole('heading', { name: 'مفتاح الدخول' })).toBeVisible();
  await look(review, '23-first-passkey');
  await review.getByLabel('اسم الجهاز').fill('موبايل المراجع');
  await review.getByRole('button', { name: 'اعمل مفتاح دخول' }).click();
  await expect(review.getByText(/ناس مستنية تشوف الكروت/)).toBeVisible(); // From the made-up people.
  // A reviewer may be a parent too, and is told what deleting this account means.
  await review.getByRole('link', { name: 'حسابي' }).click();
  await expect(review.getByRole('link', { name: /كروت ولادي/ })).toBeVisible();
  await review.getByRole('button', { name: 'امسح حسابي' }).click();
  await expect(review.getByRole('dialog')).toContainText('مش هتقدر تعمل شغلك');
  await answer(review, 'رجوع');
  await review.getByRole('link', { name: 'الحسابات' }).click();
  await look(review, '03-people');
  await review.getByRole('link', { name: 'حساب جديد' }).click();
  await review.getByLabel('الاسم', { exact: true }).fill('والدة تجريبية');
  await review.getByLabel('رقم الموبايل').fill('٠١٩٠٠٠٠٠٠٧٧');
  await review.getByRole('button', { name: 'ضيف الحساب' }).click();
  await expect(review.getByRole('heading', { name: 'والدة تجريبية' })).toBeVisible();
  await look(review, '04-person');
});

test('the guardian writes a card', async ({ browser }) => {
  guardian = await signIn(browser, mother);
  await expect(guardian.getByText('لسه مفيش لاعيبة')).toBeVisible();
  await guardian.getByRole('link', { name: 'ضيف لاعب' }).click();
  await guardian.getByRole('button', { name: 'احفظ الكارت' }).click();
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
  await guardian.getByRole('button', { name: 'احفظ الكارت' }).click();
  await expect(guardian.getByRole('heading', { name: 'كارت نور' })).toBeVisible();
  await expect(guardian.getByText('١٨٨ سم، اتقاس')).toBeVisible();
  players = new URL(guardian.url()).pathname;
});

test('the guardian agrees, cuts a clip and sends it over a broken line', async () => {
  await guardian.getByRole('link', { name: 'ضيف فيديو' }).click();
  await expect(guardian.getByText('موافق إن بطاقة اللاعب وصورته')).toBeVisible();
  await look(guardian, '06-consent');
  await guardian.getByRole('button', { name: 'قريت وموافق' }).click();
  await expect(guardian.getByLabel('اختار فيديو')).toBeAttached();
  const { consents } = await (await guardian.request.get(`/v1${players}`)).json();
  expect(consents[0].language).toBe('ar'); // The text that was on the screen.
  await guardian.getByLabel('اختار فيديو').setInputFiles(clip('phone', 20));
  await guardian.getByLabel(/^لحد/).fill('15000');
  await guardian.getByLabel(/^من/).fill('3000');
  await guardian.locator('video').evaluate((v: HTMLVideoElement) => (v.currentTime = 5));
  await guardian.getByRole('button', { name: 'تسديد', exact: true }).click();
  await expect(guardian.getByText('تسديد ٠:٠٥')).toBeVisible();
  await guardian.getByLabel('ماتش', { exact: true }).check();
  await guardian.getByLabel('رقم القميص ولونه').fill('٧ أزرق');
  await look(guardian, '07-clip');

  // The first tries to reach the store fail, as on a weak line.
  let cut = 2,
    sent = 0;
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
  await guardian.getByRole('button', { name: 'ابعت الكارت للمراجعة' }).click();
  await expect(guardian.getByText('محتاج تعديل')).toBeHidden();
  await expect(guardian.getByRole('button', { name: 'ابعت الكارت للمراجعة' })).toBeHidden();
});

test('the reviewer sends the card back, then publishes it with its clip', async () => {
  await review.goto('/review');
  await expect(review.getByRole('heading', { name: 'نور' })).toBeVisible();
  await expect.poll(() => review.locator('video').evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(0);
  await look(review, '09-queue');
  await review.getByRole('button', { name: 'رجّعه للتعديل: كارت نور' }).click();
  await expect(review.getByRole('dialog').getByRole('button', { name: 'رجّعه للتعديل' })).toBeDisabled();
  await answer(review, 'رجّعه للتعديل', 'اكتب اسم مركز الشباب');
  // Without its card, the clip still says whose it is.
  await expect(review.getByRole('heading', { name: /^نور، / })).toBeVisible();

  await guardian.reload();
  await expect(guardian.getByText('المراجع كتب: اكتب اسم مركز الشباب')).toBeVisible();
  await guardian.getByRole('link', { name: 'عدّل' }).click();
  await guardian.getByLabel('لعب فين وفي أنهي مواسم').fill('مركز شباب المثال، موسمين');
  await guardian.getByRole('button', { name: 'احفظ الكارت' }).click();
  await guardian.getByRole('button', { name: 'ابعت الكارت للمراجعة' }).click();
  await expect(guardian.getByRole('button', { name: 'ابعت الكارت للمراجعة' })).toBeHidden();

  await review.reload();
  await review.getByRole('button', { name: 'انشر الكارت' }).click();
  await review.getByRole('button', { name: 'اقبل الفيديو' }).click();
  await expect(review.getByRole('button', { name: /^(انشر الكارت|اقبل الفيديو)/ })).toHaveCount(0);
  await guardian.reload();
  await expect(guardian.getByText('ظاهر لكل المشتركين')).toBeVisible();
  await expect(guardian.getByText('المراجع وافق عليه')).toBeVisible(); // The clip.
});

test('the coach finds the player and invites them', async ({ browser }) => {
  coaching = await signIn(browser, coach);
  await coaching.getByRole('link', { name: 'اكتب احتياج' }).click();
  await coaching.getByRole('button', { name: 'شوف اللاعيبة المناسبين' }).click();
  await expect(coaching.getByText('اختار المركز', { exact: true })).toBeVisible();
  await coaching.getByLabel('ارتكاز').check();
  await coaching.getByLabel('بنين').check();
  await coaching.getByLabel('كل الأعمار').uncheck();
  await coaching.getByLabel('أصغر سن').fill('13');
  await coaching.getByLabel('أكبر سن').fill('15');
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
  await coaching.getByRole('button', { name: 'محتاج أعرف أكتر' }).click();
  await answer(coaching, 'احفظ', 'عايز أشوف دفاعه');
  await expect(coaching.getByText('ملاحظتك: عايز أشوف دفاعه')).toBeVisible();
  candidate = coaching.url();
  await coaching.getByRole('button', { name: 'أشوفه في تمرينة' }).click();
  await coaching.getByRole('button', { name: 'ابعت الدعوة' }).click();
  await expect(coaching.getByText('اختار اليوم والساعة')).toBeVisible();
  await coaching.getByLabel('اليوم والساعة').fill(inDays(3));
  await coaching.getByLabel('المكان بالتفصيل').fill('الصالة المغطاة، بوابة ٢');
  await coaching.getByLabel('مين يستلم من الأهل ويرجّع لهم').fill('إداري السلة عند البوابة');
  await look(coaching, '13-invite');
  await coaching.getByRole('button', { name: 'ابعت الدعوة' }).click();
  await expect(coaching.getByRole('button', { name: 'أشوفه في تمرينة' })).toHaveAttribute('aria-pressed', 'true');
  await coaching.getByRole('link', { name: 'رجوع' }).click();
  await expect(coaching.getByText('رديت عليهم: ١')).toBeVisible();
  await look(coaching, '33-answered');
  await coaching.getByRole('link', { name: 'رجوع' }).click();
  await expect(coaching.getByRole('link', { name: /ارتكاز/ })).toBeVisible();
  await look(coaching, '34-needs');
});

const inDays = (days: number) => `${new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)}T18:00`;

test('the invitation goes straight to the guardian, and the club and the reviewer are told', async ({ browser }) => {
  club = await signIn(browser, officer);
  await club.getByRole('link', { name: /نور/ }).click();
  await expect(club.getByText('فيه قيد في نادي، أو القيد مش مؤكد')).toBeVisible();
  await look(club, '14-club');
  await expect(club.getByText('مستنية ولي الأمر')).toBeVisible();
  await expect(club.getByText('مش مستنية تأكيد منك')).toBeVisible();

  await review.goto('/notices');
  await review.getByRole('link', { name: /دعوة جديدة لتمرينة/ }).click();
  await expect(review.getByText('الصالة المغطاة، بوابة ٢')).toBeVisible();
  await expect(review.getByText('مفيش تمرينة غير لما ولي الأمر يوافق')).toBeVisible();
  await look(review, '99-follow-invitation');
  await review.getByRole('link', { name: 'رجوع' }).click();
  await expect(review.getByRole('link', { name: /نور/ })).toBeVisible();
  await look(review, '99-follow-invitations');

  await guardian.goto('/players');
  await guardian.getByRole('link', { name: 'الإشعارات' }).click();
  await look(guardian, '15-notices');
  await guardian.getByRole('link', { name: /دعوة جديدة لتمرينة/ }).click();
  await expect(guardian.getByText('الصالة المغطاة، بوابة ٢')).toBeVisible();
  invitation = guardian.url();
  await expect(guardian.getByLabel('إداري النادي يشوف رقمي')).not.toBeChecked();
  await expect(guardian.getByText('اتأكد من النادي نفسه على رقمه الرسمي قبل ما توافق')).toBeVisible();
  await expect(guardian.getByText('والنادي ما أكدهاش عندنا')).toBeVisible();
  await expect(guardian.getByText('غيّر المكان أو طلب فلوس، ما تروحش')).toBeVisible();
  await expect(guardian.getByRole('link', { name: /كلّم النادي/ })).toHaveAttribute('href', /^tel:/);
  await guardian.getByLabel('إداري النادي يشوف رقمي').check();
  await look(guardian, '16-guardian-invitation');
  await guardian.goto('/invitations');
  await expect(guardian.getByRole('link', { name: /نور/ })).toBeVisible();
  await look(guardian, '35-invitations');
  await guardian.goto('/players');
  await expect(guardian.getByRole('link', { name: 'شوف الدعوة' })).toBeVisible();
  await look(guardian, '36-players');
  await guardian.getByRole('link', { name: 'شوف الدعوة' }).click();
  await expect(guardian.getByRole('button', { name: 'موافق إن نور يروح' })).toBeVisible();
  await guardian.getByLabel('إداري النادي يشوف رقمي').check(); // For these details only: see the next test.
});

test('a yes to details that changed meanwhile does not count', async () => {
  await coaching.goto(invitation);
  await coaching.getByRole('link', { name: 'غيّر الميعاد أو المكان' }).click();
  await coaching.getByLabel('المكان بالتفصيل').fill('الملعب المكشوف، بوابة ٥');
  await coaching.getByRole('button', { name: 'ابعت التغيير' }).click();
  await expect(coaching.getByText('الملعب المكشوف، بوابة ٥')).toBeVisible();

  await guardian.getByRole('button', { name: 'موافق إن نور يروح' }).click();
  await expect(guardian.getByRole('dialog')).toContainText(/الصالة|الملعب/);
  await answer(guardian, 'أيوه، موافق');
  await expect(guardian.getByText('الدعوة اتغيّرت وإنت فاتحها')).toBeVisible();
  await expect(guardian.getByText('الملعب المكشوف، بوابة ٥')).toBeVisible();
  await look(guardian, '17-changed');

  await expect(guardian.getByText('التفاصيل اتغيّرت وإنت فاتح الصفحة')).toBeVisible();
  await expect(guardian.getByLabel('إداري النادي يشوف رقمي')).not.toBeChecked();
  await guardian.getByLabel('إداري النادي يشوف رقمي').check();
  await guardian.getByRole('button', { name: 'موافق إن نور يروح' }).click();
  await expect(guardian.getByRole('dialog')).toContainText(/٦:٠٠ م[^]*الملعب المكشوف، بوابة ٥/);
  await answer(guardian, 'أيوه، موافق');
  await expect(guardian.getByText('ولي الأمر وافق')).toBeVisible();
  await club.reload();
  await expect(club.getByRole('link', { name: /كلّم ولي الأمر/ })).toHaveAttribute('href', 'tel:+201900000077');
  await coaching.reload();
  await expect(coaching.getByRole('link', { name: /كلّم ولي الأمر/ })).toHaveCount(0);
});

test('the guardian reports the coach and blocks them, and the coach only sees a cancelled invitation', async () => {
  await guardian.getByRole('link', { name: 'بلّغ عن مشكلة' }).click();
  await guardian.getByRole('button', { name: 'ابعت البلاغ' }).click();
  await expect(guardian.getByText('اختار البلاغ عن إيه')).toBeVisible();
  await guardian.getByLabel('المدرب', { exact: true }).check();
  await guardian.getByLabel('طلب فلوس').check();
  await guardian.getByLabel(/إيه اللي حصل/).fill('طلب ٥٠٠ جنيه قبل التمرينة');
  await guardian.getByLabel('المدرب ده').check();
  await expect(guardian.getByRole('link', { name: 'كلّم ١٦٠٠٠' })).toHaveAttribute('href', 'tel:16000');
  await look(guardian, '24-report');
  await guardian.getByRole('button', { name: 'ابعت البلاغ' }).click();
  await expect(guardian.getByRole('heading', { name: 'البلاغ وصل' })).toBeVisible();
  await look(guardian, '25-report-sent');

  await coaching.goto(invitation);
  await expect(coaching.getByText('اتلغت', { exact: true })).toBeVisible();
  const seen = await coaching.locator('main').innerText();
  expect(seen).not.toMatch(/محظور|حظر|بلاغ/);
  await look(coaching, '26-coach-after-block');
  await coaching.goto(candidate);
  await expect(coaching.getByRole('heading', { name: 'الصفحة مش موجودة' })).toBeVisible();

  // Taking the block off brings the card back.
  await guardian.getByRole('link', { name: 'بلاغاتي والحظر' }).click();
  await expect(guardian.getByText('عند المراجع')).toBeVisible();
  await look(guardian, '27-my-reports');
  await guardian.getByRole('button', { name: /^شيل الحظر/ }).click();
  await answer(guardian, 'شيل الحظر');
  await expect(guardian.getByRole('button', { name: /^شيل الحظر/ })).toHaveCount(0);

  // The whole club, without a report.
  await guardian.goto(invitation);
  await guardian.getByRole('link', { name: 'احظر المدرب أو النادي' }).click();
  await guardian.getByLabel(/وكل مدربينه/).check();
  await look(guardian, '31-block');
  await guardian.getByRole('button', { name: 'احظر', exact: true }).click();
  await expect(guardian.getByRole('heading', { name: 'اتعمل الحظر' })).toBeVisible();
  await coaching.goto(candidate);
  await expect(coaching.getByRole('heading', { name: 'الصفحة مش موجودة' })).toBeVisible();
  await guardian.getByRole('link', { name: 'بلاغاتي والحظر' }).click();
  await guardian.getByRole('button', { name: /^شيل الحظر/ }).click();
  await answer(guardian, 'شيل الحظر');
  await expect(guardian.getByRole('button', { name: /^شيل الحظر/ })).toHaveCount(0);

  await coaching.goto(candidate);
  await coaching.getByRole('link', { name: 'بلّغ عن مشكلة في الكارت ده' }).click();
  await coaching.getByLabel('كلام مش صح').check();
  await coaching.getByRole('button', { name: 'ابعت البلاغ' }).click();
  await expect(coaching.getByRole('heading', { name: 'البلاغ وصل' })).toBeVisible();
});

test('the reviewer signs in on another phone with the passkey and handles the reports', async ({ browser }) => {
  const passkeys = await reader.passkeys();
  const other = await signIn(browser, reviewer, '/review/reports', async (page) => (reader = await fingerprint(page, passkeys)));
  await expect(other.getByRole('heading', { name: 'خطوة كمان' })).toBeVisible();
  await look(other, '28-second-step');
  await reader.refuse(true);
  await other.getByRole('button', { name: 'ادخل بمفتاح الدخول' }).click();
  await expect(other.getByText(/ما كملتش|المفتاح ما نفعش/)).toBeVisible();
  await reader.refuse(false);
  await other.getByRole('button', { name: 'ادخل بمفتاح الدخول' }).click();
  await expect(other.getByRole('heading', { name: 'البلاغات' })).toBeVisible();

  await review.goto('/review');
  await review.getByRole('link', { name: 'بلاغات مفتوحة: ٢' }).click();
  await look(review, '29-reports');
  const money = review.locator('section.box', { hasText: 'طلب ٥٠٠ جنيه' }),
    card = review.locator('section.box', { hasText: 'كلام مش صح' });
  await expect(money.getByText('الملعب المكشوف، بوابة ٥')).toBeVisible();
  await money.getByRole('button', { name: 'الغي الدعوة' }).click();
  await answer(review, 'الغي الدعوة', 'مشكلة في الترتيب');
  await expect(review.getByText('خلصت أو اتلغت قبل كده')).toBeVisible();
  await money.getByRole('button', { name: 'اتصرفت، اقفله' }).click();
  await answer(review, 'اقفل البلاغ', 'كلّمت النادي');
  await expect(money.getByText('كلّمت النادي')).toBeVisible();

  await card.getByRole('button', { name: 'اخفي كارت اللاعب' }).click();
  await answer(review, 'اخفي الكارت', 'راجع الطول واكتبه تاني');
  await expect(review.getByText('الكارت اتخفى')).toBeVisible();
  await card.getByRole('button', { name: 'مش محتاج إجراء' }).click();
  await answer(review, 'اقفل البلاغ', 'الطول محتاج قياس');
  await expect(review.getByText('مفتوح', { exact: true })).toHaveCount(0);

  await guardian.goto('/notices');
  await guardian.getByRole('link', { name: /المراجع خلّص مراجعة بلاغك/ }).click();
  await expect(guardian.getByText('اتقفل')).toBeVisible();
  await guardian.goto(players);
  await expect(guardian.getByText('المراجع كتب: راجع الطول')).toBeVisible();
  await guardian.getByRole('button', { name: 'ابعت الكارت للمراجعة' }).click();
  await expect(guardian.getByRole('button', { name: 'ابعت الكارت للمراجعة' })).toBeHidden();
  await review.goto('/review');
  await review.getByRole('button', { name: 'انشر الكارت' }).click();
  await expect(review.getByRole('button', { name: /^(انشر الكارت|اقبل الفيديو)/ })).toHaveCount(0);
  await review.getByRole('link', { name: 'ردود المدربين' }).click();
  await expect(review.getByText(/رد وصلوا في وقتهم/)).toBeVisible();
  await look(review, '37-answers');
});

test('the last passkey stays, and a phone holds only one', async () => {
  await review.goto('/passkeys');
  await expect(review.getByRole('button', { name: 'امسح مفتاح موبايل المراجع' })).toBeDisabled();
  await look(review, '30-passkeys');
  // The same phone can't hold a second one for this account.
  await review.getByLabel('اسم الجهاز').fill('نفس الموبايل');
  await review.getByRole('button', { name: 'اعمل مفتاح دخول' }).click();
  await expect(review.getByText('الجهاز ده عليه مفتاح')).toBeVisible();
  await review.goto('/review');
});

test('a reviewer who lost the passkey needs a code from the server', async ({ browser }) => {
  const other = await signIn(browser, reviewer, '/review', (page) => fingerprint(page));
  await other.getByRole('button', { name: 'المفتاح ضاع مني' }).click();
  await other.getByLabel('اسم الجهاز').fill('موبايل جديد');
  await other.getByLabel('كود التفعيل').fill('WRONG-CODE');
  await other.getByRole('button', { name: 'اعمل مفتاح دخول' }).click();
  await expect(other.getByText('الكود غلط أو وقته خلص')).toBeVisible();
  await look(other, '32-lost-passkey');
  await other.getByLabel('كود التفعيل').fill(enrolCode(reviewer));
  await other.getByRole('button', { name: 'اعمل مفتاح دخول' }).click();
  await expect(other.getByRole('heading', { name: 'المراجعة' })).toBeVisible();
  await other.goto('/passkeys');
  await other.getByRole('button', { name: 'امسح مفتاح موبايل جديد' }).click();
  await answer(other, 'امسح المفتاح');
  await expect(other.getByRole('button', { name: 'امسح مفتاح موبايل جديد' })).toHaveCount(0);

  // Removing a passkey signs out the other devices.
  await review.goto('/review');
  await expect(review).toHaveURL(/login/);
  review = other;
  await review.goto('/review');
});

test('a second invitation goes the same way', async () => {
  await coaching.goto(`${candidate}/invite`);
  await coaching.getByLabel('اليوم والساعة').fill(inDays(4));
  await coaching.getByLabel('المكان بالتفصيل').fill('الصالة المغطاة، بوابة ٢');
  await coaching.getByLabel('مين يستلم من الأهل ويرجّع لهم').fill('إداري السلة عند البوابة');
  await coaching.getByRole('button', { name: 'ابعت الدعوة' }).click();
  await expect(coaching.getByRole('button', { name: 'أشوفه في تمرينة' })).toBeVisible();
  await club.goto('/invitations');
  await club.getByRole('link', { name: /مستنية ولي الأمر/ }).click();
  await expect(club).toHaveURL(/\/invitations\/./); // The list says the same words.
  await expect(club.getByText('مستنية ولي الأمر')).toBeVisible();
  await guardian.goto(new URL(club.url()).pathname);
  await expect(guardian.getByRole('button', { name: 'موافق إن نور يروح' })).toBeVisible();
  // The officer can call it off, and so can a reviewer, who is told who will read the reason.
  await expect(club.getByRole('button', { name: 'الغي الدعوة' })).toBeVisible();
  await review.goto(`/review${new URL(club.url()).pathname}`);
  await review.getByRole('button', { name: 'الغي الدعوة' }).click();
  await expect(review.getByRole('dialog')).toContainText('ما تكتبش إن فيه بلاغ');
  await answer(review, 'الغي الدعوة', 'المكان مش مناسب');
  await expect(review.getByText('مين لغاها')).toBeVisible();
  await guardian.reload();
  await expect(guardian.getByText('المراجع لغى الدعوة')).toBeVisible();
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
  await expect(guardian.getByText('لسه ما اتبعتش')).toBeVisible();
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
