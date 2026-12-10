import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { BackendContext } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { useProjectStore } from '@/store/projectStore';
import {
  checkForUpdates,
  dismissUpdateBanner,
  installUpdate,
  isBannerVisible,
  resetUpdateState,
  useUpdateStore,
} from '@/store/updateStore';
import { AboutDialog } from './AboutDialog';
import { ChangelogDialog } from './ChangelogDialog';
import { UpdateBanner } from './UpdateBanner';

function renderBanner(backend: MockBackend) {
  return render(
    <BackendContext value={backend}>
      <TooltipProvider>
        <UpdateBanner />
        <ChangelogDialog />
      </TooltipProvider>
    </BackendContext>,
  );
}

afterEach(() => {
  resetUpdateState();
  useProjectStore.getState().close();
});

describe('update store (S15)', () => {
  it('silent start-up check shows nothing when up to date or failing', async () => {
    await checkForUpdates(new MockBackend({ update: 'none' }), true);
    expect(useUpdateStore.getState().phase).toBe('idle');
    await checkForUpdates(new MockBackend({ update: 'error' }), true);
    expect(useUpdateStore.getState().phase).toBe('idle');
    expect(isBannerVisible(useUpdateStore.getState())).toBe(false);
  });

  it('„Später“ hides the banner until a manual check', async () => {
    const backend = new MockBackend({ update: 'available' });
    await checkForUpdates(backend, true);
    expect(isBannerVisible(useUpdateStore.getState())).toBe(true);
    dismissUpdateBanner();
    expect(isBannerVisible(useUpdateStore.getState())).toBe(false);
    await checkForUpdates(backend, true);
    expect(isBannerVisible(useUpdateStore.getState())).toBe(false);
    await checkForUpdates(backend, false);
    expect(isBannerVisible(useUpdateStore.getState())).toBe(true);
  });

  it('saves unsaved work before installing', async () => {
    const backend = new MockBackend({ update: 'available', updateStepMs: 1 });
    useProjectStore.getState().open(createDemoProject());
    useProjectStore.setState({ dirty: true, filePath: '/demo/Nachtlicht.lwh' });
    await checkForUpdates(backend, false);
    await installUpdate(backend);
    const saveIndex = backend.calls.findIndex((call) => call.startsWith('saveProject'));
    expect(saveIndex).toBeGreaterThanOrEqual(0);
    expect(saveIndex).toBeLessThan(backend.calls.indexOf('updateInstall'));
    expect(useUpdateStore.getState().phase).toBe('installing');
  });

  it('portable builds open the new ZIP instead of installing', async () => {
    const backend = new MockBackend({ update: 'available', info: { portable: true } });
    await checkForUpdates(backend, false);
    await installUpdate(backend);
    expect(backend.calls).toContain('updateOpenDownload');
    expect(backend.calls).not.toContain('updateInstall');
  });
});

describe('update banner (S15)', () => {
  it('is non-modal, shows the version and closes with „Later“ without moving focus', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend({ update: 'available' });
    renderBanner(backend);
    const before = document.activeElement;
    await act(async () => {
      await checkForUpdates(backend, true);
    });
    const banner = screen.getByTestId('update-banner');
    expect(banner).toHaveAttribute('role', 'status');
    expect(banner).toHaveTextContent(/LWH \d+\.\d+\.\d+ is available/);
    expect(document.activeElement).toBe(before);
    await user.click(within(banner).getByRole('button', { name: 'Later' }));
    expect(screen.queryByTestId('update-banner')).not.toBeInTheDocument();
  });

  it('opens the changelog with all versions since the installed one', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend({ update: 'available' });
    renderBanner(backend);
    await act(async () => {
      await checkForUpdates(backend, true);
    });
    await user.click(screen.getByRole('button', { name: 'View Changes' }));
    const dialog = await screen.findByRole('dialog', { name: 'Changes' });
    expect(await within(dialog).findAllByRole('heading', { name: /^Version / })).toHaveLength(2);
    expect(within(dialog).getByText('Sektionstypen').tagName).toBe('STRONG');
  });

  it('shows download progress and errors with a retry', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend({ update: 'available', updateStepMs: 1 });
    renderBanner(backend);
    await act(async () => {
      await checkForUpdates(backend, true);
    });
    await user.click(screen.getByRole('button', { name: 'Update Now' }));
    await waitFor(() => {
      expect(screen.getByTestId('update-banner')).toHaveTextContent(/Installing LWH/);
    });
    act(() => {
      useUpdateStore.setState({ phase: 'error', error: 'offline' });
    });
    expect(screen.getByRole('button', { name: 'Try Again' })).toBeInTheDocument();
  });
});

describe('about dialog (S15)', () => {
  it('shows version, mode, licence and the notices on request', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend({ info: { portable: true } });
    render(
      <BackendContext value={backend}>
        <TooltipProvider>
          <AboutDialog open onOpenChange={() => undefined} />
        </TooltipProvider>
      </BackendContext>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'About LWH' });
    expect(await within(dialog).findByText('Portable')).toBeInTheDocument();
    expect(within(dialog).getByText(/MIT/)).toBeInTheDocument();
    expect(within(dialog).getByText(/“data” folder next to LWH/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Third-Party Licenses' }));
    const notices = await within(dialog).findByTestId('about-notices');
    expect(
      (await within(notices).findAllByText(/Atkinson Hyperlegible/, {}, { timeout: 3000 })).length,
    ).toBeGreaterThan(0);
  });
});
