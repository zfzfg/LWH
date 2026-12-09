import type { AppInfo, Backend, Platform } from './types';

/** Guesses the OS from a user-agent string (demo mode only). */
export function platformFromUserAgent(userAgent: string): Platform {
  if (/Mac OS X|Macintosh/i.test(userAgent)) return 'macos';
  if (/Windows/i.test(userAgent)) return 'windows';
  if (/Linux|X11/i.test(userAgent)) return 'linux';
  return 'other';
}

/**
 * In-browser stand-in for the native side: deterministic demo data, no I/O.
 * Used by `pnpm dev` in a normal browser and by component tests.
 */
export class MockBackend implements Backend {
  readonly kind = 'mock' as const;
  private readonly info: AppInfo;

  constructor(overrides: Partial<AppInfo> = {}) {
    this.info = {
      version: import.meta.env.LWH_VERSION,
      platform: platformFromUserAgent(globalThis.navigator.userAgent),
      arch: 'demo',
      portable: false,
      ...overrides,
    };
  }

  appInfo(): Promise<AppInfo> {
    return Promise.resolve({ ...this.info });
  }
}
