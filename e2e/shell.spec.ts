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
  await expect(page.getByRole('slider', { name: 'Timeline' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('timeline zoom, seek, loop, and volume controls', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?demo=1&platform=windows');
  const timelineSlider = page.getByRole('slider', { name: 'Timeline' });
  await expect(timelineSlider).toBeVisible();

  // Zoom in and show whole song.
  await page.getByRole('button', { name: /Zoom In|Timeline vergrößern/ }).click();
  await expect(page.getByRole('button', { name: /Zoom Out|Timeline verkleinern/ })).toBeEnabled();

  // Click waveform to seek and drag ruler to create a loop.
  const box = await timelineSlider.boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.5);
    await page.mouse.move(box.x + box.width * 0.25, box.y - 40);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.55, box.y - 40);
    await page.mouse.up();
  }

  await expect(page.getByRole('button', { name: 'Loop', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('slider', { name: /Loop Start|Loop-Anfang/ })).toBeVisible();
  await page.screenshot(shot('timeline-zoom-loop'));

  expect(errors).toEqual([]);
});

test('grid popover and metronome toggle', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?demo=1&platform=windows');
  await expect(page.getByRole('heading', { name: 'Nachtlicht', level: 1 })).toBeVisible();

  // Grid chip opens the popover with the demo grid (92 BPM · 4/4).
  await page.getByRole('button', { name: /Edit Grid|Raster bearbeiten/ }).click();
  await expect(page.getByRole('spinbutton', { name: /Tempo/ })).toBeVisible();
  await page.screenshot(shot('grid-popover'));
  await page.keyboard.press('Escape');

  // K toggles the metronome (click the quiet karaoke header to clear button focus).
  await page.locator('.lwh-k-header').click();
  await page.keyboard.press('k');
  await expect(page.getByRole('button', { name: /Metronome|Metronom/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('k');
  await expect(page.getByRole('button', { name: /Metronome|Metronom/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  expect(errors).toEqual([]);
});

test('sections, vocal space and key chip (S06)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?demo=1&platform=windows');
  await expect(page.getByRole('heading', { name: 'Nachtlicht', level: 1 })).toBeVisible();
  await expect(page.getByTestId('section-track')).toBeVisible();
  await expect(page.getByText(/^(a-Moll|A minor)$/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Strophe 1|Verse 1/ }).first()).toBeVisible();
  await page.screenshot(shot('sections'));

  // Drag the first boundary (intro|verse) to the right by roughly two bars.
  const handle = page.getByTestId('section-boundary-0');
  await expect(handle).toHaveAttribute('aria-valuenow', '4');
  const box = await handle.boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 44, box.y + box.height / 2);
    await page.mouse.up();
  }
  const newNow = Number(await handle.getAttribute('aria-valuenow'));
  expect(newNow).toBeGreaterThanOrEqual(5);

  // Double-click the verse block to rename inline; undo restores the name.
  await page.locator('[data-section-id]').nth(1).dblclick();
  const input = page.getByPlaceholder(/Section name|Sektionsname|Name der Sektion/);
  await expect(input).toBeVisible();
  await input.fill('Umbenannt');
  await input.press('Enter');
  await expect(page.getByRole('button', { name: /Umbenannt/ }).first()).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('button', { name: /Umbenannt/ }).first()).toBeHidden();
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
  await page.getByRole('tab').nth(2).click();
  await expect(page.getByRole('combobox').first()).toBeVisible();
  await expect(page.getByRole('combobox', { name: /Eingabegerät|Input device/ })).toBeVisible();
  await page.screenshot(shot('settings-audio'));
  await page.getByRole('tab').nth(3).click();
  await expect(page.getByRole('switch', { name: /KI-Assistent|AI Assistant/ })).toBeVisible();
  await page.screenshot(shot('settings-ai'));
  expect(errors).toEqual([]);
});

test('precise analysis (ML) section: download, progress, choice (S14)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?platform=windows#/settings');
  await page.setViewportSize({ width: 680, height: 900 });
  await page.getByRole('tab').nth(2).click();
  const heading = page.getByRole('heading', { name: /Präzise Analyse|Precise Analysis/ });
  await heading.scrollIntoViewIfNeeded();
  const toggle = page.getByRole('switch', {
    name: /Präzise Analyse verwenden|Use Precise Analysis/,
  });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await page.screenshot(shot('settings-ml'));
  await page.getByRole('button', { name: /(Laden|Download) \(83[,.]2 MB\)/ }).click();
  await expect(page.getByRole('progressbar').first()).toBeVisible();
  await page.screenshot(shot('settings-ml-downloading'));
  await expect(page.getByRole('button', { name: /Entfernen|Remove/ })).toBeVisible({
    timeout: 5000,
  });
  await toggle.click();
  await page.getByRole('radio', { name: /final0/ }).click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await page.screenshot(shot('settings-ml-installed'));
  // Leave the demo storage clean for the other scenarios.
  await page.getByRole('button', { name: /Entfernen|Remove/ }).click();
  await toggle.click();
  expect(errors).toEqual([]);
});

test('lyrics editor: typing, bar gutter, find and song info (S07)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?demo=1&platform=windows');
  const intro = page.locator('[data-section-editor] .cm-content').first();
  await intro.click();
  await page.keyboard.type('Erste Zeile im Intro');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('nach einem Pausentakt');
  // Bars 1–3 are used, the empty line is a rest bar, the count arrives async.
  await expect(page.getByText(/1 (Takt frei|bar left)/)).toBeVisible();
  await expect(intro.locator('.cm-line[data-syl]').first()).toHaveAttribute('data-syl', '7');
  await page.screenshot(shot('editor'));

  // Esc leaves the editor; the space bar then plays.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: /^(Pause)$/ })).toBeVisible();
  await page.keyboard.press('Space');

  await page.keyboard.press('Control+f');
  await page.keyboard.type('nachtlicht');
  await expect(page.getByText(/1 (von|of) 2/)).toBeVisible();
  await page.screenshot(shot('editor-find'));
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: /Song-Info|Song Info/ }).click();
  await expect(page.getByRole('radio', { name: /Deutsch|German/ })).toBeVisible();
  await page.screenshot(shot('song-info'));
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('karaoke preview, count-in and tap-to-sync (S08)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?demo=1&platform=windows');
  const preview = page.locator('.lwh-karaoke[data-variant="preview"]');
  await expect(preview).toBeVisible();
  await expect(
    preview.locator('.lwh-k-base').getByText('Neonlicht im Regen, die Stadt atmet leise'),
  ).toBeVisible();

  // Enable count-in and press play: countdown overlay appears before music advances.
  await page.getByRole('button', { name: /^(Count-In|Einzähler)$/ }).click();
  await page.getByRole('button', { name: /^(Play|Abspielen)$/ }).click();
  await expect(preview.locator('.lwh-k-countin[data-visible="true"]')).toBeVisible();
  await page.screenshot(shot('karaoke-preview'));

  // Pause, turn count-in off, then record timing on the first sung line with J.
  await page.getByRole('button', { name: /^Pause$/ }).click();
  await page.getByRole('button', { name: /^(Count-In|Einzähler)$/ }).click();
  await page.getByRole('button', { name: /Record Timing|Timing aufnehmen/ }).click();
  await expect(preview.locator('.lwh-k-sync')).toBeVisible();
  await page.getByRole('button', { name: /^(Play|Abspielen)$/ }).click();
  await page.keyboard.press('j');
  await expect(page.locator('.cm-lwh-bar.is-override').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(preview.locator('.lwh-k-sync')).toHaveCount(0);

  // One Ctrl+Z undoes the whole tap-to-sync take.
  await page.keyboard.press('Control+z');
  await expect(page.locator('.cm-lwh-bar.is-override')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('stage window stays dark and syncs with main window (S08)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?demo=1&platform=windows');
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: /Stage Window|Bühnenfenster/ }).click();
  const stage = await popupPromise;
  const stageErrors = trackErrors(stage);

  const stageRoot = stage.locator('.lwh-stage');
  await expect(stageRoot).toBeVisible();
  await expect(
    stage.locator('.lwh-k-base').getByText('Neonlicht im Regen, die Stadt atmet leise'),
  ).toBeVisible();
  // Always dark even in light OS projects (#0e0d10 = rgb(14, 13, 16)).
  await expect(stageRoot).toHaveCSS('background-color', 'rgb(14, 13, 16)');

  // Jump to first sung line and scale text up.
  await stage.keyboard.press('ArrowRight');
  await stage.getByRole('button', { name: /Larger Text|Schrift größer/ }).click();
  await expect(stage.getByText(/110\s*%/)).toBeVisible();
  await stage.screenshot(shot('stage'));

  await stage.close();
  expect(errors).toEqual([]);
  expect(stageErrors).toEqual([]);
});

test('per-segment BPM display and editing on timeline (S08c)', async ({ page }) => {
  const errors = trackErrors(page);

  // Constant tempo stays quiet (no tempo-track strip).
  await page.goto('/?demo=1&platform=windows');
  await expect(page.getByRole('heading', { name: 'Nachtlicht', level: 1 })).toBeVisible();
  await expect(page.getByTestId('tempo-track')).toHaveCount(0);

  // Variable tempo shows one BPM chip per segment above the waveform/sections.
  await page.goto('/?demo=1&tempoMap=1&platform=windows');
  await expect(page.getByTestId('tempo-track')).toBeVisible();
  const chip0 = page.getByTestId('tempo-segment-chip-0');
  const chip1 = page.getByTestId('tempo-segment-chip-1');
  await expect(chip0).toBeVisible();
  await expect(chip1).toBeVisible();
  await expect(chip1).toContainText('92 BPM');
  await page.screenshot(shot('tempo-segments'));

  // Edit segment 1 BPM directly on the timeline; segment 0 keeps 104 BPM.
  await chip1.click();
  const bpmField = page.getByRole('spinbutton', { name: 'Tempo' });
  await expect(bpmField).toBeVisible();
  await bpmField.fill('96');
  await bpmField.press('Enter');
  await page.screenshot(shot('tempo-segment-popover'));
  await page.keyboard.press('Escape');

  await expect(chip1).toContainText('96 BPM');
  await expect(page.getByRole('button', { name: /Edit Grid|Raster bearbeiten/ })).toContainText(
    /96–104 BPM/,
  );

  // Undo restores 92 BPM; Redo reapplies 96 BPM.
  await page.keyboard.press('Control+z');
  await expect(chip1).toContainText('92 BPM');
  await page.keyboard.press('Control+Shift+z');
  await expect(chip1).toContainText('96 BPM');
  expect(errors).toEqual([]);
});

test('rhyme highlighting, flow gutter and rhymes tab (S11)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?demo=1&platform=windows');
  await expect(page.getByRole('heading', { name: 'Nachtlicht', level: 1 })).toBeVisible();

  // End rhymes are marked like highlighter strokes; the gutter shows the
  // schema chip (never colour alone) next to the syllable count.
  const marks = page.locator('.cm-lwh-rhyme.is-end');
  await expect(marks.first()).toBeVisible();
  await expect(page.locator('.cm-lwh-schema').first()).toBeVisible();
  await expect(page.locator('.cm-lwh-flowbar').first()).toBeVisible();
  await page.screenshot(shot('rhymes-highlight'));

  // The rhymes tab follows typed words and lists demo candidates.
  await page.getByRole('tab', { name: /Reime|Rhymes/ }).click();
  await page.getByLabel(/Wort für Reime|Word for rhymes/).fill('Regen');
  // Anchored: the row's copy sibling also carries the candidate word.
  await expect(page.getByRole('button', { name: /^Segen\s*(Perfect|Perfekt)$/ })).toBeVisible();
  await page.screenshot(shot('rhymes-tab'));

  // Mode switch in the editor bar turns highlighting off and back on.
  const modeGroup = page.getByRole('radiogroup', { name: /^(Reime|Rhymes)$/ });
  await modeGroup.getByRole('radio', { name: /^(Aus|Off)$/ }).click();
  await expect(marks.first()).toBeHidden();
  await modeGroup.getByRole('radio', { name: /^(Endreime|End Rhymes)$/ }).click();
  await expect(marks.first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('export preview, dirty state, unsaved prompt and welcome recovery (S09)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?demo=1&platform=windows');
  await expect(page.getByRole('heading', { name: 'Nachtlicht', level: 1 })).toBeVisible();

  // Open Export dialog from the primary toolbar button and inspect formats.
  await page.getByRole('button', { name: /^(Export|Exportieren)$/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByLabel(/Export Preview|Export-Vorschau/)).toContainText('[Strophe 1]');
  await page.getByRole('radio', { name: 'LRC' }).click();
  await expect(page.getByLabel(/Export Preview|Export-Vorschau/)).toContainText('[ti:Nachtlicht]');
  await page.screenshot(shot('export-dialog'));
  await page.keyboard.press('Escape');

  // Typing marks the project dirty in the window title and triggers unsaved prompt on Ctrl+N.
  const intro = page.locator('[data-section-editor] .cm-content').first();
  await intro.click();
  await page.keyboard.type('Entwurf');
  await page.keyboard.press('Escape');
  await expect(page).toHaveTitle(/Nachtlicht\* – LWH/);

  await page.keyboard.press('Control+n');
  const alert = page.getByRole('alertdialog');
  await expect(alert).toBeVisible();
  await page.screenshot(shot('unsaved-dialog'));
  await alert.getByRole('button', { name: /^(Don’t Save|Nicht speichern)$/ }).click();
  await expect(
    page.getByRole('heading', { name: /Start with a Beat|Starte mit einem Beat/ }),
  ).toBeVisible();

  // Non-modal recovery banner on welcome screen restores an autosaved snapshot.
  await page.evaluate(() => {
    const entry = [
      'recovered-1',
      {
        project: {
          schemaVersion: 1,
          id: 'recovered-1',
          meta: {
            title: 'Wiederhergestellt',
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
          grid: {
            bpm: 92,
            beatsPerBar: 4,
            beatUnit: 4,
            firstDownbeatSec: 0.52,
            source: 'analysis',
            locked: false,
            tempoSegments: [],
          },
          sections: [
            {
              id: 'sec-1',
              kind: 'verse',
              name: 'Strophe 1',
              startBar: 0,
              barCount: 8,
              barsPerLine: 1,
              lyrics: 'Gerettete Zeile',
              timing: [],
            },
          ],
          notes: '',
          orphanedLyrics: [],
        },
        filePath: null,
        savedAt: '2026-12-10T08:05:00Z',
      },
    ];
    localStorage.setItem('lwh.demo.recovery', JSON.stringify([entry]));
  });
  await page.goto('/?platform=windows');
  await expect(
    page.getByText(
      /Restore unsaved changes from “Wiederhergestellt”\?|Ungesicherte Änderungen von „Wiederhergestellt“ wiederherstellen\?/,
    ),
  ).toBeVisible();
  await page.screenshot(shot('welcome-recovery'));
  await page
    .getByRole('button', { name: /Restore.*Wiederhergestellt|Wiederhergestellt.*wiederherstellen/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Wiederhergestellt', level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test('AI tab generates and inserts a demo suggestion (S12)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?demo=1&platform=windows');
  await expect(page.getByRole('heading', { name: 'Nachtlicht', level: 1 })).toBeVisible();
  // The browser demo carries a local demo provider, so the AI tab is usable.
  await page.getByRole('tab', { name: /AI|KI/ }).click();
  await page.getByRole('button', { name: /Next Line|Nächste Zeile/ }).click();
  const insertButtons = page.getByRole('button', { name: /Insert:|Einfügen:/ });
  await expect(insertButtons.first()).toBeVisible();
  // Insert needs a registered editor view; under parallel load the lazy
  // editor chunk can lag behind the (mock) suggestions, and a click before
  // registration silently no-ops. Wait for the first editor to mount.
  await expect(page.locator('[data-section-editor] .cm-content').first()).toBeVisible();
  await page.screenshot(shot('ai-tab'));
  await insertButtons.first().click();
  await expect(page.getByText(/Suggestion inserted|Vorschlag eingefügt/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('takes tab records a scratch take over the beat (S13)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?demo=1&platform=windows');
  await expect(page.getByRole('heading', { name: 'Nachtlicht', level: 1 })).toBeVisible();

  // The seeded demo take shows up as a lane under the waveform.
  await expect(page.getByRole('button', { name: /Take 1, Start|Take 1, start/ })).toBeVisible();

  await page.getByRole('tab', { name: /Aufnahmen|Takes/ }).click();
  const panel = page.getByRole('tabpanel', { name: /Aufnahmen|Takes/ });
  await expect(
    panel.getByRole('textbox', { name: /Name of Take 1|Name von Take 1/ }),
  ).toBeVisible();
  await page.screenshot(shot('takes-tab'));

  // Record (mock input), let it run briefly, stop and save.
  await panel.getByRole('button', { name: /^(Aufnehmen|Record)$/ }).click();
  await expect(panel.getByRole('button', { name: /^(Stopp|Stop)$/ })).toBeVisible();
  await page.waitForTimeout(500);
  await panel.getByRole('button', { name: /^(Stopp|Stop)$/ }).click();
  await expect(
    panel.getByRole('textbox', { name: /Name of Take 2|Name von Take 2/ }),
  ).toBeVisible();
  await expect(page.getByText(/saved:|gespeichert:/)).toBeVisible();
  await page.screenshot(shot('takes-recorded'));

  expect(errors).toEqual([]);
});

test('word popover is reachable by pointer and keyboard (S13b)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?demo=1&platform=windows');
  await expect(page.getByRole('heading', { name: 'Nachtlicht', level: 1 })).toBeVisible();
  const marks = page.locator('.cm-lwh-rhyme.is-end');
  await expect(marks.nth(1)).toBeVisible();
  const first = await marks.first().boundingBox();
  const second = await marks.nth(1).boundingBox();
  if (!first || !second) throw new Error('rhyme marks without layout');

  // Hover opens the popover; the pointer can travel onto it and use it.
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  const popover = page.getByRole('dialog');
  await expect(popover).toBeVisible();
  const panel = await popover.boundingBox();
  if (!panel) throw new Error('popover without layout');
  await page.mouse.move(panel.x + 24, panel.y + panel.height - 16, { steps: 8 });
  await page.waitForTimeout(400);
  await expect(popover).toBeVisible();
  await page.screenshot(shot('word-popover'));
  await popover.getByRole('button', { name: /Reime finden|Find Rhymes/ }).click();
  await expect(popover).toBeHidden();
  await expect(page.getByLabel(/Wort für Reime|Word for rhymes/)).not.toHaveValue('');

  // Moving to another line closes a stale popover without leaving the editor.
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await expect(popover).toBeVisible();
  await page.mouse.move(second.x + 2, second.y + second.height / 2, { steps: 4 });
  await page.waitForTimeout(320);
  await expect(popover).toBeHidden();

  // F2 opens it at the caret with focus inside; Esc returns to the text.
  await page.mouse.move(4, 4);
  await marks.first().click();
  await page.keyboard.press('F2');
  await expect(popover).toBeVisible();
  await expect(popover.getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(popover).toBeHidden();
  await expect(page.locator('.cm-content:focus')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('update banner, changelog, install progress and about (S15)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?demo=1&update=available&platform=windows');
  const banner = page.getByTestId('update-banner');
  await expect(banner).toBeVisible({ timeout: 15_000 });
  await expect(banner).toHaveAttribute('role', 'status');
  await page.screenshot(shot('update-banner'));
  await banner.getByRole('button', { name: /Änderungen ansehen|View Changes/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: /^Version / })).toHaveCount(2);
  await page.screenshot(shot('update-changelog'));
  await page.keyboard.press('Escape');
  await banner.getByRole('button', { name: /Jetzt aktualisieren|Update Now/ }).click();
  await expect(banner.getByRole('progressbar')).toBeVisible();
  await expect(banner).toContainText(/installiert|Installing/, { timeout: 5000 });
  // „Über LWH“ is a menu command (Help menu / app menu).
  await page.evaluate(() => {
    (globalThis as unknown as { __lwhMenu: (id: string) => void }).__lwhMenu('app.about');
  });
  await expect(page.getByRole('dialog')).toContainText(/MIT/);
  await page.screenshot(shot('about'));
  expect(errors).toEqual([]);
});

test('no update and a failing check stay silent at start-up (S15)', async ({ page }) => {
  const errors = trackErrors(page);
  for (const mode of ['none', 'error']) {
    await page.goto(`/?demo=1&update=${mode}&platform=windows`);
    await page.getByRole('heading', { level: 1 }).waitFor();
    await page.waitForTimeout(5000);
    await expect(page.getByTestId('update-banner')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('section types from the settings rename and recolour the structure (S15)', async ({
  page,
  context,
}) => {
  await page.goto('/?demo=1&platform=windows');
  await page.getByRole('heading', { level: 1 }).waitFor();
  const settings = await context.newPage();
  await settings.goto('/?platform=windows#/settings');
  await settings.getByRole('tab').nth(1).click();
  const name = settings.getByRole('textbox', { name: /Name für Hook|Name for Hook/ });
  await name.fill('Refrain');
  await name.press('Enter');
  await settings.screenshot(shot('settings-sections'));
  // The main tab follows the settings (BroadcastChannel in the demo).
  await expect(page.getByRole('navigation').getByText('Refrain').first()).toBeVisible();
  await settings.getByRole('button', { name: /Hook zurücksetzen|Reset Hook/ }).click();
  await settings.close();
});
