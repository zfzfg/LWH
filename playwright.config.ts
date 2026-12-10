import { defineConfig, devices } from '@playwright/test';

/**
 * UI smoke tests and screenshots against the browser demo (MockBackend, plan
 * §2.7). Run with `pnpm test:ui`; screenshots land in `test-results/screens/`.
 */
export default defineConfig({
  testDir: 'e2e',
  // The full review matrix (S14e) runs separately: `pnpm test:ui:review`.
  testIgnore: ['**/ui-review.spec.ts'],
  outputDir: 'test-results/playwright',
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:1420',
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'dark-de',
      use: { ...devices['Desktop Chrome'], colorScheme: 'dark', locale: 'de-DE' },
    },
    {
      name: 'light-de',
      use: { ...devices['Desktop Chrome'], colorScheme: 'light', locale: 'de-DE' },
    },
    {
      name: 'dark-en',
      use: { ...devices['Desktop Chrome'], colorScheme: 'dark', locale: 'en-US' },
    },
    {
      name: 'light-en',
      use: { ...devices['Desktop Chrome'], colorScheme: 'light', locale: 'en-US' },
    },
  ],
  webServer: {
    command: 'pnpm dev',
    url: 'http://localhost:1420',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
