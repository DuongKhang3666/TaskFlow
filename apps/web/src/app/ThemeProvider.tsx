import { type ReactNode, useEffect } from 'react';
import { startThemeSync } from '../lib/theme';

/** Keeps `<html data-theme>` in step with the saved choice, the OS setting and other tabs. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  useEffect(() => startThemeSync(), []);
  return children;
}
