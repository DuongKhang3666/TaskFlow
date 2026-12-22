import type { Role } from '@taskflow/shared';

/** Who is acting on which workspace, with which role (spec 6.3). */
export interface AccessContext {
  userId: string;
  workspaceId: string;
  role: Role;
  /** null for workspace-level resources. */
  boardId: string | null;
}

/** `forBoard`: also carries the creator, needed by the board:update ownership cell (member). */
export interface BoardAccess extends AccessContext {
  boardId: string;
  createdById: string | null;
}

export interface ListAccess extends AccessContext {
  boardId: string;
  listId: string;
}

export interface CardAccess extends AccessContext {
  boardId: string;
  cardId: string;
  listId: string;
  createdById: string | null;
}

export interface ChecklistItemAccess extends AccessContext {
  boardId: string;
  /** As stored (lower case), so it can be compared with rows read later. */
  itemId: string;
  cardId: string;
}

export interface LabelAccess extends AccessContext {
  boardId: string;
  labelId: string;
}

export interface CommentAccess extends AccessContext {
  boardId: string;
  commentId: string;
  cardId: string;
  authorId: string;
}

export interface AttachmentAccess extends AccessContext {
  boardId: string;
  attachmentId: string;
  cardId: string;
  uploadedById: string | null;
}
