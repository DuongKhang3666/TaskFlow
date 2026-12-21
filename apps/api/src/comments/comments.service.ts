import { Injectable } from '@nestjs/common';
import {
  type CommentDto,
  type CreateCommentInput,
  ErrorCode,
  type Paginated,
  type PaginationQuery,
  type UpdateCommentInput,
} from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import { toBoardRef } from '../boards/board.mappers';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import { decodeCursor, toPage } from '../common/pagination/cursor';
import { type BoardRef, type CardRef, DOMAIN_EVENTS } from '../events/domain-events';
import { baseEvent, DomainEvents } from '../events/domain-events.service';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { COMMENT_SELECT, toCommentDto } from './comment.mappers';

@Injectable()
export class CommentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: DomainEvents,
  ) {}

  /** Newest first, keyset-paginated on `(createdAt, id)` (spec 8.1, US-CARD-05 AC2). */
  async list(
    userId: string,
    cardId: string,
    query: PaginationQuery,
  ): Promise<Paginated<CommentDto>> {
    const access = await this.access.forCard(userId, cardId);
    this.access.assert(access, 'board:read');

    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    const rows = await this.prisma.comment.findMany({
      where: {
        cardId,
        ...(cursor && {
          OR: [
            { createdAt: { lt: cursor.date } },
            { createdAt: cursor.date, id: { lt: cursor.id } },
          ],
        }),
      },
      select: COMMENT_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    return toPage(rows, query.limit, (row) => ({ date: row.createdAt, id: row.id }), toCommentDto);
  }

  /**
   * The author is always the caller. A client-supplied `id` that already exists fails with Prisma
   * `P2002` (`409 ID_ALREADY_EXISTS`) before anything is emitted. The event carries the card and
   * board snapshot the notification listener needs (assignees, creator).
   */
  async create(
    ctx: MutationContext,
    cardId: string,
    input: CreateCommentInput,
  ): Promise<CommentDto> {
    const access = await this.access.forCard(ctx.actorId, cardId);
    this.access.assert(access, 'comment:write');

    const { row, card, board } = await this.prisma.$transaction(async (tx) => {
      const { card, board } = await loadCommentContext(tx, cardId, access.boardId);
      const mentionIds = await this.checkMentions(tx, access.workspaceId, input.mentionedUserIds);
      const row = await tx.comment.create({
        data: {
          ...(input.id !== undefined && { id: input.id }),
          cardId,
          authorId: ctx.actorId,
          body: input.body,
          mentions: { create: mentionIds.map((userId) => ({ userId })) },
        },
        select: COMMENT_SELECT,
      });
      return { row, card, board };
    });

    const comment = toCommentDto(row);
    this.events.emit(DOMAIN_EVENTS.COMMENT_CREATED, {
      ...baseEvent(ctx, access),
      comment,
      card,
      board,
    });
    return comment;
  }

  /**
   * Author only, whatever the role (spec 3.2 row 25). An unchanged comment writes nothing.
   * Without `mentionedUserIds` the current mentions stay. Only members mentioned for the first
   * time are reported in `addedMentionIds`, so an edit never notifies someone twice.
   */
  async update(
    ctx: MutationContext,
    commentId: string,
    input: UpdateCommentInput,
  ): Promise<CommentDto> {
    const access = await this.access.forComment(ctx.actorId, commentId);
    if (access.authorId !== ctx.actorId) {
      throw AppError.forbidden();
    }

    const result = await this.prisma.$transaction(async (tx) => {
      // Concurrent edits run one after the other, so a new mention is reported only once.
      await tx.$queryRaw`SELECT id FROM comments WHERE id = ${commentId}::uuid FOR NO KEY UPDATE`;
      const current = await tx.comment.findUnique({
        where: { id: commentId },
        select: COMMENT_SELECT,
      });
      if (!current) {
        throw AppError.notFound();
      }
      const before = new Set(current.mentions.map(({ user }) => user.id));
      const next =
        input.mentionedUserIds === undefined ? [...before] : [...new Set(input.mentionedUserIds)];
      // Someone mentioned earlier may have left since: that must not block editing the text.
      const addedMentionIds = await this.checkMentions(
        tx,
        access.workspaceId,
        next.filter((id) => !before.has(id)),
      );
      const mentionsChanged = addedMentionIds.length > 0 || next.length !== before.size;
      if (current.body === input.body && !mentionsChanged) {
        return { row: current, event: null };
      }
      const row = await tx.comment.update({
        where: { id: commentId },
        data: {
          body: input.body,
          ...(mentionsChanged && {
            mentions: { deleteMany: {}, create: next.map((userId) => ({ userId })) },
          }),
        },
        select: COMMENT_SELECT,
      });
      const context = await loadCommentContext(tx, access.cardId, access.boardId);
      return { row, event: { ...context, addedMentionIds } };
    });

    const comment = toCommentDto(result.row);
    if (result.event) {
      this.events.emit(DOMAIN_EVENTS.COMMENT_UPDATED, {
        ...baseEvent(ctx, access),
        comment,
        ...result.event,
      });
    }
    return comment;
  }

  /** OWNER/ADMIN may delete any comment, a MEMBER only their own (🟡 `comment:delete`). */
  async remove(ctx: MutationContext, commentId: string): Promise<void> {
    const access = await this.access.forComment(ctx.actorId, commentId);
    this.access.assertWithOwnership(access, 'comment:delete', access.authorId === ctx.actorId);

    await this.prisma.comment.delete({ where: { id: commentId } });

    this.events.emit(DOMAIN_EVENTS.COMMENT_DELETED, {
      ...baseEvent(ctx, access),
      commentId,
      cardId: access.cardId,
    });
  }

  /** Distinct mentioned ids; `422 TARGET_NOT_MEMBER` when one is not a workspace member. */
  private async checkMentions(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    userIds: readonly string[] | undefined,
  ): Promise<string[]> {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) {
      return ids;
    }
    const members = await tx.workspaceMember.count({
      where: { workspaceId, userId: { in: ids } },
    });
    if (members !== ids.length) {
      throw new AppError(ErrorCode.TARGET_NOT_MEMBER, 'A mentioned user is not a member');
    }
    return ids;
  }
}

/** Card and board snapshot the notification listener needs (assignees, creator). */
async function loadCommentContext(
  tx: Prisma.TransactionClient,
  cardId: string,
  boardId: string,
): Promise<{ card: CardRef; board: BoardRef }> {
  const card = await tx.card.findUnique({
    where: { id: cardId },
    select: {
      id: true,
      title: true,
      listId: true,
      createdById: true,
      assignees: {
        select: { userId: true },
        orderBy: [{ assignedAt: 'asc' }, { userId: 'asc' }],
      },
    },
  });
  const board = await tx.board.findUnique({
    where: { id: boardId },
    select: { id: true, title: true },
  });
  if (!card || !board) {
    throw AppError.notFound();
  }
  return {
    card: {
      id: card.id,
      title: card.title,
      listId: card.listId,
      createdById: card.createdById,
      assigneeIds: card.assignees.map((assignee) => assignee.userId),
    },
    board: toBoardRef(board),
  };
}
