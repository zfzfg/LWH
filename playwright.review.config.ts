import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * UI review matrix (plan S14e): every surface × window sizes × interface
 * scales × light/dark × DE/EN, with the text-fit detector. Slower than
 * `pnpm test:ui`, therefore its own command: `pnpm test:ui:review`.
 */
const PORT = 1421;

export default defineConfig({
  ...base,
  // A production build of the browser demo on its own port: edits during a
  // long review run cannot hot-reload into half of the screenshots, and the
  // dev server of `pnpm test:ui` / `pnpm tauri dev` (1420) stays free.
  webServer: {
    command: `pnpm exec vite build --outDir .cache/review-dist --emptyOutDir --logLevel warn && pnpm exec vite preview --outDir .cache/review-dist --port ${String(PORT)} --strictPort`,
    url: `http://localhost:${String(PORT)}`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
  use: { ...base.use, baseURL: `http://localhost:${String(PORT)}` },
  testIgnore: [],
  testMatch: ['**/ui-review.spec.ts'],
  outputDir: 'test-results/playwright-review',
  reporter: [['list'], ['json', { outputFile: 'test-results/review/report.json' }]],
  timeout: 45_000,
});
