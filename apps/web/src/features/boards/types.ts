import type { BoardDetailDto, BoardMemberDto, LabelDto, Role } from '@taskflow/shared';

/** Stable callbacks shared by every list and card (created once per board page). */
export interface BoardActions {
  renameList: (listId: string, title: string) => void;
  deleteList: (listId: string) => void;
  /** `onFailed` gives the typed title back to the quick-add input (US-BOARD-03 AC2). */
  createCard: (listId: string, title: string, onFailed: (title: string) => void) => void;
  renameCard: (cardId: string, title: string) => void;
  deleteCard: (cardId: string) => void;
  /** Opens the card modal (`/b/:boardId/c/:cardId`). */
  openCard: (cardId: string) => void;
}

/** Id -> entity maps used to render card labels and assignees. */
export interface BoardLookups {
  labels: ReadonlyMap<string, LabelDto>;
  members: ReadonlyMap<string, BoardMemberDto>;
}

/** What the current user may do on this board (UI only; the API checks again). */
export interface BoardPermissions {
  role: Role;
  userId: string;
  canUpdateBoard: boolean;
  canDeleteBoard: boolean;
  canWriteList: boolean;
  canDeleteList: boolean;
  canWriteCard: boolean;
  canWriteLabel: boolean;
  canDeleteLabel: boolean;
}

/** What BoardPage hands to its nested route (`/b/:boardId/c/:cardId`, the card modal). */
export interface BoardOutletContext {
  boardId: string;
  data: BoardDetailDto;
  lookups: BoardLookups;
  permissions: BoardPermissions;
  /** `?q=&labels=…` of the board URL, kept when the modal opens and closes. */
  search: string;
}
