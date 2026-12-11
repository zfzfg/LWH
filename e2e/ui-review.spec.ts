import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { findOverflow, formatFindings, type OverflowFinding } from './helpers/overflow';

/**
 * UI review matrix (plan S14e, reused by S16): drives every surface of the app
 * in the browser demo, stores a screenshot per project (light/dark × DE/EN),
 * window size and interface scale, and runs the text-fit detector on each.
 *
 * Run with `pnpm test:ui:review`. Screenshots land in
 * `test-results/review/<project>/<size>/<scene>.png`, the findings in
 * `test-results/review/findings-<project>.json`.
 *
 * The interface scale (`uiScale`, plan D31) is a webview zoom: the CSS
 * viewport shrinks by the scale while the device pixel ratio grows. That is
 * emulated exactly with `viewport = window / scale` and
 * `deviceScaleFactor = scale`.
 */

type WindowKind = 'main' | 'settings' | 'stage';

interface Size {
  id: string;
  width: number;
  height: number;
  scale: number;
}

/** Main window: 1280 px, compact ~1000 px, minimum 960 × 640, 125–200 %. */
const MAIN_SIZES: Size[] = [
  { id: 'w1280', width: 1280, height: 800, scale: 1 },
  { id: 'w1000', width: 1000, height: 700, scale: 1 },
  { id: 'min', width: 960, height: 640, scale: 1 },
  { id: 's125', width: 1280, height: 800, scale: 1.25 },
  { id: 's150', width: 1280, height: 800, scale: 1.5 },
  { id: 's175', width: 1280, height: 800, scale: 1.75 },
  { id: 's200', width: 960, height: 640, scale: 2 },
];

/**
 * Settings window: 640 × 480 at 100 %; since S14e the window grows with the
 * interface scale (CSS size stays 640 × 480) unless the screen is too small –
 * `short` emulates a clamped window on a small screen.
 */
const SETTINGS_SIZES: Size[] = [
  { id: 'set100', width: 640, height: 480, scale: 1 },
  { id: 'set200', width: 1280, height: 960, scale: 2 },
  { id: 'setShort', width: 960, height: 540, scale: 1.5 },
];

/** Stage window: default 1024 × 640, minimum 480 × 320, 200 %. */
const STAGE_SIZES: Size[] = [
  { id: 'stage', width: 1024, height: 640, scale: 1 },
  { id: 'stageMin', width: 480, height: 320, scale: 1 },
  { id: 'stage200', width: 1024, height: 640, scale: 2 },
];

interface Scene {
  name: string;
  window: WindowKind;
  url: string;
  /** Prepares the state after navigation. */
  prepare?: (page: Page) => Promise<void>;
  /** Runs before navigation (e.g. seeds localStorage). */
  init?: (page: Page) => Promise<void>;
  /** Restricts the overflow scan (e.g. to a popover). */
  root?: string;
}

const DE_EN = (de: string, en: string) => new RegExp(`^(${de}|${en})$`);

async function ensureInspector(page: Page) {
  const tablist = page
    .getByRole('tablist')
    .filter({ has: page.getByRole('tab', { name: /KI|AI/ }) });
  if ((await tablist.count()) === 0 || !(await tablist.first().isVisible())) {
    await page.getByRole('button', { name: /Inspektor einblenden|Show Inspector/ }).click();
  }
}

async function inspectorTab(page: Page, de: string, en: string) {
  await ensureInspector(page);
  await page.getByRole('tab', { name: DE_EN(de, en) }).click();
}

async function ensureSidebar(page: Page) {
  if ((await page.getByRole('navigation').count()) === 0) {
    await page.getByRole('button', { name: /Seitenleiste einblenden|Show Sidebar/ }).click();
  }
}

/** The start-up update check runs a few seconds after launch (S15). */
async function waitForBanner(page: Page) {
  await page.getByTestId('update-banner').waitFor({ timeout: 15_000 });
}

/**
 * Editor rhyme marks settle asynchronously: the rhyme service debounces
 * 200 ms, then the backend analysis is pushed into the CodeMirror
 * decorations (`.cm-lwh-rhyme` spans, plus the `.cm-lwh-schema` gutter
 * chips from the same push). The fixed 350 ms settle in `check` raced that
 * under parallel load and some screenshots missed the highlights (round-6
 * review). Wait for a settled mark instead; fail loudly on timeout — a
 * silent proceed would photograph the unsettled editor, which is exactly
 * the flake this guards against.
 */
async function waitForRhymes(page: Page) {
  await page.locator('.cm-lwh-rhyme').first().waitFor({ timeout: 10_000 });
}

/** „LWH-Hilfe“ is menu-only; the mock exposes the menu action (S16). */
async function openUserGuide(page: Page) {
  await page.waitForFunction(() => '__lwhMenu' in globalThis);
  await page.evaluate(() => {
    (globalThis as unknown as { __lwhMenu: (id: string) => void }).__lwhMenu('help.userGuide');
  });
  await page
    .getByText(/Tempo und Takt-Raster korrigieren|Correcting Tempo and Bar Grid/)
    .first()
    .waitFor();
}

/** „Über LWH“ is menu-only; the mock exposes the menu action (S15). */
async function openAbout(page: Page, notices: boolean) {
  await page.waitForFunction(() => '__lwhMenu' in globalThis);
  await page.evaluate(() => {
    (globalThis as unknown as { __lwhMenu: (id: string) => void }).__lwhMenu('app.about');
  });
  await page.getByRole('dialog').waitFor();
  if (notices) {
    await page
      .getByRole('button', { name: /Lizenzen von Drittanbietern|Third-Party Licenses/ })
      .click();
    await page.getByTestId('about-notices').getByRole('table').first().waitFor();
  }
}

async function settingsTab(page: Page, index: number) {
  await page.getByRole('tab').nth(index).click();
}

const RECOVERY_ENTRY = {
  project: {
    schemaVersion: 1,
    id: 'recovered-1',
    meta: {
      title: 'Mitternachtsspaziergang durch die verregneten Straßen von Neukölln',
      songLanguage: 'de',
      keywords: [],
      createdAt: '2026-12-10T08:00:00Z',
      modifiedAt: '2026-12-10T08:05:00Z',
    },
    audio: {
      path: '/demo/nachtlicht-beat.wav',
      fileName: 'nachtlicht-beat.wav',
      hash: 'blake3:demo',
      durationSec: 180,
      sampleRate: 44100,
      channels: 2,
    },
    grid: null,
    sections: [],
    notes: '',
    orphanedLyrics: [],
  },
  filePath: null,
  savedAt: '2026-12-10T08:05:00Z',
};

const SCENES: Scene[] = [
  // ── Main window: welcome, import, overlays ────────────────────────────
  { name: 'welcome', window: 'main', url: '/?platform=windows' },
  { name: 'welcome-recents', window: 'main', url: '/?worst=1&platform=windows' },
  {
    name: 'welcome-recovery',
    window: 'main',
    url: '/?worst=1&platform=windows',
    init: async (page) => {
      await page.addInitScript((entry) => {
        localStorage.setItem('lwh.demo.recovery', JSON.stringify([['recovered-1', entry]]));
      }, RECOVERY_ENTRY);
    },
  },
  {
    name: 'drop-overlay',
    window: 'main',
    url: '/?platform=windows',
    prepare: async (page) => {
      await page.evaluate(() => {
        const dt = new DataTransfer();
        dt.items.add(new File(['x'], 'beat.mp3', { type: 'audio/mpeg' }));
        document.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
      });
      await page
        .getByText(/Loslassen zum Importieren|Drop to Import/)
        .first()
        .waitFor();
    },
  },
  {
    name: 'import-progress',
    window: 'main',
    url: '/?worst=1&platform=windows',
    prepare: async (page) => {
      await page.getByRole('button', { name: /Import Beat|Beat importieren/ }).click();
      await page.getByRole('progressbar').first().waitFor();
    },
  },
  // ── Workspace ─────────────────────────────────────────────────────────
  { name: 'workspace', window: 'main', url: '/?demo=1&platform=windows' },
  { name: 'workspace-mac', window: 'main', url: '/?demo=1&platform=macos' },
  { name: 'workspace-worst', window: 'main', url: '/?demo=worst&platform=windows' },
  {
    name: 'sidebar-worst',
    window: 'main',
    url: '/?demo=worst&platform=windows',
    prepare: ensureSidebar,
  },
  { name: 'tempo-map', window: 'main', url: '/?demo=1&tempoMap=1&platform=windows' },
  {
    name: 'tempo-segment-popover',
    window: 'main',
    url: '/?demo=1&tempoMap=1&platform=windows',
    prepare: async (page) => {
      await page.getByTestId('tempo-segment-chip-1').click();
      await page.getByRole('spinbutton', { name: 'Tempo' }).waitFor();
    },
  },
  {
    name: 'grid-popover',
    window: 'main',
    url: '/?demo=1&platform=windows',
    prepare: async (page) => {
      await page.getByRole('button', { name: /Edit Grid|Raster bearbeiten/ }).click();
      await page.getByRole('spinbutton', { name: /Tempo/ }).waitFor();
    },
  },
  {
    name: 'section-menu',
    window: 'main',
    url: '/?demo=worst&platform=windows',
    prepare: async (page) => {
      await page.locator('[data-section-id]').nth(1).click({ button: 'right' });
      await page.getByRole('menu').waitFor();
    },
  },
  {
    name: 'section-rename',
    window: 'main',
    url: '/?demo=1&platform=windows',
    prepare: async (page) => {
      await page.locator('[data-section-id]').nth(1).dblclick();
      await page.getByPlaceholder(/Section name|Name der Sektion/).waitFor();
    },
  },
  {
    name: 'song-info',
    window: 'main',
    url: '/?demo=worst&platform=windows',
    prepare: async (page) => {
      await page.getByRole('button', { name: /Song-Info|Song Info/ }).click();
      await page.getByRole('radio', { name: /Deutsch|German/ }).waitFor();
    },
  },
  {
    name: 'find-bar',
    window: 'main',
    url: '/?demo=1&platform=windows',
    prepare: async (page) => {
      await page.locator('[data-section-editor] .cm-content').nth(1).click();
      await page.keyboard.press('Control+h');
      await page.keyboard.type('nacht');
      await page.waitForTimeout(200);
    },
  },
  {
    name: 'word-popover',
    window: 'main',
    url: '/?demo=1&platform=windows',
    prepare: async (page) => {
      await page.locator('.cm-lwh-rhyme.is-end').first().click();
      await page.keyboard.press('F2');
      await page.getByRole('dialog').waitFor();
    },
  },
  {
    name: 'pronunciation-dialog',
    window: 'main',
    url: '/?demo=1&platform=windows',
    prepare: async (page) => {
      await page.locator('.cm-lwh-rhyme.is-end').first().click();
      await page.keyboard.press('F2');
      await page.getByRole('button', { name: /Aussprache anpassen|Adjust Pronunciation/ }).click();
      await page.getByRole('dialog').getByRole('textbox').first().waitFor();
    },
  },
  {
    name: 'inspector-preview',
    window: 'main',
    url: '/?demo=worst&platform=windows',
    prepare: (page) => inspectorTab(page, 'Vorschau', 'Preview'),
  },
  {
    name: 'inspector-rhymes',
    window: 'main',
    url: '/?demo=1&platform=windows',
    prepare: async (page) => {
      await inspectorTab(page, 'Reime', 'Rhymes');
      await page.getByLabel(/Wort für Reime|Word for rhymes/).fill('Regen');
      await page.getByRole('button', { name: /Segen/ }).first().waitFor();
    },
  },
  {
    name: 'inspector-rhymes-empty',
    window: 'main',
    url: '/?demo=1&platform=windows',
    prepare: (page) => inspectorTab(page, 'Reime', 'Rhymes'),
  },
  {
    name: 'inspector-takes',
    window: 'main',
    url: '/?demo=worst&platform=windows',
    prepare: (page) => inspectorTab(page, 'Aufnahmen', 'Takes'),
  },
  {
    name: 'inspector-ai',
    window: 'main',
    url: '/?demo=worst&platform=windows',
    prepare: (page) => inspectorTab(page, 'KI', 'AI'),
  },
  {
    name: 'inspector-ai-results',
    window: 'main',
    url: '/?demo=1&platform=windows',
    prepare: async (page) => {
      await inspectorTab(page, 'KI', 'AI');
      await page.getByRole('button', { name: /Next Line|Nächste Zeile/ }).click();
      await page
        .getByRole('button', { name: /Insert:|Einfügen:/ })
        .first()
        .waitFor();
    },
  },
  {
    name: 'inspector-ai-off',
    window: 'main',
    url: '/?demo=1&platform=windows',
    init: async (page) => {
      await page.addInitScript(() => {
        localStorage.setItem(
          'lwh.demo.settings',
          JSON.stringify({ aiEnabled: false, aiProviders: [], aiDefaultProviderId: null }),
        );
      });
    },
    prepare: (page) => inspectorTab(page, 'KI', 'AI'),
  },
  // ── Dialogs ───────────────────────────────────────────────────────────
  {
    name: 'export-dialog',
    window: 'main',
    url: '/?demo=worst&platform=windows',
    prepare: async (page) => {
      await page.getByRole('button', { name: /^(Export|Exportieren)$/ }).click();
      await page.getByRole('dialog').waitFor();
    },
  },
  {
    name: 'export-dialog-pdf',
    window: 'main',
    url: '/?demo=1&platform=windows',
    prepare: async (page) => {
      await page.getByRole('button', { name: /^(Export|Exportieren)$/ }).click();
      await page.getByRole('radio', { name: 'PDF' }).click();
    },
  },
  {
    name: 'unsaved-dialog',
    window: 'main',
    url: '/?demo=1&platform=windows',
    prepare: async (page) => {
      await page.locator('[data-section-editor] .cm-content').first().click();
      await page.keyboard.type('x');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Control+n');
      await page.getByRole('alertdialog').waitFor();
    },
  },
  {
    name: 'reanalyze-dialog',
    window: 'main',
    url: '/?demo=1&platform=windows',
    prepare: async (page) => {
      // Edit the structure (rename), then ask for a new detection.
      await page.locator('[data-section-id]').nth(1).dblclick();
      const input = page.getByPlaceholder(/Section name|Name der Sektion/);
      await input.fill('Umbenannt');
      await input.press('Enter');
      await ensureSidebar(page);
      await page
        .getByRole('button', { name: /Struktur neu erkennen|Detect Structure Again/ })
        .click();
      await page.getByRole('alertdialog').waitFor();
    },
  },
  {
    name: 'shortcuts-dialog',
    window: 'main',
    url: '/?demo=1&platform=windows',
    prepare: async (page) => {
      await page.keyboard.press('Control+/');
      await page.getByRole('dialog').waitFor();
    },
  },
  {
    name: 'toast',
    window: 'main',
    url: '/?demo=1&platform=windows',
    prepare: async (page) => {
      await page.keyboard.press('Control+s');
      await page.locator('[data-sonner-toast]').first().waitFor();
      await page.waitForTimeout(500);
    },
  },
  // ── Updates & About (S15) ─────────────────────────────────────────────
  {
    name: 'update-banner',
    window: 'main',
    url: '/?demo=1&update=available&platform=windows',
    prepare: (page) => waitForBanner(page),
  },
  {
    name: 'update-banner-worst',
    window: 'main',
    url: '/?demo=worst&update=available&platform=windows',
    prepare: (page) => waitForBanner(page),
  },
  {
    name: 'update-banner-portable',
    window: 'main',
    url: '/?update=available&portable=1&platform=windows',
    prepare: (page) => waitForBanner(page),
  },
  {
    name: 'changelog-dialog',
    window: 'main',
    url: '/?demo=1&update=available&platform=windows',
    prepare: async (page) => {
      await waitForBanner(page);
      await page.getByRole('button', { name: /Änderungen ansehen|View Changes/ }).click();
      await page
        .getByRole('heading', { name: /^Version / })
        .first()
        .waitFor();
    },
  },
  {
    name: 'about-dialog',
    window: 'main',
    url: '/?demo=1&platform=windows',
    prepare: (page) => openAbout(page, false),
  },
  {
    name: 'about-notices',
    window: 'main',
    url: '/?demo=1&portable=1&platform=windows',
    prepare: (page) => openAbout(page, true),
  },
  {
    name: 'user-guide-dialog',
    window: 'main',
    url: '/?demo=1&platform=windows',
    prepare: (page) => openUserGuide(page),
  },
  // ── Settings window ───────────────────────────────────────────────────
  { name: 'settings-general', window: 'settings', url: '/?worst=1&platform=windows#/settings' },
  {
    name: 'settings-editor',
    window: 'settings',
    url: '/?worst=1&platform=windows#/settings',
    prepare: (page) => settingsTab(page, 1),
  },
  {
    name: 'settings-audio',
    window: 'settings',
    url: '/?worst=1&platform=windows#/settings',
    prepare: (page) => settingsTab(page, 2),
  },
  {
    name: 'settings-audio-ml',
    window: 'settings',
    url: '/?worst=1&platform=windows#/settings',
    prepare: async (page) => {
      await settingsTab(page, 2);
      await page
        .getByRole('heading', { name: /Präzise Analyse|Precise Analysis/ })
        .scrollIntoViewIfNeeded();
    },
  },
  {
    name: 'settings-ai',
    window: 'settings',
    url: '/?worst=1&platform=windows#/settings',
    prepare: (page) => settingsTab(page, 3),
  },
  {
    name: 'settings-ai-test',
    window: 'settings',
    url: '/?worst=1&platform=windows#/settings',
    prepare: async (page) => {
      await settingsTab(page, 3);
      await page
        .getByRole('button', { name: /Verbindung testen|Test Connection/ })
        .first()
        .click();
      await page.waitForTimeout(600);
    },
  },
  {
    name: 'settings-editor-sections',
    window: 'settings',
    url: '/?worst=1&platform=windows#/settings',
    prepare: async (page) => {
      await settingsTab(page, 1);
      await page
        .getByRole('heading', { name: /Sektionstypen|Section Types/ })
        .scrollIntoViewIfNeeded();
    },
  },
  {
    name: 'settings-updates',
    window: 'settings',
    url: '/?worst=1&platform=windows#/settings',
    prepare: (page) => settingsTab(page, 4),
  },
  {
    name: 'settings-updates-available',
    window: 'settings',
    url: '/?worst=1&update=available&platform=windows#/settings',
    prepare: async (page) => {
      await settingsTab(page, 4);
      await page.getByRole('button', { name: /Jetzt suchen|Check Now/ }).click();
      await page.getByRole('button', { name: /Änderungen ansehen|View Changes/ }).click();
      await page
        .getByRole('heading', { name: /^Version / })
        .first()
        .waitFor();
    },
  },
  // ── Stage window ──────────────────────────────────────────────────────
  { name: 'stage-empty', window: 'stage', url: '/?platform=windows#/stage' },
];

/** Stage with content needs the main tab as data source (BroadcastChannel). */
const STAGE_WITH_PROJECT = ['demo=1', 'demo=worst'];

const findingsByProject = new Map<string, Record<string, OverflowFinding[]>>();

function record(project: string, key: string, findings: OverflowFinding[]) {
  const all = findingsByProject.get(project) ?? {};
  all[key] = findings;
  findingsByProject.set(project, all);
}

// Playwright requires the object pattern for the fixtures argument.
// eslint-disable-next-line no-empty-pattern
test.afterAll(({}, testInfo) => {
  const project = testInfo.project.name;
  const all = findingsByProject.get(project);
  if (!all) return;
  const file = path.join(
    'test-results',
    'review',
    `findings-${project}-${String(testInfo.workerIndex)}.json`,
  );
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(all, null, 2));
});

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  // Popover/dialog entry animations are < 300 ms (plan §3.7).
  await page.waitForTimeout(350);
}

async function check(page: Page, sceneName: string, size: Size, root?: string) {
  const project = test.info().project.name;
  await settle(page);
  await page.screenshot({
    path: path.join('test-results', 'review', project, size.id, `${sceneName}.png`),
  });
  const findings = await findOverflow(page, { root });
  record(project, `${size.id}/${sceneName}`, findings);
  expect.soft(findings, formatFindings(findings)).toEqual([]);
}

function sizesFor(kind: WindowKind): Size[] {
  return kind === 'main' ? MAIN_SIZES : kind === 'settings' ? SETTINGS_SIZES : STAGE_SIZES;
}

for (const kind of ['main', 'settings', 'stage'] as const) {
  for (const size of sizesFor(kind)) {
    test.describe(`${kind} ${size.id}`, () => {
      test.use({
        viewport: {
          width: Math.round(size.width / size.scale),
          height: Math.round(size.height / size.scale),
        },
        deviceScaleFactor: size.scale,
      });

      for (const scene of SCENES.filter((s) => s.window === kind)) {
        test(scene.name, async ({ page }) => {
          const errors: string[] = [];
          page.on('pageerror', (error) => errors.push(error.message));
          await scene.init?.(page);
          await page.goto(scene.url);
          await page.locator('#root > *').first().waitFor();
          await scene.prepare?.(page);
          // Main-window demo=1 scenes show the editor; its rhyme highlights
          // must have settled before the screenshot (see waitForRhymes).
          // Excluded: welcome/import (no editor) and demo=worst — its
          // LONG_LINES end words share no tail/vowel, so the analysis
          // legitimately yields no end-rhyme marks to wait for.
          if (scene.window === 'main' && scene.url.includes('demo=1')) {
            await waitForRhymes(page);
          }
          await check(page, scene.name, size, scene.root);
          expect(errors).toEqual([]);
        });
      }

      if (kind === 'stage') {
        for (const query of STAGE_WITH_PROJECT) {
          test(`stage-${query.replace('demo=', '')}`, async ({ page }) => {
            // The main tab needs its regular size (stage button in the docked inspector).
            await page.setViewportSize({ width: 1280, height: 800 });
            await page.goto(`/?${query}&platform=windows`);
            await page.getByRole('heading', { level: 1 }).waitFor();
            const popupPromise = page.waitForEvent('popup');
            await page.getByRole('button', { name: /Stage Window|Bühnenfenster/ }).click();
            const stage = await popupPromise;
            await stage.setViewportSize({
              width: Math.round(size.width / size.scale),
              height: Math.round(size.height / size.scale),
            });
            await stage.locator('.lwh-stage').waitFor();
            await stage.keyboard.press('ArrowRight');
            await check(stage, `stage-${query.replace('demo=', '')}`, size);
            await stage.close();
          });
        }
      }
    });
  }
}
