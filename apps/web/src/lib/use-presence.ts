import { useEffect, useState } from 'react';
import { EXIT_MS, prefersReducedMotion } from './motion';

export interface Presence {
  /** Render the element while this is true. */
  mounted: boolean;
  /** Drives the CSS: `closing` plays the exit animation. */
  state: 'open' | 'closing';
}

/**
 * Keeps an element mounted for `durationMs` after `open` turns false so it can animate out.
 * With reduced motion it unmounts in the same render.
 */
export function usePresence(open: boolean, durationMs: number = EXIT_MS): Presence {
  const [lingering, setLingering] = useState(open);
  if (open && !lingering) {
    setLingering(true);
  } else if (!open && lingering && (durationMs <= 0 || prefersReducedMotion())) {
    setLingering(false);
  }

  useEffect(() => {
    if (open || !lingering) {
      return;
    }
    const timer = setTimeout(() => setLingering(false), durationMs);
    return () => clearTimeout(timer);
  }, [open, lingering, durationMs]);

  return { mounted: open || lingering, state: open ? 'open' : 'closing' };
}
