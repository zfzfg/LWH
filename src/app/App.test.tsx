import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BackendContext, MockBackend, type Backend } from '@/lib/backend';
import { App } from './App';

function renderWith(backend: Backend) {
  return render(
    <BackendContext value={backend}>
      <App />
    </BackendContext>,
  );
}

describe('App placeholder', () => {
  it('shows app info from the backend', async () => {
    renderWith(new MockBackend({ version: '9.8.7', platform: 'linux', portable: true }));

    expect(screen.getByRole('status')).toHaveTextContent('Loading app info…');
    expect(await screen.findByTestId('app-version')).toHaveTextContent('9.8.7');
    expect(screen.getByText('Linux')).toBeInTheDocument();
    expect(screen.getByText('Yes')).toBeInTheDocument();
    expect(screen.getByText('Browser Demo')).toBeInTheDocument();
  });

  it('shows an error with a way forward when the backend fails', async () => {
    const failing: Backend = {
      kind: 'tauri',
      appInfo: () => Promise.reject(new Error('boom')),
    };
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderWith(failing);

    expect(await screen.findByRole('alert')).toHaveTextContent(/Restart the app/);
    expect(consoleError).toHaveBeenCalled();
  });
});
