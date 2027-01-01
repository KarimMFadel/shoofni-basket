import AxeBuilder from '@axe-core/playwright';
import { expect, type Browser, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';

// Made-up people from the backend's seed. Egypt has no 019 numbers.
export const reviewer = '01900000001',
  coach = '01900000002',
  officer = '01900000004',
  coach2 = '01900000003',
  guardian1 = '01900000005',
  guardian2 = '01900000006';

const port = process.env.E2E_PORT ?? '8091';
const shots = process.env.SHOTS;

const main = process.env.DATABASE_URL ?? 'postgres://scouting:dev@localhost:5433/scouting';
/** Straight to this run's own database, for what takes days or another person in real life. */
export function sql(query: string) {
  const name = `scouting_e2e_${port}`;
  try {
    return execFileSync('psql', ['-qAt', main.replace(/[^/]*$/, name), '-c', query], { stdio: 'pipe', encoding: 'utf8' }).trim();
  } catch {
    return execFileSync('docker', ['compose', 'exec', '-T', 'db', 'psql', '-qAt', '-U', 'scouting', '-d', name, '-c', query], {
      cwd: '../backend',
      stdio: 'pipe',
      encoding: 'utf8',
    }).trim();
  }
}
/** A phone may ask for three codes in 15 minutes, and one address for a number a day. The tests together ask for more. */
export const forgetCodes = () => void sql("UPDATE login_codes SET created_at = created_at - interval '2 days'");

/** The phone and its code, on the sign-in page. */
export async function enter(page: Page, phone: string) {
  await page.getByLabel('رقم الموبايل').fill(phone);
  await page.getByRole('button', { name: 'ابعت لي الكود' }).click();
  const code = (await page.getByText('نسخة تطوير').textContent())!.slice(-6); // In Arabic digits, as people may type them.
  await page.getByLabel('الكود', { exact: true }).fill(code);
  await page.getByRole('button', { name: 'ادخل', exact: true }).click();
}

/** Whoever has an account already meets the terms once, before the rest. A player's guardian does it for them. */
export async function acceptTerms(page: Page, next = '/') {
  const me = await (await page.request.get('/v1/me')).json();
  if (!me.terms_needed) return;
  await page.goto(`/accept-terms?next=${encodeURIComponent(next)}`);
  await page.getByLabel('قريت شروط الاستخدام وموافق عليها').check();
  await page.getByRole('button', { name: 'موافق، كمّل' }).click();
  await expect(page).not.toHaveURL(/accept-terms/);
}

/** One person on their own phone, signed in through the page. */
export async function signIn(browser: Browser, phone: string, path = '/', prepare?: (page: Page) => Promise<unknown>): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await prepare?.(page);
  page.on('pageerror', (e) => {
    throw e;
  });
  page.on('console', (m) => {
    // The browser reports every refused request; the tests look at what the person sees.
    if (m.type() === 'error' && !m.text().includes('Failed to load resource')) throw new Error(m.text());
  });
  await page.goto(path === '/' ? '/login' : path);
  await enter(page, phone);
  await expect(
    page
      .getByRole('link', { name: 'حسابي' })
      .or(page.getByRole('link', { name: 'رجوع' }))
      .or(page.getByRole('button', { name: 'خروج' }))
      .first(),
  ).toBeAttached();
  await expect(page).not.toHaveURL(/login/);
  if (!/^\/(signup|approve)/.test(path)) await acceptTerms(page, path);
  return page;
}

/** A phone with a fingerprint reader. Gives the way to read its passkeys, to put them on another phone. */
export async function fingerprint(page: Page, passkeys: object[] = []) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true },
  });
  for (const credential of passkeys) await cdp.send('WebAuthn.addCredential', { authenticatorId, credential: credential as never });
  return {
    passkeys: async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials,
    refuse: (refuse: boolean) => cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: !refuse }),
  };
}

/** What whoever runs the server does for a reviewer who lost their passkey. */
export const enrolCode = (phone: string) =>
  execFileSync(`../backend/tmp/e2e-${port}`, ['enrol', `+2${phone}`], {
    env: {
      ...process.env,
      APP_ENV: 'dev',
      DATABASE_URL: main.replace(/[^/]*$/, `scouting_e2e_${port}`),
    },
    encoding: 'utf8',
  })
    .trim()
    .split(' ')
    .at(-1)!;

const sizes = {
  phone: { width: 412, height: 839 },
  small: { width: 320, height: 640 },
  /** What is left of a phone when its letters are twice as large. */ large: { width: 206, height: 420 },
  wide: { width: 1280, height: 860 },
};

/** Looks at one screen as a reader with a screen reader or a small phone would, in the dark and in the light. */
export async function look(page: Page, name: string) {
  await expect(page.locator('.loading')).toHaveCount(0);
  const before = page.viewportSize()!,
    mode = await page.evaluate(() => document.documentElement.dataset.mode),
    night = await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches);
  // The pictures with a dark and a light one follow the device. The rest follows what is set here.
  const turn = async (to?: 'dark' | 'light') => {
    await page.emulateMedia({ colorScheme: to ?? (night ? 'dark' : 'light') });
    await page.evaluate((to) => {
      if (to) document.documentElement.dataset.mode = to;
      else delete document.documentElement.dataset.mode;
    }, to);
  };
  for (const [size, viewport] of Object.entries(sizes)) {
    await page.setViewportSize(viewport);
    const wider = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(wider, `${name} scrolls sideways, ${size}`).toBeLessThanOrEqual(0);
    if (size === 'small' || size === 'large') continue;
    for (const to of ['dark', 'light'] as const) {
      await turn(to);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(
        violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' ')}`),
        `${name}, ${size}, ${to}`,
      ).toEqual([]);
      if (shots) await page.screenshot({ path: `${shots}/${name}-${size}-${to}.png`, fullPage: true });
    }
  }
  await turn(mode as 'dark' | 'light' | undefined);
  await page.emulateMedia({ colorScheme: night ? 'dark' : 'light' });
  await page.setViewportSize(before);
}

/** Answers the question over the page. */
export async function answer(page: Page, yes: string, text?: string) {
  const dialog = page.getByRole('dialog');
  if (text !== undefined) await dialog.getByRole('textbox').fill(text);
  await dialog.getByRole('button', { name: yes, exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** The reviewer on a new phone. The first passkey of all needs no code. Another one does. */
export async function reviewerIn(browser: Browser) {
  const page = await signIn(browser, reviewer, '/', (page) => fingerprint(page));
  const lost = page.getByRole('button', { name: 'المفتاح ضاع مني' }),
    device = page.getByLabel('اسم الجهاز');
  await expect(lost.or(device)).toBeVisible();
  if (await lost.isVisible()) {
    await lost.click();
    await page.getByLabel('كود التفعيل').fill(enrolCode(reviewer));
  }
  await device.fill('موبايل');
  await page.getByRole('button', { name: 'اعمل مفتاح دخول' }).click();
  return page;
}

/** A clip like a phone's: large, and longer than needed. No people in it. */
export function clip(name: string, seconds: number, size = '1920x1080') {
  mkdirSync('tmp', { recursive: true });
  const path = `tmp/${name}.mp4`;
  if (!existsSync(path))
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `testsrc2=size=${size}:rate=30:duration=${seconds}`,
      '-f',
      'lavfi',
      '-i',
      `sine=duration=${seconds}`,
      '-metadata',
      'location=+31.2001+029.9187/',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-b:v',
      '12M',
      '-minrate',
      '12M',
      '-maxrate',
      '12M',
      '-bufsize',
      '12M',
      '-x264-params',
      'nal-hrd=cbr',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      path,
    ]);
  return path;
}

/** The person looked at something else for two minutes, so the page asks the server again. */
export const comeBack = (page: Page) =>
  page.evaluate(() => {
    const real = Date.now,
      now = real(),
      turn = (hidden: boolean) => {
        Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      };
    turn(true);
    Date.now = () => now + 120_000;
    turn(false);
    Date.now = real;
  });
