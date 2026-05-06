import { test as setup, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

const EMAIL = process.env.TEST_EMAIL;
const PASSWORD = process.env.TEST_PASSWORD;

if (!EMAIL || !PASSWORD) {
  throw new Error('TEST_EMAIL and TEST_PASSWORD must be set in .env');
}

const authDir = path.join(__dirname, '..', 'playwright', '.auth');
const authFile = path.join(authDir, 'user.json');
const originFile = path.join(authDir, 'origin.json');

setup('authenticate once and persist the session', async ({ page }) => {
  // The tenant login is occasionally slow (post-redirect dashboard load can
  // take 20-30 s); the default 30 s test timeout is too tight.
  setup.setTimeout(90_000);

  // Login lives on the configured baseURL (system.bizakerp.com).
  await page.goto('/account/login');
  await page.waitForLoadState('networkidle');

  await page
    .locator('input[type="email"], input[formcontrolname="email" i], input[name="email" i]')
    .first()
    .fill(EMAIL);

  await page
    .locator('input[type="password"], input[formcontrolname="password" i], input[name="password" i]')
    .first()
    .fill(PASSWORD);

  await page.getByRole('button', { name: /log\s*in|sign\s*in|submit/i }).first().click();

  // The app may redirect to a tenant subdomain (e.g. system.bizakerp.com →
  // 0.bizakerp.com). The path is stable, so match path-only.
  await page.waitForURL(/\/app\/main\/dashboard/, { timeout: 30_000 });
  await expect(page).toHaveURL(/\/app\/main\/dashboard/);

  // Capture the post-login origin so subsequent tests can navigate on the
  // same host. Writing back to system.bizakerp.com after the redirect can
  // break the session for tenants on a numeric subdomain.
  const tenantOrigin = new URL(page.url()).origin;

  fs.mkdirSync(authDir, { recursive: true });
  await page.context().storageState({ path: authFile });
  fs.writeFileSync(originFile, JSON.stringify({ origin: tenantOrigin }, null, 2));
});
