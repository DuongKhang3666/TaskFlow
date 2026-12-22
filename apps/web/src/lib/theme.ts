import { useSyncExternalStore } from 'react';

/**
 * Theme choice (US-UI-02). `public/theme.js` applies the same rules before the first paint; keep the
 * storage key, the attribute and the colors below in step with it.
 */
export const THEMES = ['light', 'dark', 'system'] as const;
export type Theme = (typeof THEMES)[number];
export type ResolvedTheme = Exclude<Theme, 'system'>;

export const THEME_STORAGE_KEY = 'tf_theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';
/** Browser chrome color: `--surface` of each theme. */
const THEME_COLORS: Record<ResolvedTheme, string> = { light: '#ffffff', dark: '#16181d' };

function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

function readStored(): Theme {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return isTheme(saved) ? saved : 'system';
  } catch {
    return 'system'; // storage unavailable (private mode)
  }
}

function darkMedia(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(DARK_QUERY)
    : null;
}

export function resolveTheme(theme: Theme, systemDark: boolean): ResolvedTheme {
  return theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;
}

interface ThemeSnapshot {
  theme: Theme;
  resolved: ResolvedTheme;
}

function compute(theme: Theme): ThemeSnapshot {
  return { theme, resolved: resolveTheme(theme, darkMedia()?.matches ?? false) };
}

let snapshot: ThemeSnapshot = compute(readStored());
const listeners = new Set<() => void>();

function publish(theme: Theme): void {
  const next = compute(theme);
  document.documentElement.dataset.theme = next.resolved;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', THEME_COLORS[next.resolved]);
  if (next.theme !== snapshot.theme || next.resolved !== snapshot.resolved) {
    snapshot = next;
    listeners.forEach((listener) => listener());
  }
}

/** Applies and remembers the choice; other tabs follow through the `storage` event. */
export function setTheme(theme: Theme): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // The choice still applies to this page.
  }
  publish(theme);
}

/** Applies the saved theme and follows the OS setting and other tabs. Returns the cleanup. */
export function startThemeSync(): () => void {
  publish(readStored());
  const media = darkMedia();
  const onSystemChange = () => publish(snapshot.theme);
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) {
      publish(readStored());
    }
  };
  media?.addEventListener('change', onSystemChange);
  window.addEventListener('storage', onStorage);
  return () => {
    media?.removeEventListener('change', onSystemChange);
    window.removeEventListener('storage', onStorage);
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export interface ThemeApi {
  /** What the user picked. */
  theme: Theme;
  /** What is on screen now. */
  resolvedTheme: ResolvedTheme;
  setTheme: (theme: Theme) => void;
}

export function useTheme(): ThemeApi {
  const { theme, resolved } = useSyncExternalStore(subscribe, () => snapshot);
  return { theme, resolvedTheme: resolved, setTheme };
}
