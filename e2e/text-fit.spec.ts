import { expect, test, type Page } from '@playwright/test';
import { findOverflow, formatFindings } from './helpers/overflow';

/**
 * Text-fit regressions (plan S14e, R13): the core surfaces with worst-case
 * data (`?demo=worst`) in a compact window and at 200 % interface size must
 * show no clipped, spilling, overlapping or silently shortened text. The full
 * matrix runs with `pnpm test:ui:review`.
 */

async function expectFits(page: Page, root?: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  const findings = await findOverflow(page, { root });
  expect(findings, formatFindings(findings)).toEqual([]);
}

/** 200 % interface size on the minimum window (960 × 640) = 480 × 320 CSS px. */
const AT_200 = { width: 480, height: 320 };

test.describe('text fit: workspace', () => {
  test('compact window with long names', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.goto('/?demo=worst&platform=windows');
    await page.getByRole('heading', { level: 1 }).waitFor();
    await page.getByRole('button', { name: /Inspektor einblenden|Show Inspector/ }).click();
    await page.getByRole('tab', { name: /^(Aufnahmen|Takes)$/ }).click();
    await expectFits(page);
  });

  test('200 % interface size keeps grid chip, transport and editor usable', async ({ page }) => {
    await page.setViewportSize(AT_200);
    await page.goto('/?demo=worst&platform=windows');
    await page.getByRole('heading', { level: 1 }).waitFor();
    await expectFits(page);
    // The grid chip stays on screen next to the long title.
    const chip = await page
      .getByRole('button', { name: /Edit Grid|Raster bearbeiten/ })
      .boundingBox();
    expect(chip).not.toBeNull();
    expect((chip?.x ?? 0) + (chip?.width ?? 0)).toBeLessThanOrEqual(AT_200.width);
    // The lyric sheet keeps real room below the timeline (it had ~0 px before S14e).
    const editor = await page.getByRole('main').boundingBox();
    expect(editor?.height ?? 0).toBeGreaterThanOrEqual(110);
  });
});

test('transport fits the default window at 200 % (640 × 390 CSS px)', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 390 });
  await page.goto('/?demo=worst&platform=windows');
  await page.getByRole('heading', { level: 1 }).waitFor();
  await expectFits(page, '[role=group][aria-label]');
});

test.describe('text fit: overlays at 200 %', () => {
  test.use({ viewport: AT_200 });

  test('grid popover scrolls instead of running off screen', async ({ page }) => {
    await page.goto('/?demo=1&platform=windows');
    await page.getByRole('button', { name: /Edit Grid|Raster bearbeiten/ }).click();
    const popover = page.getByRole('dialog');
    await expect(popover).toBeVisible();
    const box = await popover.boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(AT_200.height);
    const lock = page.getByRole('switch', { name: /Raster sperren|Lock Grid/ });
    await lock.scrollIntoViewIfNeeded();
    await expect(lock).toBeInViewport();
  });

  test('export dialog buttons stay reachable', async ({ page }) => {
    await page.goto('/?demo=worst&platform=windows');
    await page.getByRole('button', { name: /^(Export|Exportieren)$/ }).click();
    const dialog = page.getByRole('dialog');
    const box = await dialog.boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(AT_200.height);
    const save = dialog.getByRole('button', { name: /^(Exportieren|Export)…$/ });
    await save.scrollIntoViewIfNeeded();
    await expect(save).toBeInViewport();
  });

  test('section context menu scrolls within the window', async ({ page }) => {
    await page.goto('/?demo=1&platform=windows');
    await page.locator('[data-section-id]').nth(1).click({ button: 'right' });
    const menu = page.getByRole('menu');
    const box = await menu.boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(AT_200.height);
  });

  test('welcome screen with recent projects scrolls from the top', async ({ page }) => {
    await page.goto('/?worst=1&platform=windows');
    const scroller = page.getByTestId('welcome-scroll');
    await expect(scroller).toBeVisible();
    // Nothing is pushed above the scroll origin (the old `justify-center` bug).
    const heading = page.getByRole('heading', { level: 1 });
    await scroller.evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect(heading).toBeInViewport();
  });
});

test.describe('text fit: settings and inspector', () => {
  test('settings audio with long device names', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 480 });
    await page.goto('/?worst=1&platform=windows#/settings');
    await page.getByRole('tab').nth(2).click();
    await expect(page.getByRole('combobox', { name: /Eingabegerät|Input device/ })).toBeVisible();
    await expectFits(page);
  });

  test('karaoke preview wraps a 60-letter word', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?demo=worst&platform=windows');
    const preview = page.locator('.lwh-karaoke[data-variant="preview"]');
    await expect(preview).toBeVisible();
    const overflow = await preview.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('pronunciation dialog replaces the word popover', async ({ page }) => {
    await page.goto('/?demo=1&platform=windows');
    await page.locator('.cm-lwh-rhyme.is-end').first().click();
    await page.keyboard.press('F2');
    const popover = page.getByRole('dialog', { name: /Wortdetails|Word Details/ });
    await expect(popover).toBeVisible();
    await page.getByRole('button', { name: /Aussprache anpassen|Adjust Pronunciation/ }).click();
    await expect(page.getByRole('dialog', { name: /anpassen|Adjust/ })).toBeVisible();
    await expect(popover).toBeHidden();
  });
});

test.describe('text fit: updates and about (S15)', () => {
  test('update banner wraps at 200 % with long names and portable hint', async ({ page }) => {
    await page.setViewportSize(AT_200);
    await page.goto('/?demo=worst&update=available&portable=1&platform=windows');
    const banner = page.getByTestId('update-banner');
    await banner.waitFor({ timeout: 15_000 });
    await expectFits(page);
    // Every banner action stays inside the window.
    for (const button of await banner.getByRole('button').all()) {
      const box = await button.boundingBox();
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(AT_200.width);
    }
  });

  test('about dialog with licence notices at 200 %', async ({ page }) => {
    await page.setViewportSize(AT_200);
    await page.goto('/?demo=1&portable=1&platform=windows');
    await page.waitForFunction(() => '__lwhMenu' in globalThis);
    await page.evaluate(() => {
      (globalThis as unknown as { __lwhMenu: (id: string) => void }).__lwhMenu('app.about');
    });
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    await dialog
      .getByRole('button', { name: /Lizenzen von Drittanbietern|Third-Party Licenses/ })
      .click();
    await page.getByTestId('about-notices').getByRole('table').first().waitFor();
    await expectFits(page, '[role="dialog"]');
  });
});
