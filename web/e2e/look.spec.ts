import { expect, test } from '@playwright/test';
import { forgetCodes, look } from './helpers';

test.beforeAll(forgetCodes);

const page0 = (p: import('@playwright/test').Page) => p.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);

test('dark and light follow the device until the person chooses', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/login');
  await look(page, '40-light');
  const light = await page0(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => page0(page)).not.toBe(light);
  await look(page, '41-dark');
  await page.getByRole('button', { name: 'الشكل الفاتح' }).click();
  expect(await page0(page)).toBe(light);
  await page.reload();
  expect(await page0(page)).toBe(light);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', light);
  await expect(page.getByRole('button', { name: 'الشكل الغامق' })).toBeVisible();
});
