import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { useProjectStore } from '@/store/projectStore';
import { ExportDialog } from './ExportDialog';

describe('ExportDialog', () => {
  beforeEach(() => {
    useProjectStore.getState().close();
  });

  it('previews TXT, Markdown and LRC, copies to clipboard and exports to file', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend();
    const project = createDemoProject();
    useProjectStore.getState().open(project, { filePath: '/songs/Nachtlicht.lwh' });

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const onOpenChange = vi.fn();
    render(
      <BackendContext value={backend}>
        <ExportDialog open onOpenChange={onOpenChange} project={project} />
      </BackendContext>,
    );

    const preview = await screen.findByLabelText('Export Preview');
    await waitFor(() => {
      expect(preview.textContent).toContain('[Strophe 1]');
    });

    await user.click(screen.getByRole('button', { name: 'Copy to Clipboard' }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Nachtlicht'));

    await user.click(screen.getByRole('radio', { name: 'Markdown' }));
    await waitFor(() => {
      expect(preview.textContent).toContain('# Nachtlicht');
    });

    await user.click(screen.getByRole('radio', { name: 'LRC' }));
    await waitFor(() => {
      expect(preview.textContent).toContain('[ti:Nachtlicht]');
    });

    backend.setMockProjectDialogs({ exportFile: '/songs/Nachtlicht.lrc' });
    await user.click(screen.getByRole('button', { name: 'Export…' }));
    await waitFor(() => {
      expect(backend.getMockExportedFile('/songs/Nachtlicht.lrc')).toContain('[ti:Nachtlicht]');
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('disables LRC export when no beat grid exists', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend();
    const project = { ...createDemoProject(), grid: null };
    useProjectStore.getState().open(project);

    render(
      <BackendContext value={backend}>
        <ExportDialog open onOpenChange={vi.fn()} project={project} />
      </BackendContext>,
    );

    await user.click(screen.getByRole('radio', { name: 'LRC' }));
    expect(screen.getByText(/LRC export requires a beat grid/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export…' })).toBeDisabled();
  });
});
