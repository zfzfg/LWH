import { useEffect } from 'react';
import type { Backend } from '@/lib/backend';
import { useCommand } from '@/lib/shortcuts/command-bus';
import { useSettingsStore } from '@/store/settingsStore';
import { checkForUpdates, noteUpdateAvailable } from '@/store/updateStore';

/** Delay of the start-up check: never competes with the cold start (§2.5). */
export const STARTUP_CHECK_DELAY_MS = 4000;

/**
 * Main window update wiring (plan S15): „Nach Updates suchen…“ and „Über
 * LWH“ commands, the silent start-up check (setting `checkUpdatesOnStart`)
 * and the `update://available` event (checks from the settings window).
 */
export function useUpdates(backend: Backend, openAbout: () => void): void {
  useCommand('help.checkForUpdates', () => void checkForUpdates(backend, false));
  useCommand('app.about', openAbout);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;
    void backend.onUpdateAvailable(noteUpdateAvailable).then((off) => {
      if (disposed) off();
      else unlisten = off;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [backend]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (useSettingsStore.getState().settings.checkUpdatesOnStart) {
        void checkForUpdates(backend, true);
      }
    }, STARTUP_CHECK_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [backend]);
}
