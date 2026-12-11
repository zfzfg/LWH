import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '@/i18n';
import { UserGuideDialog } from './UserGuideDialog';

// The bundled guides are lazy ?raw imports that cannot fail on disk in tests,
// so the mocked modules throw on `default` access while `failures` > 0 and
// serve a text carrying the headings the assertions below look for otherwise.
const guideState = vi.hoisted(() => ({ failures: 0, loads: 0 }));

vi.mock('../../../docs/USER_GUIDE.en.md?raw', () => ({
  get default() {
    guideState.loads += 1;
    if (guideState.failures > 0) {
      guideState.failures -= 1;
      throw new Error('guide load failed (test)');
    }
    return '# User Guide\n\nCorrecting Tempo and Bar Grid\n';
  },
}));

vi.mock('../../../docs/USER_GUIDE.de.md?raw', () => ({
  get default() {
    guideState.loads += 1;
    if (guideState.failures > 0) {
      guideState.failures -= 1;
      throw new Error('guide load failed (test)');
    }
    return '# Anleitung\n\nTempo und Takt-Raster korrigieren\n';
  },
}));

beforeEach(() => {
  guideState.failures = 0;
  guideState.loads = 0;
});

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('UserGuideDialog (S16)', () => {
  it('renders the bundled user guide when open', async () => {
    render(<UserGuideDialog open onOpenChange={() => undefined} />);
    // The guide must actually load (lazy ?raw import), not stay on the
    // skeleton or the failure text – in whichever language the test uses.
    expect(
      await screen.findByText(/Tempo und Takt-Raster korrigieren|Correcting Tempo and Bar Grid/),
    ).toBeInTheDocument();
  });

  it('renders nothing visible while closed', () => {
    render(<UserGuideDialog open={false} onOpenChange={() => undefined} />);
    expect(
      screen.queryByText(/Tempo und Takt-Raster korrigieren|Correcting Tempo and Bar Grid/),
    ).not.toBeInTheDocument();
  });

  it('retries loading after a failure without reopening the dialog', async () => {
    guideState.failures = 1;
    render(<UserGuideDialog open onOpenChange={() => undefined} />);

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be loaded/);
    expect(guideState.loads).toBe(1);

    // Synchronous click: the retry clears the failure and shows the loading
    // skeleton before the retried import resolves.
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading guide…' })).toBeInTheDocument();

    expect(await screen.findByText('Correcting Tempo and Bar Grid')).toBeInTheDocument();
    expect(guideState.loads).toBe(2);

    // Switching the UI language loads the other guide exactly once.
    await i18n.changeLanguage('de');
    expect(await screen.findByText('Tempo und Takt-Raster korrigieren')).toBeInTheDocument();
    expect(guideState.loads).toBe(3);
  });
});
