import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { forwardConsoleToLog, installGlobalErrorHandlers } from '@/app/global-errors';
import { followUiLanguageSetting } from '@/app/language';
import { initI18n, resolveUiLanguage } from '@/i18n';
import { applyReduceTransparency, trackInputModality } from '@/lib/appearance';
import { BackendContext, DEFAULT_SETTINGS, createBackend } from '@/lib/backend';
import { errorForLog } from '@/lib/errors';
import { toUiPlatform, usePlatformStore } from '@/lib/platform';
import { openDemoProject } from '@/store/audioStore';
import { bindSettings } from '@/store/settingsStore';
import '@/styles/index.css';

async function boot() {
  const backend = await createBackend();
  if (backend.window === 'stage') document.documentElement.dataset.stage = '';
  installGlobalErrorHandlers(backend);
  forwardConsoleToLog(backend);
  trackInputModality();

  // Platform: synchronous guess first (no flash of the wrong type scale), then
  // the authoritative value from Rust.
  const platformStore = usePlatformStore.getState();
  platformStore.setPlatform(platformStore.platform);
  if (backend.kind === 'tauri') {
    void backend.appInfo().then((info) => {
      usePlatformStore.getState().setPlatform(toUiPlatform(info.platform));
    });
  }
  void backend.systemAppearance().then((appearance) => {
    applyReduceTransparency(appearance.reduceTransparency);
  });

  const settings = await backend.getSettings().catch((error: unknown) => {
    backend.log('error', `could not load settings: ${errorForLog(error)}`);
    return DEFAULT_SETTINGS;
  });
  initI18n(resolveUiLanguage(settings.uiLanguage));
  await bindSettings(backend, settings);
  followUiLanguageSetting();

  // Browser demo: `?demo=1` opens the demo project directly (screenshots, tests).
  // `?tempoMap=1` loads the multi-segment tempo-map variant for timeline editing,
  // `?demo=worst` the worst-case project for text-fit checks (S14e).
  const searchParams = new URLSearchParams(globalThis.location.search);
  if (backend.kind === 'mock' && backend.window === 'main' && searchParams.has('demo')) {
    await openDemoProject(backend, {
      tempoMap: searchParams.has('tempoMap'),
      worstCase: searchParams.get('demo') === 'worst',
    });
  }

  const root = document.getElementById('root');
  if (!root) throw new Error('#root element missing in index.html');
  createRoot(root).render(
    <StrictMode>
      <BackendContext value={backend}>
        <App />
      </BackendContext>
    </StrictMode>,
  );
}

void boot();
