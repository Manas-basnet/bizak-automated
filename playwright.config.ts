import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';

dotenv.config();

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [['html', { open: 'never' }], ['list']],
  use: {
    baseURL: process.env.BASE_URL ?? 'https://system.bizakerp.com',
    trace: 'on',
    screenshot: 'on',
    video: 'on',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    // 1. Login once, save the authenticated session to disk.
    {
      name: 'setup',
      testMatch: /.*\.setup\.ts$/,
    },

    // 2. Tests that exercise the login flow itself — no saved session.
    {
      name: 'auth-flows',
      testMatch: /tests[\\/]auth[\\/].*\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'] },
    },

    // 3. Everything else — runs already-logged-in via the saved session.
    {
      name: 'authed',
      testIgnore: /tests[\\/]auth[\\/].*\.spec\.ts$/,
      use: {
        ...devices['Desktop Chrome'],
        storageState: 'playwright/.auth/user.json',
      },
      dependencies: ['setup'],
    },
  ],
});
