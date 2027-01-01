import { expect, test } from '@playwright/test';
import { comeBack, forgetCodes, guardian2, look, signIn } from './helpers';

test.beforeAll(forgetCodes);

test('a page read without a connection stays as it is', async ({ browser }) => {
  // The front page, with a place on it in the address.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto('/');
  await visitor.getByRole('link', { name: 'دخول' }).waitFor();
  await visitor.evaluate(() => (location.hash = 'safety'));
  await visitor.context().setOffline(true);
  await comeBack(visitor);
  // It asks the server nothing for a newcomer, so there is nothing to say about the connection either.
  await expect(visitor.getByText('تقدر تسحب موافقتك')).toBeVisible();
  await expect(visitor.getByText('مفيش اتصال بالسيرفر')).toHaveCount(0);

  // A page that does ask, with a place on it in the address.
  await visitor.context().setOffline(false);
  await visitor.goto('/login');
  const phone = visitor.getByRole('textbox').first();
  await phone.fill('0100');
  await visitor.evaluate(() => (location.hash = 'here'));
  await visitor.context().setOffline(true);
  await comeBack(visitor);
  await expect(visitor.getByText('مفيش اتصال بالسيرفر')).toBeVisible();
  await expect(phone).toHaveValue('0100');

  // A form opened straight from its address, where the page loads before the answer about who is here.
  const page = await signIn(browser, guardian2, '/players');
  const [card] = (await (await page.request.get('/v1/players')).json()) as { id: string }[];
  await page.route('**/v1/me', async (route) => {
    await new Promise((done) => setTimeout(done, 400));
    await route.continue();
  });
  await page.goto(`/players/${card!.id}/edit`);
  await page.getByLabel('الاسم الأول').fill('لسه هنا');
  await page.context().setOffline(true);
  await comeBack(page);
  await expect(page.getByText('مفيش اتصال بالسيرفر')).toBeVisible();
  await expect(page.getByLabel('الاسم الأول')).toHaveValue('لسه هنا');
});

test('a clip goes on after the page was closed', async ({ browser }) => {
  let page = await signIn(browser, guardian2, '/players');
  await page.getByRole('link', { name: /آدم/ }).click();
  await page.getByRole('link', { name: 'ضيف فيديو' }).click();
  await page.context().route(/:8333\//, (route) => route.abort());
  // Small enough to go as it is.
  await page.getByLabel('اختار فيديو').setInputFiles('../mobile/assets/demo_clip.mp4');
  await page.getByLabel('تمرين', { exact: true }).check();
  await page.getByRole('button', { name: /^ارفع/ }).click();
  await expect(page.getByText('النت واقف')).toBeVisible();
  await look(page, '23-no-connection');
  const { context, url } = { context: page.context(), url: page.url() };
  await page.close();
  await context.unroute(/:8333\//);
  page = await context.newPage();
  await page.goto(url);
  await expect(page.getByText('عند المراجع')).toBeVisible({ timeout: 30_000 });

  // Coming back to the page without a connection must not empty a form.
  await page.getByRole('link', { name: 'عدّل' }).click();
  await page.getByLabel('الاسم الأول').fill('اسم جديد');
  await context.setOffline(true);
  await comeBack(page);
  await expect(page.getByText('مفيش اتصال بالسيرفر')).toBeVisible();
  await expect(page.getByLabel('الاسم الأول')).toHaveValue('اسم جديد');
  await context.setOffline(false);

  await page.goto('/account');
  await look(page, '24-account');
  await page.getByRole('button', { name: 'خروج', exact: true }).click();
  await expect(page).toHaveURL(/login/);
});
