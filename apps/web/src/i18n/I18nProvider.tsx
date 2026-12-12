import { DEFAULT_LOCALE, type Locale, LOCALES } from '@taskflow/shared';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { en } from './locales/en';
import { vi } from './locales/vi';
import type { MessageKey, MessageParams, Messages } from './messages';

/**
 * Minimal i18n (ADR-21). Owner: frontend-shell (WP 0.4 / 1.2 add `useFormat`, saving the locale
 * to the account via `PATCH /users/me`, and the header language switch).
 */
const DICTIONARIES: Record<Locale, Messages> = { vi, en };
export const LOCALE_STORAGE_KEY = 'tf_locale';

function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** Guest default: saved choice, else `vi` when the browser language starts with `vi`, else `en`. */
export function detectInitialLocale(): Locale {
  const saved =
    typeof localStorage === 'undefined' ? null : localStorage.getItem(LOCALE_STORAGE_KEY);
  if (isLocale(saved)) {
    return saved;
  }
  if (typeof navigator === 'undefined') {
    return DEFAULT_LOCALE;
  }
  return navigator.language.toLowerCase().startsWith('vi') ? 'vi' : 'en';
}

function lookup(messages: Messages, key: MessageKey): string {
  let node: unknown = messages;
  for (const part of key.split('.')) {
    node = (node as Record<string, unknown> | undefined)?.[part];
  }
  return typeof node === 'string' ? node : key;
}

export function interpolate(template: string, params?: MessageParams): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

export type TranslateFn = (key: MessageKey, params?: MessageParams) => string;

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: TranslateFn;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(detectInitialLocale);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    localStorage.setItem(LOCALE_STORAGE_KEY, next);
    setLocaleState(next);
  }, []);

  const value = useMemo<I18nContextValue>(() => {
    const messages = DICTIONARIES[locale];
    return { locale, setLocale, t: (key, params) => interpolate(lookup(messages, key), params) };
  }, [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error('useI18n must be used inside <I18nProvider>');
  }
  return context;
}

export function useT(): TranslateFn {
  return useI18n().t;
}
