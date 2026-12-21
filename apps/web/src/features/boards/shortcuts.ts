import { useEffect, useEffectEvent } from 'react';

/**
 * Board keyboard shortcuts (WP 3.6). Kept to a minimum and never in the way:
 * - `/` opens the filter bar and focuses its keyword input; `n` adds a card; `?` lists the keys.
 * (Escape closes the card modal and the activity panel; dnd keys come from dnd-kit.)
 *
 * Ignored while typing in a field, with a modifier held, while a dialog is open, or while a card /
 * list is being dragged with the keyboard (dnd-kit marks its handle `aria-pressed`).
 */
export interface BoardShortcuts {
  focusFilter: () => void;
  addCard: () => void;
  showHelp: () => void;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

export function useBoardShortcuts(shortcuts: BoardShortcuts): void {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      isTypingTarget(event.target) ||
      (event.target instanceof HTMLElement &&
        event.target.getAttribute('aria-pressed') === 'true') ||
      document.querySelector('[aria-modal="true"]') !== null
    ) {
      return;
    }
    const action =
      event.key === '/'
        ? shortcuts.focusFilter
        : event.key === '?'
          ? shortcuts.showHelp
          : event.key.toLowerCase() === 'n' && !event.repeat
            ? shortcuts.addCard
            : null;
    if (action) {
      event.preventDefault();
      action();
    }
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);
}
