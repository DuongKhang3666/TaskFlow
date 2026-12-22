import type { BoardColor } from '@taskflow/shared';
import type { MessageKey } from '../i18n/messages';

/** Names of the board colors; the colors themselves come from `data-tone` (styles/index.css). */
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
