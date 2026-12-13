import { Injectable } from '@nestjs/common';
import type {
  CommentDto,
  CreateCommentInput,
  Paginated,
  PaginationQuery,
  UpdateCommentInput,
} from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import { toBoardRef } from '../boards/board.mappers';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import { decodeCursor, toPage } from '../common/pagination/cursor';
import { DOMAIN_EVENTS } from '../events/domain-events';
import { baseEvent, DomainEvents } from '../events/domain-events.service';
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
      const [card, board] = await Promise.all([
        tx.card.findUnique({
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
        }),
        tx.board.findUnique({ where: { id: access.boardId }, select: { id: true, title: true } }),
      ]);
      if (!card || !board) {
        throw AppError.notFound();
      }
      const row = await tx.comment.create({
        data: {
          ...(input.id !== undefined && { id: input.id }),
          cardId,
          authorId: ctx.actorId,
          body: input.body,
        },
        select: COMMENT_SELECT,
      });
      return { row, card, board };
    });

    const comment = toCommentDto(row);
    this.events.emit(DOMAIN_EVENTS.COMMENT_CREATED, {
      ...baseEvent(ctx, access),
      comment,
      card: {
        id: card.id,
        title: card.title,
        listId: card.listId,
        createdById: card.createdById,
        assigneeIds: card.assignees.map((assignee) => assignee.userId),
      },
      board: toBoardRef(board),
    });
    return comment;
  }

  /** Author only, whatever the role (spec 3.2 row 25). An unchanged body writes nothing. */
  async update(
    ctx: MutationContext,
    commentId: string,
    input: UpdateCommentInput,
  ): Promise<CommentDto> {
    const access = await this.access.forComment(ctx.actorId, commentId);
    if (access.authorId !== ctx.actorId) {
      throw AppError.forbidden();
    }

    const { row, changed } = await this.prisma.$transaction(async (tx) => {
      const current = await tx.comment.findUnique({
        where: { id: commentId },
        select: COMMENT_SELECT,
      });
      if (!current) {
        throw AppError.notFound();
      }
      if (current.body === input.body) {
        return { row: current, changed: false };
      }
      const updated = await tx.comment.update({
        where: { id: commentId },
        data: { body: input.body },
        select: COMMENT_SELECT,
      });
      return { row: updated, changed: true };
    });

    const comment = toCommentDto(row);
    if (changed) {
      this.events.emit(DOMAIN_EVENTS.COMMENT_UPDATED, { ...baseEvent(ctx, access), comment });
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
}
