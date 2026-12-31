import { expect, test } from '@playwright/test';
import { guardian2, look, signIn } from './helpers';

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
  await page.evaluate(() => {
    const now = Date.now(), turn = (hidden: boolean) => {
      Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    turn(true);
    Date.now = () => now + 120_000;
    turn(false);
  });
  await expect(page.getByText('مفيش اتصال بالسيرفر')).toBeVisible();
  await expect(page.getByLabel('الاسم الأول')).toHaveValue('اسم جديد');
  await context.setOffline(false);

  await page.goto('/account');
  await look(page, '24-account');
  await page.getByRole('button', { name: 'خروج', exact: true }).click();
  await expect(page).toHaveURL(/login/);
});
