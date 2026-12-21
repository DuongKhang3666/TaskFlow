/** Shared motion rules (spec US-UI-01): CSS / WAAPI only, off when the OS asks for less motion. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Exit animations of dialogs, menus and toasts; keep in step with `tf-*-out` in index.css. */
export const EXIT_MS = 160;
