import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveTheme, setTheme, startThemeSync, THEME_STORAGE_KEY } from './theme';

let systemDark = false;
let notifySystem: () => void = () => undefined;
let stop: () => void = () => undefined;

const shown = () => document.documentElement.dataset.theme;
const chromeColor = () =>
  document.querySelector('meta[name="theme-color"]')?.getAttribute('content');

beforeEach(() => {
  systemDark = false;
  document.head.innerHTML = '<meta name="theme-color" content="">';
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return systemDark;
    },
    addEventListener: (_type: string, listener: () => void) => (notifySystem = listener),
    removeEventListener: () => (notifySystem = () => undefined),
  }));
});

afterEach(() => {
  stop();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('theme', () => {
  it('resolves "system" from the OS and leaves explicit choices alone', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
  });

  it('follows the OS live only while the choice is "system"', () => {
    stop = startThemeSync();
    expect(shown()).toBe('light');
    systemDark = true;
    notifySystem();
    expect(shown()).toBe('dark');
    setTheme('light');
    notifySystem();
    expect(shown()).toBe('light');
  });

  it('saves the choice and updates the browser chrome color', () => {
    stop = startThemeSync();
    setTheme('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(chromeColor()).toBe('#16181d');
  });

  it('follows a change made in another tab', () => {
    stop = startThemeSync();
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    window.dispatchEvent(new StorageEvent('storage', { key: THEME_STORAGE_KEY }));
    expect(shown()).toBe('dark');
  });

  it('ignores an unknown saved value', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'neon');
    stop = startThemeSync();
    expect(shown()).toBe('light');
  });
});

describe('public/theme.js (pre-paint script)', () => {
  const run = () =>
    new Function(readFileSync(resolve(process.cwd(), 'public/theme.js'), 'utf8'))() as void;

  it.each([
    ['dark', false, 'dark', '#16181d'],
    ['light', true, 'light', '#ffffff'],
    ['system', true, 'dark', '#16181d'],
    ['neon', false, 'light', '#ffffff'],
  ])('agrees with theme.ts for %s (system dark: %s)', (saved, dark, expected, color) => {
    systemDark = dark;
    localStorage.setItem(THEME_STORAGE_KEY, saved);
    run();
    expect(shown()).toBe(expected);
    expect(chromeColor()).toBe(color);
  });
});
