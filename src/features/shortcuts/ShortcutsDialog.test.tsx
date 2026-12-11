import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlatformStore } from '@/lib/platform';
import { useCommandBus } from '@/lib/shortcuts/command-bus';
import { ShortcutsDialog } from './ShortcutsDialog';

function renderDialog(onOpenChange: (open: boolean) => void = () => undefined) {
  render(<ShortcutsDialog open onOpenChange={onOpenChange} />);
}

async function typeFilter(text: string) {
  const user = userEvent.setup();
  const input = screen.getByRole('searchbox', { name: 'Search commands' });
  await user.type(input, text);
  return input;
}

/** Controlled dialog so the close/reopen cycle runs through the real handler. */
function CloseHarness() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <ShortcutsDialog open={open} onOpenChange={setOpen} />
      {!open && (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
          }}
        >
          Reopen shortcuts
        </button>
      )}
    </>
  );
}

beforeEach(() => {
  usePlatformStore.getState().setPlatform('windows');
});

describe('ShortcutsDialog', () => {
  it('renders grouped rows with key chips and marks unavailable commands', () => {
    useCommandBus.getState().register('file.save', { run: vi.fn() });
    useCommandBus.getState().register('view.fullscreen', { run: vi.fn(), enabled: false });
    renderDialog();

    expect(screen.getByRole('heading', { name: 'File', level: 3 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'View', level: 3 })).toBeInTheDocument();
    expect(screen.getByText('Ctrl+S')).toBeInTheDocument();
    expect(screen.getByText('F11')).toBeInTheDocument();

    // Enabled handler: no unavailable mark. Handler-less and disabled: marked.
    expect(screen.getByText('Save')).not.toHaveTextContent('coming later');
    expect(screen.getByText('Open…')).toHaveTextContent('coming later');
    expect(screen.getByText('Full Screen')).toHaveTextContent('coming later');
  });

  it('narrows rows by command label', async () => {
    renderDialog();
    await typeFilter('metronome');

    expect(screen.getByText('Metronome')).toBeInTheDocument();
    expect(screen.queryByText('Save')).not.toBeInTheDocument();
    expect(screen.queryByText('No matching command.')).not.toBeInTheDocument();
  });

  it('finds a row by a key combination that is not in its label', async () => {
    renderDialog();
    // "F11" appears only in the key chip of "Full Screen", never in a label.
    await typeFilter('F11');

    expect(screen.getByText('Full Screen')).toBeInTheDocument();
    expect(screen.queryByText('Metronome')).not.toBeInTheDocument();
    expect(screen.queryByText('No matching command.')).not.toBeInTheDocument();
  });

  it('finds rows by formatted modifier keys', async () => {
    renderDialog();
    await typeFilter('ctrl+alt+i');

    expect(screen.getByText('Toggle Inspector')).toBeInTheDocument();
    expect(screen.queryByText('Full Screen')).not.toBeInTheDocument();
  });

  it('lists the line commands (S18)', async () => {
    renderDialog();
    await typeFilter('Line');

    expect(screen.getByText('Move Line Up')).toBeInTheDocument();
    expect(screen.getByText('Move Line Down')).toBeInTheDocument();
    expect(screen.getByText('Duplicate Line')).toBeInTheDocument();
    expect(screen.getByText('Ctrl+D')).toBeInTheDocument();
  });

  it('shows the no-match text for nonsense input', async () => {
    renderDialog();
    await typeFilter('zzzzqq');

    expect(screen.getByText('No matching command.')).toBeInTheDocument();
  });

  it('clears the filter when the dialog closes', async () => {
    const user = userEvent.setup();
    render(<CloseHarness />);
    await typeFilter('metronome');
    expect(screen.getByText('Metronome')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(await screen.findByRole('button', { name: 'Reopen shortcuts' }));

    await waitFor(() => {
      expect(screen.getByRole('searchbox', { name: 'Search commands' })).toHaveValue('');
    });
    expect(screen.getByText('Save')).toBeInTheDocument();
  });
});
