import { describe, expect, it } from 'vitest';
import { MockBackend, platformFromUserAgent } from './mock-backend';
import { createBackend } from './select';
import { TauriBackend } from './tauri-backend';

describe('createBackend', () => {
  it('uses the mock outside Tauri and the IPC backend inside', () => {
    expect(createBackend(false)).toBeInstanceOf(MockBackend);
    expect(createBackend(true)).toBeInstanceOf(TauriBackend);
    expect(createBackend(false).kind).toBe('mock');
  });

  it('picks the mock in jsdom by default', () => {
    expect(createBackend().kind).toBe('mock');
  });
});

describe('MockBackend', () => {
  it('reports the package version and applies overrides', async () => {
    const info = await new MockBackend({ arch: 'aarch64' }).appInfo();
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
});

describe('platformFromUserAgent', () => {
  it.each([
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'macos'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'windows'],
    ['Mozilla/5.0 (X11; Linux x86_64)', 'linux'],
    ['SomethingElse/1.0', 'other'],
  ] as const)('%s → %s', (ua, platform) => {
    expect(platformFromUserAgent(ua)).toBe(platform);
  });
});
