import { DEFAULT_LOCALE, type Locale, LOCALES } from '@taskflow/shared';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  type DateInput,
  formatDate,
  formatDateTime,
  formatFileSize,
  formatNumber,
  formatRelativeTime,
  formatTime,
} from '../lib/format';
import { en } from './locales/en';
import { vi } from './locales/vi';
import type { MessageKey, MessageParams, Messages } from './messages';

/**
 * Self-written i18n (ADR-21). The dictionary is chosen per render, so switching language never
 * unmounts anything: open modals and half-typed forms keep their state (US-I18N-01 AC2).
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

/** Called after the user picks a language; `AuthProvider` plugs `PATCH /users/me` in here. */
export type LocalePersister = (locale: Locale) => void;

interface I18nContextValue {
  locale: Locale;
  /** User-initiated switch: updates the UI, `tf_locale`, and (when logged in) the account. */
  setLocale: (locale: Locale) => void;
  /** Applies a locale that came from the server (account locale) without writing back. */
  adoptLocale: (locale: Locale) => void;
  /** Registers who saves the choice to the account; pass `null` to unregister. */
  setLocalePersister: (persister: LocalePersister | null) => void;
  t: TranslateFn;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function storeLocale(locale: Locale): void {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Storage can be unavailable (private mode); the locale still applies for this session.
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(detectInitialLocale);
  const persisterRef = useRef<LocalePersister | null>(null);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const adoptLocale = useCallback((next: Locale) => {
    storeLocale(next);
    setLocaleState(next);
  }, []);

  const setLocale = useCallback(
    (next: Locale) => {
      adoptLocale(next);
      persisterRef.current?.(next);
    },
    [adoptLocale],
  );

  const setLocalePersister = useCallback((persister: LocalePersister | null) => {
    persisterRef.current = persister;
  }, []);

  const value = useMemo<I18nContextValue>(() => {
    const messages = DICTIONARIES[locale];
    return {
      locale,
      setLocale,
      adoptLocale,
      setLocalePersister,
      t: (key, params) => interpolate(lookup(messages, key), params),
    };
  }, [locale, setLocale, adoptLocale, setLocalePersister]);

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

/** Message keys for the plural categories used by vi/en (`Intl.PluralRules`: one / other). */
export interface PluralKeys {
  one: MessageKey;
  other: MessageKey;
}

/** `plural(3, keys)` picks `keys.one` / `keys.other` for the active locale; `{count}` is filled in. */
export function usePlural(): (count: number, keys: PluralKeys, params?: MessageParams) => string {
  const { locale, t } = useI18n();
  return useCallback(
    (count, keys, params) => {
      const category = new Intl.PluralRules(locale).select(count);
      return t(category === 'one' ? keys.one : keys.other, { ...params, count });
    },
    [locale, t],
  );
}

export interface Formatters {
  locale: Locale;
  date: (value: DateInput, options?: Intl.DateTimeFormatOptions) => string;
  time: (value: DateInput, options?: Intl.DateTimeFormatOptions) => string;
  dateTime: (value: DateInput, options?: Intl.DateTimeFormatOptions) => string;
  /** "3 minutes ago" / "in 2 days". */
  relativeTime: (value: DateInput, now?: number) => string;
  number: (value: number, options?: Intl.NumberFormatOptions) => string;
  /** 1536 -> "1.5 KB". */
  fileSize: (bytes: number) => string;
}

/** Locale-aware `Intl` formatters; they change together with the language. */
export function useFormat(): Formatters {
  const { locale } = useI18n();
  return useMemo<Formatters>(
    () => ({
      locale,
      date: (value, options) => formatDate(locale, value, options),
      time: (value, options) => formatTime(locale, value, options),
      dateTime: (value, options) => formatDateTime(locale, value, options),
      relativeTime: (value, now) => formatRelativeTime(locale, value, now),
      number: (value, options) => formatNumber(locale, value, options),
      fileSize: (bytes) => formatFileSize(locale, bytes),
    }),
    [locale],
  );
}
