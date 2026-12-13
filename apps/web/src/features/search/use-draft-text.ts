import { useEffect, useState } from 'react';

/**
 * Text input bound to a committed value (e.g. `?q=` in the URL) with a debounce: the input
 * answers every keystroke locally, `commit(text.trim())` runs `delayMs` after typing stops.
 * When the committed value changes from outside (clear button, back/forward), the input follows,
 * except when it is only our own trimmed text coming back (keeps a trailing space while typing).
 */
export function useDraftText(
  committed: string,
  commit: (value: string) => void,
  delayMs: number,
): [text: string, setText: (text: string) => void] {
  const [draft, setDraft] = useState({ text: committed, synced: committed });
  let current = draft;
  if (committed !== draft.synced) {
    current = {
      text: committed === draft.text.trim() ? draft.text : committed,
      synced: committed,
    };
    setDraft(current); // "adjust state on prop change" during render (no effect round trip)
  }

  const { text } = current;
  useEffect(() => {
    const value = text.trim();
    if (value === committed) {
      return;
    }
    const timer = setTimeout(() => commit(value), delayMs);
    return () => clearTimeout(timer);
  }, [text, committed, commit, delayMs]);

  return [text, (next) => setDraft((state) => ({ ...state, text: next }))];
}
