import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { createDemoProject } from '@/lib/demo/demo-project';
import type { OrphanedLyric, Project } from '@/lib/project/types';
import { resetAudioState } from '@/store/audioStore';
import { useProjectStore } from '@/store/projectStore';
import { OrphanedLyrics } from './OrphanedLyrics';

function orphan(fromSectionName: string, text: string): OrphanedLyric {
  return { fromSectionName, text, removedAt: '2026-12-10T12:00:00Z' };
}

/** Opens the demo project with the given orphaned pieces (demo sections by default). */
function openProject(orphans: OrphanedLyric[], sections?: Project['sections']): Project {
  const project: Project = {
    ...createDemoProject(),
    orphanedLyrics: orphans,
    ...(sections ? { sections } : {}),
  };
  useProjectStore.getState().open(project);
  return project;
}

function orphanTexts(): string[] {
  return (useProjectStore.getState().project?.orphanedLyrics ?? []).map((o) => o.text);
}

function Harness(): ReactNode {
  const project = useProjectStore((s) => s.project);
  return project ? <OrphanedLyrics project={project} /> : null;
}

function renderOrphans() {
  return render(
    <TooltipProvider>
      <Harness />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  resetAudioState();
});

afterEach(() => {
  resetAudioState();
  useProjectStore.getState().close();
});

describe('OrphanedLyrics („Nicht zugeordnet“)', () => {
  it('gives each Discard button a qualified name with its origin section', () => {
    openProject([orphan('Hook', 'Alpha-Text'), orphan('Bridge', 'Beta-Text')]);
    renderOrphans();

    const discards = screen.getAllByRole('button', { name: /Discard/ });
    expect(discards).toHaveLength(2);
    expect(screen.getByRole('button', { name: /Discard.*Hook/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Discard.*Bridge/ })).toBeInTheDocument();
    const names = discards.map((button) => button.getAttribute('aria-label'));
    expect(new Set(names).size).toBe(2);
  });

  it('discards exactly the clicked piece (middle of three)', async () => {
    const user = userEvent.setup();
    openProject([
      orphan('Hook', 'Alpha-Text'),
      orphan('Bridge', 'Beta-Text'),
      orphan('Outro', 'Gamma-Text'),
    ]);
    renderOrphans();

    await user.click(screen.getByRole('button', { name: /Discard.*Bridge/ }));

    await waitFor(() => {
      expect(orphanTexts()).toEqual(['Alpha-Text', 'Gamma-Text']);
    });
    expect(screen.queryByText('Beta-Text')).not.toBeInTheDocument();
    expect(screen.getByText('Alpha-Text')).toBeInTheDocument();
    expect(screen.getByText('Gamma-Text')).toBeInTheDocument();
  });

  it('moves focus to the next surviving Discard button after discarding', async () => {
    const user = userEvent.setup();
    openProject([
      orphan('Hook', 'Alpha-Text'),
      orphan('Bridge', 'Beta-Text'),
      orphan('Outro', 'Gamma-Text'),
    ]);
    renderOrphans();

    await user.click(screen.getByRole('button', { name: /Discard.*Hook/ }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Discard.*Bridge/ })).toHaveFocus();
    });
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Discard.*Bridge/ }));
  });

  it('moves focus to the previous Discard button when the last piece is discarded', async () => {
    const user = userEvent.setup();
    openProject([orphan('Hook', 'Alpha-Text'), orphan('Bridge', 'Beta-Text')]);
    renderOrphans();

    await user.click(screen.getByRole('button', { name: /Discard.*Bridge/ }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Discard.*Hook/ })).toHaveFocus();
    });
    expect(document.activeElement).not.toBe(document.body);
  });

  it('focuses the section heading when the last piece is discarded', async () => {
    const user = userEvent.setup();
    openProject([orphan('Hook', 'Alpha-Text')]);
    renderOrphans();

    await user.click(screen.getByRole('button', { name: /Discard.*Hook/ }));

    await waitFor(() => {
      expect(orphanTexts()).toEqual([]);
    });
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Unassigned' })).toHaveFocus();
    });
    expect(document.activeElement).not.toBe(document.body);
  });

  it('moves the text to the chosen section end and selects that section', async () => {
    const user = userEvent.setup();
    const project = openProject([orphan('Hook', 'alter Hook-Text')]);
    const introId = project.sections[0]?.id ?? '';
    renderOrphans();

    await user.click(screen.getByRole('button', { name: 'Move to Section' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Intro' }));

    expect(useProjectStore.getState().project?.sections[0]?.lyrics).toBe('alter Hook-Text');
    expect(orphanTexts()).toEqual([]);
    expect(useProjectStore.getState().selectedSectionId).toBe(introId);
    expect(screen.queryByRole('heading', { name: 'Unassigned' })).not.toBeInTheDocument();
  });

  it('disables Move when the project has no sections', () => {
    openProject([orphan('Hook', 'Alpha-Text')], []);
    renderOrphans();

    expect(screen.getByRole('button', { name: 'Move to Section' })).toBeDisabled();
  });
});
