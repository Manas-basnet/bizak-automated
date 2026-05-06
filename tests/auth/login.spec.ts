import { test, expect } from '@playwright/test';

const EMAIL = process.env.TEST_EMAIL;
const PASSWORD = process.env.TEST_PASSWORD;

if (!EMAIL || !PASSWORD) {
  throw new Error('TEST_EMAIL and TEST_PASSWORD must be set in .env');
}

test.describe('Login', () => {
  test('logs in with valid credentials and lands on the dashboard', async ({ page }) => {
    test.setTimeout(90_000);

    await page.goto('/account/login');

    await page.waitForLoadState('networkidle');

    const emailField = page
      .locator('input[type="email"], input[formcontrolname="email" i], input[name="email" i]')
      .first();
    await expect(emailField, 'Email input not found — see docs/selectors.md').toBeVisible({
      timeout: 10_000,
    });
    await emailField.fill(EMAIL);

    const passwordField = page
      .locator('input[type="password"], input[formcontrolname="password" i], input[name="password" i]')
      .first();
    await expect(passwordField, 'Password input not found — see docs/selectors.md').toBeVisible();
    await passwordField.fill(PASSWORD);

    const loginButton = page
      .getByRole('button', { name: /log\s*in|sign\s*in|submit/i })
      .first();
    await expect(loginButton, 'Login button not found — see docs/selectors.md').toBeVisible();
    await loginButton.click();

    await page.waitForURL(/\/app\/main\/dashboard/, { timeout: 30_000 });
    await expect(page).toHaveURL(/\/app\/main\/dashboard/);
  });
});
