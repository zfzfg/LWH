import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ImportErrorView, ImportProgressView } from './ImportProgressView';

const ERROR = {
  code: 'corrupt',
  message: 'The beat file is damaged and could not be read.',
  fileName: 'corrupt_beat.mp3',
};

describe('ImportErrorView focus management', () => {
  it('moves focus into the error card on mount so keyboard users land on the recovery actions', () => {
    render(<ImportErrorView error={ERROR} onRetry={vi.fn()} onDismiss={vi.fn()} />);

    const card = screen.getByRole('alert');
    expect(card).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement).toBe(card);
  });

  it('activates Retry and Dismiss via real clicks', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const onDismiss = vi.fn();
    render(<ImportErrorView error={ERROR} onRetry={onRetry} onDismiss={onDismiss} />);

    await user.click(screen.getByRole('button', { name: 'Choose Another File…' }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('focuses only once: a re-render with a new error object does not steal focus back', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ImportErrorView error={ERROR} onRetry={vi.fn()} onDismiss={vi.fn()} />,
    );
    const card = screen.getByRole('alert');
    expect(document.activeElement).toBe(card);

    // The user tabs on to a recovery action …
    const retry = screen.getByRole('button', { name: 'Choose Another File…' });
    await user.click(retry);
    expect(document.activeElement).toBe(retry);

    // … and a re-render (new error object identity) must not re-steal focus.
    rerender(
      <ImportErrorView
        error={{ ...ERROR, message: 'Still damaged.' }}
        onRetry={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Still damaged.');
    expect(document.activeElement).toBe(retry);
  });
});

describe('ImportProgressView announcements', () => {
  it('announces stage changes via role="status" but keeps percent and progressbar non-live', () => {
    render(
      <ImportProgressView
        fileName="Slow_Track.wav"
        progress={{ stage: 'decoding', percent: 42 }}
        onCancel={vi.fn()}
      />,
    );

    // Stage text is the single polite live region …
    const stage = screen.getByRole('status');
    expect(stage).toHaveTextContent('Decoding audio…');

    // … the percent readout is not inside any live region …
    const percent = screen.getByText('42 %');
    expect(percent.closest('[aria-live], [role="status"], [role="alert"]')).toBeNull();

    // … and the progressbar itself is not live, so value churn stays silent.
    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '42');
    expect(bar).not.toHaveAttribute('aria-live');
  });
});
