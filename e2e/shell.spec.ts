import { expect, test, type Page } from '@playwright/test';

/** Collects console errors; the demo must run without any. */
function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

const shot = (name: string) => ({
  path: `test-results/screens/${test.info().project.name}-${name}.png`,
});

test('welcome screen', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?platform=windows');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.screenshot(shot('welcome'));
  expect(errors).toEqual([]);
});

test('workspace with demo project', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?demo=1&platform=windows');
  await expect(page.getByRole('heading', { name: 'Nachtlicht', level: 1 })).toBeVisible();
  await page.screenshot(shot('workspace'));

  // Keyboard: toggle the sidebar and open the shortcut overview.
  await page.keyboard.press('Control+b');
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Control+/');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.screenshot(shot('shortcuts'));
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('compact window and 200 % interface size', async ({ page }) => {
  await page.setViewportSize({ width: 980, height: 700 });
  await page.goto('/?demo=1&platform=windows');
  await page.screenshot(shot('compact'));
  // 200 % zoom on the minimum window = 480 CSS px.
  await page.setViewportSize({ width: 480, height: 320 });
  await page.screenshot(shot('zoom200'));
  await expect(page.getByRole('main')).toBeVisible();
});

test('macOS layout', async ({ page }) => {
  await page.goto('/?demo=1&platform=macos');
  await page.screenshot(shot('macos'));
});

test('beat import and playback simulation', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?platform=windows');
  const importBtn = page.getByRole('button', { name: /Import Beat|Beat importieren/ });
  await expect(importBtn).toBeEnabled();
  await importBtn.click();

  await expect(page.getByRole('heading', { name: 'Sunset Boulevard', level: 1 })).toBeVisible();
  const playBtn = page.getByRole('button', { name: /^(Play|Abspielen)$/ });
  await expect(playBtn).toBeEnabled();
  await page.screenshot(shot('imported-workspace'));

  await playBtn.click();
  await expect(page.getByRole('button', { name: /^Pause$/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('settings window', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?platform=windows#/settings');
  await page.setViewportSize({ width: 640, height: 480 });
  await expect(page.getByRole('tablist')).toBeVisible();
  await page.screenshot(shot('settings-general'));
  await page.getByRole('tab').nth(1).click();
  await page.screenshot(shot('settings-editor'));
  expect(errors).toEqual([]);
});
