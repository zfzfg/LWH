import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { BackendContext } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import type { Project } from '@/lib/project/types';
import { resetAudioState } from '@/store/audioStore';
import { useEditorUiStore } from '@/store/editorUiStore';
import { useProjectStore } from '@/store/projectStore';
import { editorFor } from './cm/editor-registry';
import { LyricsEditor } from './LyricsEditor';

function Harness(): ReactNode {
  const project = useProjectStore((s) => s.project);
  return project ? <LyricsEditor project={project} /> : null;
}

function openProject(lyrics: string): void {
  const demo = createDemoProject();
  const project: Project = {
    ...demo,
    sections: demo.sections.map((section, index) => ({
      ...section,
      lyrics: index === 0 ? lyrics : '',
    })),
  };
  useProjectStore.getState().open(project);
}

function renderEditor(): void {
  render(
    <BackendContext value={new MockBackend()}>
      <TooltipProvider>
        <Harness />
      </TooltipProvider>
    </BackendContext>,
  );
}

function selection(): [number, number] {
  const sectionId = useProjectStore.getState().project?.sections[0]?.id;
  const view = sectionId ? editorFor(sectionId) : undefined;
  if (!view) throw new Error('no editor for the first section');
  const main = view.state.selection.main;
  return [main.from, main.to];
}

async function openFindBar(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup();
  act(() => {
    useEditorUiStore.getState().openFind('find');
  });
  await user.type(screen.getByRole('textbox', { name: 'Find' }), 'nacht');
  return user;
}

beforeEach(() => {
  resetAudioState();
  useEditorUiStore.setState({
    find: { open: false, mode: 'find', nonce: 0 },
    findOptions: { caseSensitive: false, wholeWord: false },
  });
});

afterEach(() => {
  useProjectStore.getState().close();
  resetAudioState();
});

describe('FindBar option toggles', () => {
  it('keeps the current match when Match Case is toggled off', async () => {
    openProject('NACHT Nacht nacht');
    useEditorUiStore.setState({ findOptions: { caseSensitive: true, wholeWord: false } });
    renderEditor();
    const user = await openFindBar();
    expect(selection()).toEqual([12, 17]);
    expect(screen.getByText('1 of 1')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Match Case' }));

    expect(selection()).toEqual([12, 17]);
    expect(screen.getByText('3 of 3')).toBeInTheDocument();
  });

  it('selects a new match when the current one vanishes on Match Case toggle', async () => {
    openProject('Nacht nacht NACHT');
    renderEditor();
    const user = await openFindBar();
    expect(selection()).toEqual([0, 5]);

    await user.click(screen.getByRole('button', { name: 'Next Match' }));
    await user.click(screen.getByRole('button', { name: 'Next Match' }));
    expect(selection()).toEqual([12, 17]);

    await user.click(screen.getByRole('button', { name: 'Match Case' }));

    expect(selection()).toEqual([6, 11]);
    expect(screen.getByText('1 of 1')).toBeInTheDocument();
  });

  it('re-selects when Whole Words Only drops the current match, then keeps it when toggled off', async () => {
    openProject('xNACHT nacht');
    renderEditor();
    const user = await openFindBar();
    expect(selection()).toEqual([1, 6]);

    await user.click(screen.getByRole('button', { name: 'Whole Words Only' }));
    expect(selection()).toEqual([7, 12]);
    expect(screen.getByText('1 of 1')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Whole Words Only' }));
    expect(selection()).toEqual([7, 12]);
    expect(screen.getByText('2 of 2')).toBeInTheDocument();
  });
});

describe('FindBar stepping', () => {
  it('cycles next and previous through all matches and back', async () => {
    openProject('nacht nacht nacht');
    renderEditor();
    const user = await openFindBar();
    expect(selection()).toEqual([0, 5]);
    expect(screen.getByText('1 of 3')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next Match' }));
    expect(selection()).toEqual([6, 11]);
    await user.click(screen.getByRole('button', { name: 'Next Match' }));
    expect(selection()).toEqual([12, 17]);
    await user.click(screen.getByRole('button', { name: 'Next Match' }));
    expect(selection()).toEqual([0, 5]);
    expect(screen.getByText('1 of 3')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Previous Match' }));
    expect(selection()).toEqual([12, 17]);
    await user.click(screen.getByRole('button', { name: 'Previous Match' }));
    expect(selection()).toEqual([6, 11]);
  });
});
