import type { CardDetailDto } from '@taskflow/shared';
import type { BoardPermissions } from '../boards/types';

/**
 * Extension points of the card modal, rendered in its main column below the description.
 * They receive everything a section needs; the modal itself does not change when they are filled.
 */
export interface CardModalSlotProps {
  boardId: string;
  cardId: string;
  /** `undefined` while `GET /cards/:cardId` loads (attachments come with the detail). */
  detail: CardDetailDto | undefined;
  permissions: BoardPermissions;
}

/**
 * SLOT: attachments (WP 2.5, files-devops builds `features/attachments`; the Lead wires it here,
 * e.g. `return <AttachmentList {...props} />`). `detail.attachments` is kept fresh by the board
 * realtime sync (`attachment:*` refetches the open card detail).
 */
export function CardAttachmentsSlot(_props: CardModalSlotProps) {
  return null;
}

/**
 * SLOT: comments (WP 2.3, frontend-board Round E: `CommentList` + `CommentForm` on
 * `['card', cardId, 'comments']`, cursor pagination of 20).
 */
export function CardCommentsSlot(_props: CardModalSlotProps) {
  return null;
}
