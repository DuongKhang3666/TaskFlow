import { Injectable } from '@nestjs/common';
import { ErrorCode } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import { toBoardRef, toLabelDto } from '../boards/board.mappers';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import { DOMAIN_EVENTS } from '../events/domain-events';
import { baseEvent, DomainEvents } from '../events/domain-events.service';
import { LABEL_SELECT } from '../labels/label.mappers';
import { PrismaService } from '../prisma/prisma.service';
import { CARD_SELECT, toCardSummary } from './card.mappers';

const USER_SUMMARY_SELECT = { id: true, name: true, avatarUrl: true } as const;

/**
 * Assignees and card labels (spec 8.6). All four operations are idempotent: a link that already
 * exists (PUT) or does not exist (DELETE) answers `204` and emits nothing, so listeners never see
 * duplicates. The insert/delete itself reports whether anything changed (`count`), which also
 * makes two concurrent identical requests emit exactly once.
 */
@Injectable()
export class CardLinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: DomainEvents,
  ) {}

  /** `422 ASSIGNEE_NOT_MEMBER` unless the user is a member of the card's workspace (US-CARD-03). */
  async addAssignee(ctx: MutationContext, cardId: string, userId: string): Promise<void> {
    const access = await this.access.forCard(ctx.actorId, cardId);
    this.access.assert(access, 'card:write');

    const result = await this.prisma.$transaction(async (tx) => {
      const member = await tx.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: access.workspaceId, userId } },
        select: { user: { select: USER_SUMMARY_SELECT } },
      });
      if (!member) {
        throw new AppError(
          ErrorCode.ASSIGNEE_NOT_MEMBER,
          'The user is not a member of this workspace',
        );
      }
      const created = await tx.cardAssignee.createMany({
        data: [{ cardId, userId, assignedById: ctx.actorId }],
        skipDuplicates: true,
      });
      if (created.count === 0) {
        return null;
      }
      const [card, board] = await Promise.all([
        tx.card.findUnique({ where: { id: cardId }, select: CARD_SELECT }),
        tx.board.findUnique({ where: { id: access.boardId }, select: { id: true, title: true } }),
      ]);
      if (!card || !board) {
        throw AppError.notFound();
      }
      return { card, board, assignee: member.user };
    });

    if (result) {
      this.events.emit(DOMAIN_EVENTS.CARD_ASSIGNEE_ADDED, {
        ...baseEvent(ctx, access),
        card: toCardSummary(result.card),
        assignee: result.assignee,
        board: toBoardRef(result.board),
      });
    }
  }

  async removeAssignee(ctx: MutationContext, cardId: string, userId: string): Promise<void> {
    const access = await this.access.forCard(ctx.actorId, cardId);
    this.access.assert(access, 'card:write');

    const result = await this.prisma.$transaction(async (tx) => {
      const removed = await tx.cardAssignee.deleteMany({ where: { cardId, userId } });
      if (removed.count === 0) {
        return null;
      }
      const [card, board, assignee] = await Promise.all([
        tx.card.findUnique({ where: { id: cardId }, select: CARD_SELECT }),
        tx.board.findUnique({ where: { id: access.boardId }, select: { id: true, title: true } }),
        tx.user.findUnique({ where: { id: userId }, select: USER_SUMMARY_SELECT }),
      ]);
      if (!card || !board || !assignee) {
        throw AppError.notFound();
      }
      return { card, board, assignee };
    });

    if (result) {
      this.events.emit(DOMAIN_EVENTS.CARD_ASSIGNEE_REMOVED, {
        ...baseEvent(ctx, access),
        card: toCardSummary(result.card),
        assignee: result.assignee,
        board: toBoardRef(result.board),
      });
    }
  }

  /**
   * `422 LABEL_BOARD_MISMATCH` when the label belongs to another board. A label that does not
   * exist answers the same, so nothing leaks about labels of other workspaces.
   */
  async addLabel(ctx: MutationContext, cardId: string, labelId: string): Promise<void> {
    const access = await this.access.forCard(ctx.actorId, cardId);
    this.access.assert(access, 'card:write');

    const result = await this.prisma.$transaction(async (tx) => {
      const label = await tx.label.findUnique({ where: { id: labelId }, select: LABEL_SELECT });
      if (!label || label.boardId !== access.boardId) {
        throw new AppError(
          ErrorCode.LABEL_BOARD_MISMATCH,
          'The label does not belong to the board of the card',
        );
      }
      const created = await tx.cardLabel.createMany({
        data: [{ cardId, labelId }],
        skipDuplicates: true,
      });
      if (created.count === 0) {
        return null;
      }
      const card = await tx.card.findUnique({ where: { id: cardId }, select: CARD_SELECT });
      if (!card) {
        throw AppError.notFound();
      }
      return { card, label };
    });

    if (result) {
      this.events.emit(DOMAIN_EVENTS.CARD_LABEL_ADDED, {
        ...baseEvent(ctx, access),
        card: toCardSummary(result.card),
        label: toLabelDto(result.label),
      });
    }
  }

  async removeLabel(ctx: MutationContext, cardId: string, labelId: string): Promise<void> {
    const access = await this.access.forCard(ctx.actorId, cardId);
    this.access.assert(access, 'card:write');

    const result = await this.prisma.$transaction(async (tx) => {
      const removed = await tx.cardLabel.deleteMany({ where: { cardId, labelId } });
      if (removed.count === 0) {
        return null;
      }
      const [card, label] = await Promise.all([
        tx.card.findUnique({ where: { id: cardId }, select: CARD_SELECT }),
        tx.label.findUnique({ where: { id: labelId }, select: LABEL_SELECT }),
      ]);
      if (!card || !label) {
        throw AppError.notFound();
      }
      return { card, label };
    });

    if (result) {
      this.events.emit(DOMAIN_EVENTS.CARD_LABEL_REMOVED, {
        ...baseEvent(ctx, access),
        card: toCardSummary(result.card),
        label: toLabelDto(result.label),
      });
    }
  }
}
