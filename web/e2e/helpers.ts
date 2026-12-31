import AxeBuilder from '@axe-core/playwright';
import { expect, type Browser, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';

// Made-up people from the backend's seed. Egypt has no 019 numbers.
export const reviewer = '01900000001', coach = '01900000002', officer = '01900000004', guardian2 = '01900000006';

const shots = process.env.SHOTS;

/** One person on their own phone, signed in through the page. */
export async function signIn(browser: Browser, phone: string, path = '/'): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  page.on('pageerror', (e) => { throw e; });
  page.on('console', (m) => {
    // The browser reports every refused request; the tests look at what the person sees.
    if (m.type() === 'error' && !m.text().includes('Failed to load resource')) throw new Error(m.text());
  });
  await page.goto(path === '/' ? '/login' : path);
  await page.getByLabel('رقم الموبايل').fill(phone);
  await page.getByRole('button', { name: 'ابعت الكود' }).click();
  const code = (await page.getByText('نسخة تطوير').textContent())!.slice(-6); // In Arabic digits, as people may type them.
  await page.getByLabel('الكود', { exact: true }).fill(code);
  await page.getByRole('button', { name: 'دخول', exact: true }).click();
  await expect(page.getByRole('link', { name: 'حسابي' }).or(page.getByRole('link', { name: 'رجوع' })).first()).toBeAttached();
  await expect(page).not.toHaveURL(/login/);
  return page;
}

/** Looks at one screen as a reader with a screen reader or a small phone would. */
export async function look(page: Page, name: string) {
  await expect(page.locator('.loading')).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' ')}`), name).toEqual([]);
  const wider = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wider, `${name} scrolls sideways`).toBeLessThanOrEqual(0);
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}

/** Answers the question over the page. */
export async function answer(page: Page, yes: string, text?: string) {
  const dialog = page.getByRole('dialog');
  if (text !== undefined) await dialog.getByRole('textbox').fill(text);
  await dialog.getByRole('button', { name: yes, exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** A clip like a phone's: large, and longer than needed. No people in it. */
export function clip(name: string, seconds: number, size = '1920x1080') {
  mkdirSync('tmp', { recursive: true });
  const path = `tmp/${name}.mp4`;
  if (!existsSync(path))
    execFileSync('ffmpeg', ['-v', 'error', '-y',
      '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=30:duration=${seconds}`, '-f', 'lavfi', '-i', `sine=duration=${seconds}`,
      '-metadata', 'location=+31.2001+029.9187/', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '12M', '-minrate', '12M', '-maxrate', '12M', '-bufsize', '12M', '-x264-params', 'nal-hrd=cbr',
      '-pix_fmt', 'yuv420p', '-c:a', 'aac', path]);
  return path;
}
