import type { CardDetailDto } from '@taskflow/shared';
import { CardAttachments } from '../attachments';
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
 * Attachments section (WP 2.5). `detail.attachments` is kept fresh by the board realtime sync
 * (`attachment:*` refetches the open card detail); the section hides itself when the feature is off.
 */
export function CardAttachmentsSlot({ boardId, cardId, detail, permissions }: CardModalSlotProps) {
  if (!detail) return null;
  return (
    <CardAttachments
      cardId={cardId}
      boardId={boardId}
      attachments={detail.attachments}
      role={permissions.role}
      currentUserId={permissions.userId}
    />
  );
}

/**
 * SLOT: comments (WP 2.3, frontend-board Round E: `CommentList` + `CommentForm` on
 * `['card', cardId, 'comments']`, cursor pagination of 20).
 */
export function CardCommentsSlot(_props: CardModalSlotProps) {
  return null;
}
