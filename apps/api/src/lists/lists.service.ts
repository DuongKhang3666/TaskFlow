import { Injectable } from '@nestjs/common';
import {
  type CreateListInput,
  ErrorCode,
  generateKeyAfter,
  type ListDto,
  type MoveListInput,
  nextListColor,
  type UpdateListInput,
} from '@taskflow/shared';
import { computeMovePosition } from '../boards/move-position';
import { AccessService } from '../access/access.service';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import { DOMAIN_EVENTS, type FieldChange } from '../events/domain-events';
import { baseEvent, DomainEvents } from '../events/domain-events.service';
import { PrismaService } from '../prisma/prisma.service';
import { toAttachmentRef } from '../workspaces/workspace.mappers';
import { LIST_SELECT, toListDto, toListRef } from './list.mappers';

@Injectable()
export class ListsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: DomainEvents,
  ) {}

  /**
   * Always appended after the last list (US-BOARD-02 AC1). A client-supplied `id` that already
   * exists makes the insert fail with Prisma `P2002`, which the global filter answers as
   * `409 ID_ALREADY_EXISTS`; nothing is emitted because the exception skips the emit below.
   */
  async create(ctx: MutationContext, boardId: string, input: CreateListInput): Promise<ListDto> {
    const access = await this.access.forBoard(ctx.actorId, boardId);
    this.access.assert(access, 'list:write');

    const row = await this.prisma.$transaction(async (tx) => {
      const last = await tx.list.findFirst({
        where: { boardId },
        orderBy: [{ position: 'desc' }, { id: 'desc' }],
        select: { position: true, color: true },
      });
      return tx.list.create({
        data: {
          ...(input.id !== undefined && { id: input.id }),
          boardId,
          title: input.title,
          color: input.color ?? nextListColor(last?.color ?? null),
          position: generateKeyAfter(last?.position ?? null),
        },
        select: LIST_SELECT,
      });
    });

    const list = toListDto(row);
    this.events.emit(DOMAIN_EVENTS.LIST_CREATED, { ...baseEvent(ctx, access), list });
    return list;
  }

  async update(ctx: MutationContext, listId: string, input: UpdateListInput): Promise<ListDto> {
    const access = await this.access.forList(ctx.actorId, listId);
    this.access.assert(access, 'list:write');

    const { row, changes } = await this.prisma.$transaction(async (tx) => {
      const current = await tx.list.findUnique({ where: { id: listId }, select: LIST_SELECT });
      if (!current) {
        throw AppError.notFound();
      }
      const changes: FieldChange[] = [];
      if (input.title !== undefined && input.title !== current.title) {
        changes.push({ field: 'title', from: current.title, to: input.title });
      }
      if (input.color !== undefined && input.color !== current.color) {
        changes.push({ field: 'color', from: current.color, to: input.color });
      }
      if (changes.length === 0) {
        return { row: current, changes };
      }
      const updated = await tx.list.update({
        where: { id: listId },
        data: {
          ...(input.title !== current.title && { title: input.title }),
          ...(input.color !== current.color && { color: input.color }),
        },
        select: LIST_SELECT,
      });
      return { row: updated, changes };
    });

    const list = toListDto(row);
    if (changes.length > 0) {
      this.events.emit(DOMAIN_EVENTS.LIST_UPDATED, { ...baseEvent(ctx, access), list, changes });
    }
    return list;
  }

  /**
   * Position is computed from the lists of the board without the moved one; only the moved row is
   * written (spec 5.5). `afterListId` missing from the board (or equal to the moved list) is
   * `409 POSITION_CONFLICT`.
   */
  async move(ctx: MutationContext, listId: string, input: MoveListInput): Promise<ListDto> {
    const access = await this.access.forList(ctx.actorId, listId);
    this.access.assert(access, 'list:write');

    const { row, moved } = await this.prisma.$transaction(async (tx) => {
      const current = await tx.list.findUnique({ where: { id: listId }, select: LIST_SELECT });
      if (!current) {
        throw AppError.notFound();
      }
      const siblings = await tx.list.findMany({
        where: { boardId: current.boardId, id: { not: listId } },
        select: { id: true, position: true },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      });
      const position = computeMovePosition(siblings, listId, input.afterListId);
      if (position === null) {
        throw new AppError(ErrorCode.POSITION_CONFLICT, 'afterListId is not a list of this board');
      }
      if (position === current.position) {
        return { row: current, moved: false };
      }
      const updated = await tx.list.update({
        where: { id: listId },
        data: { position },
        select: LIST_SELECT,
      });
      return { row: updated, moved: true };
    });

    const list = toListDto(row);
    if (moved) {
      this.events.emit(DOMAIN_EVENTS.LIST_MOVED, { ...baseEvent(ctx, access), list });
    }
    return list;
  }

  /** Deletes the list with its cards (cascade); card ids and files are collected first. */
  async remove(ctx: MutationContext, listId: string): Promise<void> {
    const access = await this.access.forList(ctx.actorId, listId);
    this.access.assert(access, 'list:delete');

    const snapshot = await this.prisma.$transaction(async (tx) => {
      const list = await tx.list.findUnique({
        where: { id: listId },
        select: { id: true, title: true },
      });
      if (!list) {
        throw AppError.notFound();
      }
      const cards = await tx.card.findMany({ where: { listId }, select: { id: true } });
      const attachments = await tx.attachment.findMany({
        where: { card: { listId } },
        select: { publicId: true, resourceType: true },
      });
      await tx.list.delete({ where: { id: listId } });
      return {
        list: toListRef(list),
        cardIds: cards.map((card) => card.id),
        attachments: attachments.map(toAttachmentRef),
      };
    });

    this.events.emit(DOMAIN_EVENTS.LIST_DELETED, { ...baseEvent(ctx, access), ...snapshot });
  }
}
