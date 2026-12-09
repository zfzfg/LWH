import { i18n, resolveUiLanguage } from '@/i18n';
import { useSettingsStore } from '@/store/settingsStore';

/**
 * Switches the UI language whenever the setting changes – in every window, at
 * runtime, without restart (concept 2.5, plan §4.3). Returns the unsubscribe function.
 */
export function followUiLanguageSetting(): () => void {
  return useSettingsStore.subscribe((state, previous) => {
    if (state.settings.uiLanguage !== previous.settings.uiLanguage) {
      void i18n.changeLanguage(resolveUiLanguage(state.settings.uiLanguage));
    }
  });
}
