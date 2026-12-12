import type { BoardColor, LabelColor } from '@taskflow/shared';

/** Tailwind classes per board color (static strings so Tailwind can see them). */
export const BOARD_COLOR_CLASSES: Record<BoardColor, { swatch: string; canvas: string }> = {
  BLUE: { swatch: 'bg-blue-600', canvas: 'bg-blue-50' },
  GREEN: { swatch: 'bg-green-600', canvas: 'bg-green-50' },
  ORANGE: { swatch: 'bg-orange-500', canvas: 'bg-orange-50' },
  RED: { swatch: 'bg-red-600', canvas: 'bg-red-50' },
  PURPLE: { swatch: 'bg-purple-600', canvas: 'bg-purple-50' },
  PINK: { swatch: 'bg-pink-500', canvas: 'bg-pink-50' },
  TEAL: { swatch: 'bg-teal-600', canvas: 'bg-teal-50' },
  GRAY: { swatch: 'bg-slate-500', canvas: 'bg-slate-100' },
};

/** Label chips on cards (`LabelColor` palette, spec 7.1); dark text/light fill keeps AA contrast. */
export const LABEL_COLOR_CLASSES: Record<LabelColor, string> = {
  GREEN: 'bg-green-100 text-green-900',
  YELLOW: 'bg-yellow-100 text-yellow-900',
  ORANGE: 'bg-orange-100 text-orange-900',
  RED: 'bg-red-100 text-red-900',
  PURPLE: 'bg-purple-100 text-purple-900',
  BLUE: 'bg-blue-100 text-blue-900',
  SKY: 'bg-sky-100 text-sky-900',
  GRAY: 'bg-slate-200 text-slate-900',
};
