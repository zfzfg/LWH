import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { UserGuideDialog } from './UserGuideDialog';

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
});
