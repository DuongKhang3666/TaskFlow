import { notifyManager } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import { animateLayoutChange } from './layout-animator';

/** How long "‹name› just moved this here" stays on a card (US-UI-01). */
const NOTE_MS = 4000;

interface MoveNote {
  /** Display name, `null` when the actor is unknown. */
  name: string | null;
  timer: ReturnType<typeof setTimeout>;
}

const notes = new Map<string, MoveNote>();
const listeners = new Map<string, Set<() => void>>();

function emit(cardId: string): void {
  listeners.get(cardId)?.forEach((listener) => listener());
}

/**
 * Marks a card someone else just moved. Notified through TanStack's `notifyManager`: called in
 * the batch that writes the board cache, the note and the new place show in the same render.
 */
export function noteCardMoved(cardId: string, name: string | null): void {
  const previous = notes.get(cardId);
  if (previous) {
    clearTimeout(previous.timer);
  }
  const timer = setTimeout(
    () =>
      animateLayoutChange(() => {
        notes.delete(cardId);
        emit(cardId);
      }),
    NOTE_MS,
  );
  notes.set(cardId, { name, timer });
  notifyManager.schedule(() => emit(cardId));
}

/** The note of one card; only that card re-renders when it changes. */
export function useMoveNote(cardId: string): Pick<MoveNote, 'name'> | null {
  const subscribe = useCallback(
    (listener: () => void) => {
      const set = listeners.get(cardId) ?? new Set();
      set.add(listener);
      listeners.set(cardId, set);
      return () => {
        set.delete(listener);
        if (set.size === 0 && listeners.get(cardId) === set) {
          listeners.delete(cardId);
        }
      };
    },
    [cardId],
  );
  return useSyncExternalStore(subscribe, () => notes.get(cardId) ?? null);
}
