import { Injectable } from '@nestjs/common';
import {
  type CardDetailDto,
  type CardSummaryDto,
  type CreateCardInput,
  ErrorCode,
  generateKeyAfter,
  type MoveCardInput,
  type UpdateCardInput,
} from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import { computeMovePosition } from '../boards/move-position';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import { DOMAIN_EVENTS, type FieldChange } from '../events/domain-events';
import { baseEvent, DomainEvents } from '../events/domain-events.service';
import { toListRef } from '../lists/list.mappers';
import { PrismaService } from '../prisma/prisma.service';
import { toAttachmentRef } from '../workspaces/workspace.mappers';
import { CARD_DETAIL_SELECT, CARD_SELECT, toCardDetailDto, toCardSummary } from './card.mappers';

@Injectable()
export class CardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: DomainEvents,
  ) {}

  /**
   * Appended after the last card of the list (US-BOARD-03 AC1). `workspaceId`/`boardId` come from
   * the list (S9). A client-supplied `id` that already exists fails with Prisma `P2002`, answered
   * as `409 ID_ALREADY_EXISTS` by the global filter before anything is emitted.
   */
  async create(
    ctx: MutationContext,
    listId: string,
    input: CreateCardInput,
  ): Promise<CardSummaryDto> {
    const access = await this.access.forList(ctx.actorId, listId);
    this.access.assert(access, 'card:write');

    const { row, list } = await this.prisma.$transaction(async (tx) => {
      const list = await tx.list.findUnique({
        where: { id: listId },
        select: { id: true, title: true },
      });
      if (!list) {
        throw AppError.notFound();
      }
      const last = await tx.card.findFirst({
        where: { listId },
        orderBy: [{ position: 'desc' }, { id: 'desc' }],
        select: { position: true },
      });
      const row = await tx.card.create({
        data: {
          ...(input.id !== undefined && { id: input.id }),
          boardId: access.boardId,
          listId,
          title: input.title,
          position: generateKeyAfter(last?.position ?? null),
          createdById: ctx.actorId,
        },
        select: CARD_SELECT,
      });
      return { row, list };
    });

    const card = toCardSummary(row);
    this.events.emit(DOMAIN_EVENTS.CARD_CREATED, {
      ...baseEvent(ctx, access),
      card,
      list: toListRef(list),
    });
    return card;
  }

  async get(userId: string, cardId: string): Promise<CardDetailDto> {
    const access = await this.access.forCard(userId, cardId);
    this.access.assert(access, 'board:read');
    const row = await this.prisma.card.findUnique({
      where: { id: cardId },
      select: CARD_DETAIL_SELECT,
    });
    if (!row) {
      throw AppError.notFound();
    }
    return toCardDetailDto(row);
  }

  /**
   * Only fields that really change are written and reported in `changes`; nothing changed means
   * no write and no event. `completed` toggles `completedAt`; changing `dueAt` re-arms the
   * due-soon reminder (`dueReminderSentAt = null`).
   */
  async update(
    ctx: MutationContext,
    cardId: string,
    input: UpdateCardInput,
  ): Promise<CardDetailDto> {
    const access = await this.access.forCard(ctx.actorId, cardId);
    this.access.assert(access, 'card:write');

    const { row, changes } = await this.prisma.$transaction(async (tx) => {
      const current = await tx.card.findUnique({
        where: { id: cardId },
        select: CARD_DETAIL_SELECT,
      });
      if (!current) {
        throw AppError.notFound();
      }
      const changes: FieldChange[] = [];
      const data: {
        title?: string;
        description?: string | null;
        dueAt?: Date | null;
        dueReminderSentAt?: null;
        completedAt?: Date | null;
      } = {};

      if (input.title !== undefined && input.title !== current.title) {
        changes.push({ field: 'title', from: current.title, to: input.title });
        data.title = input.title;
      }
      if (input.description !== undefined && input.description !== current.description) {
        changes.push({ field: 'description', from: current.description, to: input.description });
        data.description = input.description;
      }
      if (input.dueAt !== undefined) {
        const next = input.dueAt === null ? null : new Date(input.dueAt);
        if ((next?.getTime() ?? null) !== (current.dueAt?.getTime() ?? null)) {
          changes.push({
            field: 'dueAt',
            from: current.dueAt?.toISOString() ?? null,
            to: next?.toISOString() ?? null,
          });
          data.dueAt = next;
          data.dueReminderSentAt = null;
        }
      }
      if (input.completed !== undefined) {
        const wasCompleted = current.completedAt !== null;
        if (input.completed !== wasCompleted) {
          changes.push({ field: 'completed', from: wasCompleted, to: input.completed });
          data.completedAt = input.completed ? new Date() : null;
        }
      }
      if (changes.length === 0) {
        return { row: current, changes };
      }
      const updated = await tx.card.update({
        where: { id: cardId },
        data,
        select: CARD_DETAIL_SELECT,
      });
      return { row: updated, changes };
    });

    if (changes.length > 0) {
      const descriptionChanged = changes.some((change) => change.field === 'description');
      this.events.emit(DOMAIN_EVENTS.CARD_UPDATED, {
        ...baseEvent(ctx, access),
        card: toCardSummary(row),
        changes,
        ...(descriptionChanged && { description: row.description }),
      });
    }
    return toCardDetailDto(row);
  }

  /**
   * Position algorithm of spec 5.5: target = cards of the destination list without the moved one,
   * ordered by `(position, id)`; new key between `afterCardId` and its next sibling; only the
   * moved row is written. Order of failures: 404 -> 403 -> 422 LIST_BOARD_MISMATCH -> 409
   * POSITION_CONFLICT.
   *
   * Concurrency: two moves into the same gap may compute the same key. That is harmless by
   * design: ties are broken by id and `computeMovePosition` skips duplicates, so no retry or lock
   * is needed. A move that leaves list and key unchanged writes nothing and emits nothing.
   */
  async move(ctx: MutationContext, cardId: string, input: MoveCardInput): Promise<CardSummaryDto> {
    const access = await this.access.forCard(ctx.actorId, cardId);
    this.access.assert(access, 'card:write');

    const { row, fromList, toList, moved } = await this.prisma.$transaction(async (tx) => {
      const current = await tx.card.findUnique({
        where: { id: cardId },
        select: { ...CARD_SELECT, list: { select: { id: true, title: true } } },
      });
      if (!current) {
        throw AppError.notFound();
      }
      const target = await tx.list.findUnique({
        where: { id: input.listId },
        select: { id: true, title: true, boardId: true },
      });
      // A missing list and a list of another board answer the same, so nothing leaks.
      if (!target || target.boardId !== current.boardId) {
        throw new AppError(
          ErrorCode.LIST_BOARD_MISMATCH,
          'The target list does not belong to the board of the card',
        );
      }
      const siblings = await tx.card.findMany({
        where: { listId: target.id, id: { not: cardId } },
        select: { id: true, position: true },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      });
      const position = computeMovePosition(siblings, cardId, input.afterCardId);
      if (position === null) {
        throw new AppError(
          ErrorCode.POSITION_CONFLICT,
          'afterCardId is not a card of the target list',
        );
      }
      const fromList = toListRef(current.list);
      const toList = toListRef(target);
      if (current.listId === target.id && current.position === position) {
        return { row: current, fromList, toList, moved: false };
      }
      const updated = await tx.card.update({
        where: { id: cardId },
        data: { listId: target.id, position },
        select: CARD_SELECT,
      });
      return { row: updated, fromList, toList, moved: true };
    });

    const card = toCardSummary(row);
    if (moved) {
      this.events.emit(DOMAIN_EVENTS.CARD_MOVED, {
        ...baseEvent(ctx, access),
        card,
        fromListId: fromList.id,
        fromList,
        toList,
      });
    }
    return card;
  }

  /** OWNER/ADMIN, or the MEMBER who created the card (🟡 `card:delete`). */
  async remove(ctx: MutationContext, cardId: string): Promise<void> {
    const access = await this.access.forCard(ctx.actorId, cardId);
    this.access.assertWithOwnership(
      access,
      'card:delete',
      access.createdById !== null && access.createdById === ctx.actorId,
    );

    const snapshot = await this.prisma.$transaction(async (tx) => {
      const card = await tx.card.findUnique({
        where: { id: cardId },
        select: { id: true, title: true, listId: true },
      });
      if (!card) {
        throw AppError.notFound();
      }
      const attachments = await tx.attachment.findMany({
        where: { cardId },
        select: { publicId: true, resourceType: true },
      });
      await tx.card.delete({ where: { id: cardId } });
      return { card, attachments: attachments.map(toAttachmentRef) };
    });

    this.events.emit(DOMAIN_EVENTS.CARD_DELETED, { ...baseEvent(ctx, access), ...snapshot });
  }
}
