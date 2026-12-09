import { describe, expect, it, vi } from 'vitest';
import { DEDUPE_WINDOW_MS, executeCommand, isCommandAvailable, useCommandBus } from './command-bus';

describe('command bus', () => {
  it('runs registered, enabled commands only', () => {
    const run = vi.fn();
    expect(executeCommand('app.settings', 'ui')).toBe(false);
    const off = useCommandBus.getState().register('app.settings', { run });
    expect(isCommandAvailable('app.settings')).toBe(true);
    expect(executeCommand('app.settings', 'ui', 0)).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    off();
    expect(isCommandAvailable('app.settings')).toBe(false);
  });

  it('keeps disabled commands unavailable', () => {
    const run = vi.fn();
    useCommandBus.getState().register('help.shortcuts', { run, enabled: false });
    expect(executeCommand('help.shortcuts', 'menu')).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('drops the second trigger of one key press (menu accelerator + keydown)', () => {
    const run = vi.fn();
    useCommandBus.getState().register('view.toggleSidebar', { run });
    expect(executeCommand('view.toggleSidebar', 'keyboard', 1000)).toBe(true);
    expect(executeCommand('view.toggleSidebar', 'menu', 1000 + DEDUPE_WINDOW_MS - 1)).toBe(false);
    expect(executeCommand('view.toggleSidebar', 'menu', 1000 + DEDUPE_WINDOW_MS + 1)).toBe(true);
    // Repeated presses from the same source, or UI clicks + keyboard triggers, are not deduplicated.
    expect(executeCommand('view.toggleSidebar', 'menu', 1000 + DEDUPE_WINDOW_MS + 2)).toBe(true);
    expect(executeCommand('view.toggleSidebar', 'ui', 1000 + DEDUPE_WINDOW_MS + 3)).toBe(true);
    expect(executeCommand('view.toggleSidebar', 'keyboard', 1000 + DEDUPE_WINDOW_MS + 4)).toBe(
      true,
    );
    expect(run).toHaveBeenCalledTimes(5);
  });

  it('unregistering an old handler keeps a newer one', () => {
    const first = useCommandBus.getState().register('app.quit', { run: vi.fn() });
    const second = vi.fn();
    useCommandBus.getState().register('app.quit', { run: second });
    first();
    expect(executeCommand('app.quit', 'ui')).toBe(true);
    expect(second).toHaveBeenCalled();
  });
});
