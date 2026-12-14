import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';

import en from './locales/en.json';
import es from './locales/es.json';
import fr from './locales/fr.json';
import pt from './locales/pt.json';
import de from './locales/de.json';
import nativeAdminEn from './locales/native-admin.en.json';
import nativeAdminFr from './locales/native-admin.fr.json';
import toolIndexEn from './locales/tool-index.en.json';
import toolIndexFr from './locales/tool-index.fr.json';
import { householdCopy } from '../lib/settings/householdCopy';

const LANGUAGE_KEY = 'mealie_go.language';

export const SUPPORTED_LANGUAGES = [
  { code: 'fr', label: 'Français', flag: '🇫🇷' },
  { code: 'en', label: 'English', flag: '🇬🇧' },
  { code: 'de', label: 'Deutsch', flag: '🇩🇪' },
  { code: 'es', label: 'Español', flag: '🇪🇸' },
  { code: 'pt', label: 'Português', flag: '🇵🇹' },
] as const;

export type LanguageCode = typeof SUPPORTED_LANGUAGES[number]['code'];

export type LanguagePreference = 'system' | LanguageCode;
let languagePreference: LanguagePreference = 'system';

const resources = {
  en: { translation: { ...en, nativeAdmin: nativeAdminEn, householdAdmin: householdCopy.en, toolIndex: toolIndexEn } },
  es: { translation: es },
  fr: { translation: { ...fr, nativeAdmin: nativeAdminFr, householdAdmin: householdCopy.fr, toolIndex: toolIndexFr } },
  pt: { translation: pt },
  de: { translation: de },
};

function isSupported(code: string): code is LanguageCode {
  return SUPPORTED_LANGUAGES.some(l => l.code === code);
}

export function getLanguagePreference(): LanguagePreference {
  return languagePreference;
}

function getDeviceLanguage(): LanguageCode {
  try {
    for (const { languageCode } of getLocales()) {
      if (languageCode && isSupported(languageCode)) return languageCode;
    }
  } catch {
    // The app can start even if the device locale is unavailable.
  }
  return 'en';
}

// Call once at app startup, before rendering anything that uses useTranslation.
// Must never reject -- App.tsx gates the entire app's first render on this
// resolving, so a rejection here would mean a permanent blank screen for
// every user, not just a missing translation.
export async function initI18n(): Promise<LanguageCode> {
  try {
    const saved = await AsyncStorage.getItem(LANGUAGE_KEY);
    languagePreference = saved && isSupported(saved) ? saved : 'system';
  } catch {
    languagePreference = 'system';
  }
  const initial = languagePreference === 'system' ? getDeviceLanguage() : languagePreference;
  try {
    await i18n.use(initReactI18next).init({
      resources,
      lng: initial,
      fallbackLng: 'en',
      interpolation: { escapeValue: false }, // React already escapes
    });
  } catch {
    // Even if i18next itself fails to initialize, let the app proceed --
    // useTranslation() falls back to returning raw keys rather than crashing.
  }
  return initial;
}

export async function setLanguage(preference: LanguagePreference): Promise<void> {
  if (preference !== 'system' && !isSupported(preference)) throw new Error('Unsupported language preference');
  // Persist first: a failed storage write must not pretend the choice was saved.
  // Callers show a translated error and keep the current language on failure.
  await AsyncStorage.setItem(LANGUAGE_KEY, preference);
  languagePreference = preference;
  await i18n.changeLanguage(preference === 'system' ? getDeviceLanguage() : preference);
}

export async function syncDeviceLanguage() {
  if (languagePreference !== 'system') return;
  const language = getDeviceLanguage();
  if (language !== i18n.language) await i18n.changeLanguage(language);
}

export default i18n;
