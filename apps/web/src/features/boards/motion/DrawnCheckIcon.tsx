import { type SVGProps, useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '../../../lib/motion';

/**
 * Check mark that draws itself when `animate` is set while mounting (US-UI-01). Same drawing as
 * the UI kit's `CheckIcon`. Decorative.
 */
export function DrawnCheckIcon({
  animate,
  ...props
}: SVGProps<SVGSVGElement> & { animate: boolean }) {
  const pathRef = useRef<SVGPathElement>(null);
  const [animateOnMount] = useState(animate);
  useEffect(() => {
    const path = pathRef.current;
    if (!animateOnMount || !path || prefersReducedMotion()) {
      return;
    }
    const animation = path.animate(
      [
        { strokeDasharray: '1 1', strokeDashoffset: 1 },
        { strokeDasharray: '1 1', strokeDashoffset: 0 },
      ],
      { duration: 280, easing: 'ease-out' },
    );
    return () => animation.cancel();
  }, [animateOnMount]);
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      width={16}
      height={16}
      {...props}
    >
      <path ref={pathRef} pathLength={1} d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

/** `true` from the render in which `value` turned true after the first one (never on load). */
export function useJustTurnedOn(value: boolean): boolean {
  const [state, setState] = useState({ value, just: false });
  if (state.value !== value) {
    setState({ value, just: value });
  }
  return state.value === value ? state.just : value;
}
