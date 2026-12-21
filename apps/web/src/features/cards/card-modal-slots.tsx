import type { BoardMemberDto, CardDetailDto } from '@taskflow/shared';
import { CardAttachments } from '../attachments';
import type { BoardPermissions } from '../boards/types';
import { CardComments } from '../comments/CardComments';

/**
 * Extension points of the card modal, rendered in its main column below the description.
 * They receive everything a section needs; the modal itself does not change when they are filled.
 */
export interface CardModalSlotProps {
  boardId: string;
  cardId: string;
  /** `undefined` while `GET /cards/:cardId` loads (attachments come with the detail). */
  detail: CardDetailDto | undefined;
  members: readonly BoardMemberDto[];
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
 * Comments section (WP 2.3): its own `['card', cardId, 'comments']` query, loaded in parallel with
 * the card detail; the `commentCount` badge lives on the board / detail caches. Shown in the
 * "Comments" tab of `CardDiscussionTabs`, which names it visually.
 */
export function CardCommentsSlot({ boardId, cardId, members, permissions }: CardModalSlotProps) {
  return (
    <CardComments
      boardId={boardId}
      cardId={cardId}
      role={permissions.role}
      currentUserId={permissions.userId}
      members={members}
      hideHeading
    />
  );
}
