import type { BoardColor } from '@taskflow/shared';
import type { MessageKey } from '../../i18n/messages';

/** Full class names (Tailwind scans the source); `-700` shades keep white text above AA contrast. */
export const BOARD_COLOR_CLASSES = {
  BLUE: 'bg-blue-700',
  GREEN: 'bg-green-700',
  ORANGE: 'bg-orange-700',
  RED: 'bg-red-700',
  PURPLE: 'bg-purple-700',
  PINK: 'bg-pink-700',
  TEAL: 'bg-teal-700',
  GRAY: 'bg-slate-600',
} as const satisfies Record<BoardColor, string>;

export const BOARD_COLOR_LABEL_KEYS = {
  BLUE: 'workspace.boards.colors.BLUE',
  GREEN: 'workspace.boards.colors.GREEN',
  ORANGE: 'workspace.boards.colors.ORANGE',
  RED: 'workspace.boards.colors.RED',
  PURPLE: 'workspace.boards.colors.PURPLE',
  PINK: 'workspace.boards.colors.PINK',
  TEAL: 'workspace.boards.colors.TEAL',
  GRAY: 'workspace.boards.colors.GRAY',
} as const satisfies Record<BoardColor, MessageKey>;
