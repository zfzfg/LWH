import { create } from 'zustand';
import type { Platform } from '@/lib/backend';

/** Platforms the UI distinguishes (type scale, shortcut display, title bar). */
export type UiPlatform = 'macos' | 'windows' | 'linux';

const UI_PLATFORMS: readonly UiPlatform[] = ['macos', 'windows', 'linux'];

/** Maps the backend platform; unknown Unix-likes behave like Linux. */
export function toUiPlatform(platform: Platform): UiPlatform {
  return platform === 'other' ? 'linux' : platform;
}

/** Guesses the platform from a user-agent string (all three webviews identify their OS). */
export function platformFromUserAgent(userAgent: string): UiPlatform {
  if (/Mac OS X|Macintosh/i.test(userAgent)) return 'macos';
  if (/Windows/i.test(userAgent)) return 'windows';
  return 'linux';
}

/**
 * Initial platform guess, available synchronously before the first paint. In the
 * browser demo `?platform=macos|windows|linux` overrides it (screenshots, tests).
 */
export function detectPlatform(search: string, userAgent: string): UiPlatform {
  const forced = new URLSearchParams(search).get('platform');
  if (forced && (UI_PLATFORMS as readonly string[]).includes(forced)) return forced as UiPlatform;
  return platformFromUserAgent(userAgent);
}

interface PlatformState {
  platform: UiPlatform;
  setPlatform: (platform: UiPlatform) => void;
}

/** Current UI platform; also mirrored to `<html data-platform>` for CSS. */
export const usePlatformStore = create<PlatformState>((set) => ({
  platform: detectPlatform(globalThis.location.search, globalThis.navigator.userAgent),
  setPlatform: (platform) => {
    document.documentElement.dataset.platform = platform;
    set({ platform });
  },
}));

/** The current UI platform (React hook). */
export function usePlatform(): UiPlatform {
  return usePlatformStore((s) => s.platform);
}

/** The current UI platform outside React. */
export function currentPlatform(): UiPlatform {
  return usePlatformStore.getState().platform;
}
