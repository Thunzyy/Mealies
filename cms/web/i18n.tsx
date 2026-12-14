import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { fr, type MessageKey } from './locales/fr';
import { en } from './locales/en';

export type Lang = 'fr' | 'en';
export const LANGS = ['fr', 'en'] as const satisfies readonly Lang[];
const dictionaries = { fr, en } satisfies Record<Lang, Record<MessageKey, string>>;
/** Endonyms: each language is named in its own language, whatever the interface language. */
const languageNames = { fr: 'Français', en: 'English' } satisfies Record<Lang, string>;
const STORAGE_KEY = 'cms:lang';

/** `catalogue.count` for the pair `catalogue.count_one` / `catalogue.count_other`. */
type PluralBase = MessageKey extends infer Key ? Key extends `${infer Base}_one` ? Base : never : never;
export type TranslationKey = MessageKey | PluralBase;
export type TranslationVars = Readonly<Record<string, string | number>>;
export type Translate = (key: TranslationKey, vars?: TranslationVars) => string;

function isMessageKey(key: TranslationKey): key is MessageKey {
  return Object.hasOwn(fr, key);
}
function isLang(value: string | null | undefined): value is Lang {
  return value === 'fr' || value === 'en';
}

/** A saved choice wins; otherwise French browsers get French and everyone else English. */
export function initialLang(saved: string | null, browser: string | undefined): Lang {
  if (isLang(saved)) return saved;
  return browser?.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

/** `{name}` placeholders are replaced from `vars`; a plural base picks its form from `vars.count`. */
export function createTranslator(lang: Lang): Translate {
  const dictionary = dictionaries[lang];
  const plurals = new Intl.PluralRules(lang);
  return (key, vars) => {
    const message = isMessageKey(key) ? dictionary[key] : dictionary[`${key}_${plurals.select(Number(vars?.count ?? 0)) === 'one' ? 'one' : 'other'}`];
    if (!vars) return message;
    return message.replace(/\{(\w+)\}/g, (placeholder, name: string) => Object.hasOwn(vars, name) ? String(vars[name]) : placeholder);
  };
}

function readSavedLang(): string | null {
  try { return localStorage.getItem(STORAGE_KEY); } catch { return null; }
}

export type LangControl = { lang: Lang; setLang: (lang: Lang) => void };
type I18n = LangControl & { t: Translate };
const I18nContext = createContext<I18n>({ lang: 'fr', setLang: () => undefined, t: createTranslator('fr') });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => initialLang(readSavedLang(), navigator.language));
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const value = useMemo<I18n>(() => ({
    lang,
    t: createTranslator(lang),
    // Persist first, so a reload keeps the language even if rendering fails.
    setLang: next => { try { localStorage.setItem(STORAGE_KEY, next); } catch {} setLangState(next); },
  }), [lang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT(): Translate {
  return useContext(I18nContext).t;
}

export function useLang(): LangControl {
  const { lang, setLang } = useContext(I18nContext);
  return { lang, setLang };
}

/** FR / EN segmented switch; `compact` shows only the active code and toggles. */
export function LanguageSwitch({ compact = false }: { compact?: boolean }) {
  const { lang, setLang } = useLang();
  const t = useT();
  if (compact) {
    const label = t('language.current', { language: languageNames[lang] });
    return <button type="button" className="lang-toggle" aria-label={label} title={label} onClick={() => setLang(lang === 'fr' ? 'en' : 'fr')}>{lang.toUpperCase()}</button>;
  }
  return <div className="lang-switch" role="group" aria-label={t('language.switch')}>
    {LANGS.map(code => <button key={code} type="button" aria-pressed={lang === code} aria-label={languageNames[code]} onClick={() => setLang(code)}>{code.toUpperCase()}</button>)}
  </div>;
}
