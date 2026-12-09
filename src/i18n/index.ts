import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import de from './locales/de.json';
import en from './locales/en.json';

export const UI_LANGUAGES = ['de', 'en'] as const;
export type UiLanguage = (typeof UI_LANGUAGES)[number];
export const FALLBACK_LANGUAGE: UiLanguage = 'en';

export const resources = {
  de: { translation: de },
  en: { translation: en },
} as const;

function isUiLanguage(value: string): value is UiLanguage {
  return (UI_LANGUAGES as readonly string[]).includes(value);
}

/**
 * First supported language among the given BCP-47 tags (e.g. `navigator.languages`),
 * falling back to English. S02 puts the user's setting in front of the OS languages.
 */
export function detectUiLanguage(candidates: readonly string[]): UiLanguage {
  for (const tag of candidates) {
    const base = tag.toLowerCase().split('-')[0] ?? '';
    if (isUiLanguage(base)) return base;
  }
  return FALLBACK_LANGUAGE;
}

/** Initializes i18next synchronously (resources are bundled) and syncs `<html lang>`. */
export function initI18n(language: UiLanguage = detectUiLanguage(globalThis.navigator.languages)) {
  i18n.on('languageChanged', (lng) => {
    document.documentElement.lang = lng;
  });
  void i18n.use(initReactI18next).init({
    resources,
    lng: language,
    fallbackLng: FALLBACK_LANGUAGE,
    supportedLngs: UI_LANGUAGES,
    initAsync: false,
    interpolation: { escapeValue: false },
  });
  return i18n;
}

export { i18n };
