import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { BackendContext } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import type { Project } from '@/lib/project/types';
import { resetAudioState, useAudioStore } from '@/store/audioStore';
import { useProjectStore } from '@/store/projectStore';
import { StructureSidebar } from './StructureSidebar';

const EMPTY_TEXT = 'No sections yet. Analyze the beat or add one from the Structure menu.';
const NEEDS_GRID_TEXT = 'Structure detection needs a beat grid first.';
const REANALYZE_LABEL = 'Detect Structure Again';
const RENAME_INPUT_LABEL = 'Rename Section';

function Harness({ backend }: { backend: MockBackend }): ReactNode {
  const project = useProjectStore((s) => s.project);
  return project ? (
    <BackendContext value={backend}>
      <TooltipProvider>
        <StructureSidebar project={project} />
      </TooltipProvider>
    </BackendContext>
  ) : null;
}

function openAndRender(project: Project, backend: MockBackend): void {
  useProjectStore.getState().open(project);
  backend.seedLoadedAudio(project.audio.durationSec);
  render(<Harness backend={backend} />);
}

/** The visible (labelled) re-analyze button, unlike the header icon button. */
function visibleReanalyzeButton(): HTMLButtonElement | undefined {
  return screen
    .queryAllByRole('button', { name: REANALYZE_LABEL })
    .find((button) => button.textContent.trim() === REANALYZE_LABEL) as HTMLButtonElement;
}

function sectionRows(): HTMLElement[] {
  return screen.getAllByRole('button').filter((button) => button.hasAttribute('data-section-row'));
}

function sectionRowById(sectionId: string): HTMLElement | undefined {
  return sectionRows().find((row) => row.dataset.sectionId === sectionId);
}

function activeSectionRowId(): string | undefined {
  return (document.activeElement as HTMLElement | null)?.dataset.sectionId;
}

/**
 * Puts a row into rename mode via F2; its button is then replaced by the
 * rename input. Moving real focus to another row would blur the input and
 * end the rename, so the navigation tests dispatch keys on the row
 * buttons directly while the rename is still active.
 */
function startRenaming(sectionId: string): void {
  const row = sectionRowById(sectionId);
  if (!row) throw new Error(`section row ${sectionId} missing`);
  row.focus();
  fireEvent.keyDown(row, { key: 'F2' });
  expect(sectionRowById(sectionId)).toBeUndefined();
  expect(screen.getByLabelText(RENAME_INPUT_LABEL)).toBeInTheDocument();
}

beforeEach(() => {
  resetAudioState();
});

afterEach(() => {
  useProjectStore.getState().close();
  resetAudioState();
});

describe('StructureSidebar empty state', () => {
  it('shows a detect button with a grid and runs structure analysis on click', async () => {
    const backend = new MockBackend();
    const project: Project = { ...createDemoProject(), sections: [] };
    openAndRender(project, backend);

    expect(screen.getByText(EMPTY_TEXT)).toBeInTheDocument();
    const button = visibleReanalyzeButton();
    expect(button).toBeDefined();
    expect(button).toBeEnabled();
    expect(button).toBeVisible();

    if (!button) throw new Error('visible re-analyze button missing');
    const user = userEvent.setup();
    await user.click(button);

    await waitFor(() => {
      expect(backend.calls.filter((call) => call === 'analyzeStructure')).toHaveLength(1);
    });
    await waitFor(() => {
      expect(useProjectStore.getState().project?.sections.length).toBeGreaterThan(0);
    });
    expect(useAudioStore.getState().structureStatus).toBe('idle');
    expect(screen.queryByText(EMPTY_TEXT)).not.toBeInTheDocument();
  });

  it('disables the detect button while analysis is running', () => {
    const backend = new MockBackend();
    const project: Project = { ...createDemoProject(), sections: [] };
    useAudioStore.setState({
      structureStatus: 'running',
      structureProgress: { stage: 'detectingSections', percent: 10 },
    });
    openAndRender(project, backend);

    expect(visibleReanalyzeButton()).toBeDisabled();
  });

  it('shows the needs-grid hint instead of a detect button without a grid', () => {
    const backend = new MockBackend();
    const project: Project = { ...createDemoProject(), sections: [], grid: null };
    openAndRender(project, backend);

    expect(screen.getByText(EMPTY_TEXT)).toBeInTheDocument();
    expect(screen.getByText(NEEDS_GRID_TEXT)).toBeInTheDocument();
    expect(visibleReanalyzeButton()).toBeUndefined();
    // The header icon stays, disabled, as the only re-analyze control.
    const headerButton = screen.getByRole('button', { name: REANALYZE_LABEL });
    expect(headerButton).toBeDisabled();
  });
});

describe('StructureSidebar without a grid', () => {
  it('explains the disabled header button when sections exist but the grid is missing', () => {
    const backend = new MockBackend();
    const project: Project = { ...createDemoProject(), grid: null };
    openAndRender(project, backend);

    expect(screen.getByText(NEEDS_GRID_TEXT)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: REANALYZE_LABEL })).toBeDisabled();
    expect(sectionRows().length).toBe(project.sections.length);
  });
});

describe('StructureSidebar keyboard navigation', () => {
  it('jumps to the first and last row with Home and End', async () => {
    const backend = new MockBackend();
    const project = createDemoProject();
    openAndRender(project, backend);

    const rows = sectionRows();
    const firstId = project.sections[0]?.id;
    const lastId = project.sections[project.sections.length - 1]?.id;
    const middleId = project.sections[3]?.id;
    if (!firstId || !lastId || !middleId || rows.length !== project.sections.length) {
      throw new Error('demo sections missing');
    }

    const user = userEvent.setup();
    rows[3]?.focus();
    expect(document.activeElement).toBe(rows[3]);

    // Arrow keys keep their existing behaviour after the refactor.
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(rows[4]);
    expect(useProjectStore.getState().selectedSectionId).toBe(project.sections[4]?.id);

    await user.keyboard('{End}');
    expect(document.activeElement).toBe(rows[rows.length - 1]);
    expect(useProjectStore.getState().selectedSectionId).toBe(lastId);

    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(rows[0]);
    expect(useProjectStore.getState().selectedSectionId).toBe(firstId);
  });

  it('skips the renaming row with ArrowDown from the row above it', () => {
    const backend = new MockBackend();
    const project = createDemoProject();
    openAndRender(project, backend);

    const aboveId = project.sections[1]?.id;
    const renamingId = project.sections[2]?.id;
    const belowId = project.sections[3]?.id;
    if (!aboveId || !renamingId || !belowId) throw new Error('demo sections missing');

    startRenaming(renamingId);

    const aboveRow = sectionRowById(aboveId);
    if (!aboveRow) throw new Error('row above the renaming row missing');
    fireEvent.keyDown(aboveRow, { key: 'ArrowDown' });

    expect(activeSectionRowId()).toBe(belowId);
    expect(useProjectStore.getState().selectedSectionId).toBe(belowId);
  });

  it('moves from below the renaming row to the row above it with ArrowUp', () => {
    const backend = new MockBackend();
    const project = createDemoProject();
    openAndRender(project, backend);

    const aboveId = project.sections[1]?.id;
    const renamingId = project.sections[2]?.id;
    const belowId = project.sections[3]?.id;
    if (!aboveId || !renamingId || !belowId) throw new Error('demo sections missing');

    startRenaming(renamingId);

    const belowRow = sectionRowById(belowId);
    if (!belowRow) throw new Error('row below the renaming row missing');
    fireEvent.keyDown(belowRow, { key: 'ArrowUp' });

    expect(activeSectionRowId()).toBe(aboveId);
    expect(useProjectStore.getState().selectedSectionId).toBe(aboveId);
  });

  it('moves from below the renaming row to the next row with ArrowDown', () => {
    const backend = new MockBackend();
    const project = createDemoProject();
    openAndRender(project, backend);

    const renamingId = project.sections[2]?.id;
    const belowId = project.sections[3]?.id;
    const expectedId = project.sections[4]?.id;
    if (!renamingId || !belowId || !expectedId) throw new Error('demo sections missing');

    startRenaming(renamingId);

    const belowRow = sectionRowById(belowId);
    if (!belowRow) throw new Error('row below the renaming row missing');
    fireEvent.keyDown(belowRow, { key: 'ArrowDown' });

    expect(activeSectionRowId()).toBe(expectedId);
    expect(useProjectStore.getState().selectedSectionId).toBe(expectedId);
  });

  it('focuses the last row button with End while a rename is active', () => {
    const backend = new MockBackend();
    const project = createDemoProject();
    openAndRender(project, backend);

    const aboveId = project.sections[1]?.id;
    const renamingId = project.sections[2]?.id;
    const lastId = project.sections[project.sections.length - 1]?.id;
    if (!aboveId || !renamingId || !lastId) throw new Error('demo sections missing');

    startRenaming(renamingId);

    const aboveRow = sectionRowById(aboveId);
    if (!aboveRow) throw new Error('row above the renaming row missing');
    fireEvent.keyDown(aboveRow, { key: 'End' });

    expect(document.activeElement).toHaveAttribute('data-section-row');
    expect(activeSectionRowId()).toBe(lastId);
    expect(useProjectStore.getState().selectedSectionId).toBe(lastId);
  });
});

describe('StructureSidebar section row layout', () => {
  it('puts the bar count in the meta line so the name line keeps its full width', () => {
    const backend = new MockBackend();
    const base = createDemoProject();
    const target = base.sections[1];
    if (!target) throw new Error('demo verse section missing');
    const longName = 'A very long section name that truncates in the sidebar';
    const project: Project = {
      ...base,
      sections: base.sections.map((section) =>
        section.id === target.id ? { ...section, name: longName } : section,
      ),
    };
    openAndRender(project, backend);

    const row = sectionRowById(target.id);
    if (!row) throw new Error('verse row missing');

    // (a) The name element keeps its title attribute and truncate classes.
    const nameEl = Array.from(row.querySelectorAll('span')).find(
      (el) => el.getAttribute('title') === longName,
    );
    expect(nameEl).toBeDefined();
    expect(nameEl).toHaveAttribute('title', longName);
    expect(nameEl?.className).toContain('min-w-0');
    expect(nameEl?.className).toContain('flex-1');
    expect(nameEl?.className).toContain('truncate');
    expect(nameEl?.textContent).toBe(longName);

    // (b) The bars label appears exactly once, in the meta (second) line.
    const barsEls = within(row).getAllByText('16 bars');
    expect(barsEls).toHaveLength(1);
    const barsEl = barsEls[0];
    expect(barsEl?.parentElement).not.toBe(nameEl?.parentElement);
    expect(barsEl?.className).toContain('tabular');
    expect(barsEl?.className).toContain('shrink-0');
    expect(barsEl?.className).toContain('whitespace-nowrap');
    const metaText = barsEl?.parentElement?.textContent ?? '';
    expect(metaText).toContain('Verse');
    expect(metaText).toContain('16 bars');
    const timeMatch = /\d+:\d{2}–\d+:\d{2}/u.exec(metaText);
    expect(timeMatch).not.toBeNull();
    expect(metaText.indexOf('Verse')).toBeLessThan(metaText.indexOf('16 bars'));
    if (timeMatch) {
      expect(metaText.indexOf('16 bars')).toBeLessThan(metaText.indexOf(timeMatch[0]));
    }

    // (c) The row button aria-label still carries name, kind, bars and time.
    const ariaLabel = row.getAttribute('aria-label') ?? '';
    expect(ariaLabel).toContain(longName);
    expect(ariaLabel).toContain('Verse');
    expect(ariaLabel).toContain('16 bars');
    if (timeMatch) expect(ariaLabel).toContain(timeMatch[0]);

    // Rename mode reuses the same meta element, so it shows the bars there too.
    startRenaming(target.id);
    const renameRow = document.querySelector(`[data-section-id="${target.id}"]`);
    const renameBars = renameRow
      ? Array.from(renameRow.querySelectorAll('span')).filter((el) => el.textContent === '16 bars')
      : [];
    expect(renameBars).toHaveLength(1);
    expect(renameBars[0]?.parentElement?.textContent).toContain('Verse');
    expect(renameBars[0]?.parentElement?.textContent).toContain('16 bars');
  });

  it('wraps the meta segments at narrow widths instead of truncating the kind label', () => {
    const backend = new MockBackend();
    const project = createDemoProject();
    const target = project.sections[1];
    if (!target) throw new Error('demo verse section missing');
    openAndRender(project, backend);

    const row = sectionRowById(target.id);
    if (!row) throw new Error('verse row missing');

    const barsEl = within(row).getByText('16 bars');
    const metaEl = barsEl.parentElement;
    if (!metaEl) throw new Error('meta line missing');

    // The meta line is a container query root and wraps its segments, so at
    // narrow sidebar widths the time range drops to its own line instead of
    // squeezing the kind label into a two-character ellipsis stub.
    expect(metaEl.className).toContain('@container');
    expect(metaEl.className).toContain('flex-wrap');
    expect(metaEl.className).toContain('min-w-0');

    const kindEl = Array.from(metaEl.querySelectorAll('span')).find(
      (el) => el.textContent === 'Verse',
    );
    expect(kindEl).toBeDefined();
    expect(kindEl).toHaveAttribute('title', 'Verse');
    expect(kindEl?.className).toContain('min-w-0');
    expect(kindEl?.className).toContain('truncate');
    // No shrink-0 on the kind: wrapping, not shrinking, makes the room.
    expect(kindEl?.className).not.toContain('shrink-0');

    // Bars and time never break or shrink; they wrap whole.
    expect(barsEl.className).toContain('shrink-0');
    expect(barsEl.className).toContain('whitespace-nowrap');
    const timeEl = Array.from(metaEl.querySelectorAll('span')).find((el) =>
      /^\d+:\d{2}–\d+:\d{2}$/u.test(el.textContent),
    );
    expect(timeEl).toBeDefined();
    expect(timeEl?.className).toContain('shrink-0');
    expect(timeEl?.className).toContain('whitespace-nowrap');

    // The separators hide below the wrap threshold so no stray dot is left
    // behind at a line break; the aria-label still carries the full line.
    const separators = Array.from(metaEl.querySelectorAll('span')).filter(
      (el) => el.textContent === '·' && el.hasAttribute('aria-hidden'),
    );
    expect(separators).toHaveLength(2);
    for (const separator of separators) {
      expect(separator.className).toContain('@max-[220px]:hidden');
    }
    const ariaLabel = row.getAttribute('aria-label') ?? '';
    expect(ariaLabel).toContain('Verse · 16 bars · ');
    if (timeEl) expect(ariaLabel).toContain(timeEl.textContent);
  });
});
