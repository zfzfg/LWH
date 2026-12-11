import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDemoProject } from '@/lib/demo/demo-project';
import { useHistoryStore } from '@/store/historyStore';
import { useProjectStore } from '@/store/projectStore';
import { SongInfoPopover } from './SongInfoPopover';

function Harness(): ReactNode {
  const project = useProjectStore((s) => s.project);
  return project ? <SongInfoPopover project={project} /> : null;
}

function renderPopover(): void {
  render(<Harness />);
}

async function openPopover(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await user.click(screen.getByRole('button', { name: /Edit Song Info/ }));
  return screen.findByLabelText('Title');
}

function metaTitle(): string | undefined {
  return useProjectStore.getState().project?.meta.title;
}

beforeEach(() => {
  useProjectStore.getState().close();
  useProjectStore.getState().open(createDemoProject());
});

afterEach(() => {
  useProjectStore.getState().close();
});

describe('SongInfoPopover InfoField commit behavior', () => {
  it('reverts on Escape and does not commit on blur afterwards', async () => {
    const user = userEvent.setup();
    renderPopover();
    const title = await openPopover(user);

    await user.clear(title);
    await user.type(title, 'Wrong Title');
    await user.keyboard('{Escape}');

    expect(title).toHaveValue('Nachtlicht');
    fireEvent.blur(title);
    expect(metaTitle()).toBe('Nachtlicht');
    expect(useHistoryStore.getState().undoStack).toHaveLength(0);
  });

  it('commits once on Enter', async () => {
    const user = userEvent.setup();
    renderPopover();
    const title = await openPopover(user);

    await user.clear(title);
    await user.type(title, 'New Title');
    await user.keyboard('{Enter}');

    expect(metaTitle()).toBe('New Title');
    expect(useHistoryStore.getState().undoStack).toHaveLength(1);

    // A blur after Enter must not commit the same value a second time.
    fireEvent.blur(title);
    expect(useHistoryStore.getState().undoStack).toHaveLength(1);
  });

  it('commits on blur', async () => {
    const user = userEvent.setup();
    renderPopover();
    const title = await openPopover(user);

    await user.clear(title);
    await user.type(title, 'Blurred Title');
    fireEvent.blur(title);

    expect(metaTitle()).toBe('Blurred Title');
    expect(useHistoryStore.getState().undoStack).toHaveLength(1);
  });

  it('does not commit an unchanged value on blur', async () => {
    const user = userEvent.setup();
    renderPopover();
    const title = await openPopover(user);

    fireEvent.blur(title);

    expect(metaTitle()).toBe('Nachtlicht');
    expect(useHistoryStore.getState().undoStack).toHaveLength(0);
  });

  it('keeps the popover open after Escape reverts a dirty field', async () => {
    const user = userEvent.setup();
    renderPopover();
    const title = await openPopover(user);

    await user.clear(title);
    await user.type(title, 'Wrong Title');
    await user.keyboard('{Escape}');

    expect(screen.getByRole('heading', { name: 'Song Info' })).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toBeInTheDocument();

    // A second Escape with no dirty draft closes the popover as usual.
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Song Info' })).not.toBeInTheDocument();
    });
  });

  it('commits the song language on segmented selection', async () => {
    const user = userEvent.setup();
    renderPopover();
    await openPopover(user);

    await user.click(screen.getByText('English'));

    expect(useProjectStore.getState().project?.meta.songLanguage).toBe('en');
    expect(useHistoryStore.getState().undoStack).toHaveLength(1);
  });

  it('follows an external value change in an untouched field', async () => {
    const user = userEvent.setup();
    renderPopover();
    await openPopover(user);
    const artist = screen.getByLabelText('Artist');
    expect(artist).toHaveValue('LWH Demo');

    const project = useProjectStore.getState().project;
    if (!project) throw new Error('expected an open project');
    act(() => {
      useProjectStore.getState().setMeta({ ...project.meta, artist: 'Someone Else' });
    });

    await waitFor(() => {
      expect(artist).toHaveValue('Someone Else');
    });
  });
});
