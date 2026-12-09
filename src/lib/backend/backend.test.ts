import { describe, expect, it, vi } from 'vitest';
import { platformFromUserAgent } from '@/lib/platform';
import { DEFAULT_SETTINGS } from './defaults';
import { MockBackend, applySettingsPatch } from './mock-backend';
import { createBackend } from './select';
import { TauriBackend } from './tauri-backend';

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ label: 'main' }),
}));

describe('createBackend', () => {
  it('uses the mock outside Tauri and the IPC backend inside', () => {
    expect(createBackend(false)).toBeInstanceOf(MockBackend);
    expect(createBackend(true)).toBeInstanceOf(TauriBackend);
    expect(createBackend(false).kind).toBe('mock');
  });

  it('picks the mock in jsdom by default and the settings window by route', () => {
    expect(createBackend().kind).toBe('mock');
    globalThis.location.hash = '#/settings';
    expect(createBackend(false).window).toBe('settings');
    globalThis.location.hash = '';
  });
});

describe('MockBackend', () => {
  it('reports the package version and applies overrides', async () => {
    const info = await new MockBackend({ info: { arch: 'aarch64' } }).appInfo();
    expect(info.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(info.arch).toBe('aarch64');
    expect(info.portable).toBe(false);
  });

  it('returns copies so callers cannot mutate its state', async () => {
    const backend = new MockBackend();
    const first = await backend.appInfo();
    first.arch = 'changed';
    expect((await backend.appInfo()).arch).toBe('demo');
  });

  it('notifies listeners about settings changes', async () => {
    const backend = new MockBackend();
    const listener = vi.fn();
    const unlisten = await backend.onSettingsChanged(listener);
    await backend.updateSettings({ uiLanguage: 'de' });
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ uiLanguage: 'de' }));
    unlisten();
    await backend.updateSettings({ uiLanguage: 'en' });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('applySettingsPatch', () => {
  it('clamps like Rust and keeps untouched fields', () => {
    const next = applySettingsPatch(DEFAULT_SETTINGS, {
      uiScale: 500,
      editorFontSize: 3,
      panelLayout: { ...DEFAULT_SETTINGS.panelLayout, sidebarWidth: 10 },
    });
    expect(next.uiScale).toBe(200);
    expect(next.editorFontSize).toBe(14);
    expect(next.panelLayout.sidebarWidth).toBe(180);
    expect(next.uiLanguage).toBe('system');
  });
});

describe('platformFromUserAgent', () => {
  it.each([
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'macos'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'windows'],
    ['Mozilla/5.0 (X11; Linux x86_64)', 'linux'],
    ['SomethingElse/1.0', 'linux'],
  ] as const)('%s → %s', (ua, platform) => {
    expect(platformFromUserAgent(ua)).toBe(platform);
  });
});
