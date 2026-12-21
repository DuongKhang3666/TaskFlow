import { Injectable } from '@nestjs/common';
import {
  type ChecklistItemDto,
  compareByPosition,
  type CreateChecklistItemInput,
  ErrorCode,
  generateKeyAfter,
  LIMITS,
  type MoveChecklistItemInput,
  type UpdateChecklistItemInput,
} from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import type { AccessContext } from '../access/access.types';
import { computeMovePosition } from '../boards/move-position';
import {
  CHECKLIST_ITEM_SELECT,
  type ChecklistItemRow,
  toChecklistItemDto,
} from '../cards/card.mappers';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import { DOMAIN_EVENTS } from '../events/domain-events';
import { baseEvent, DomainEvents } from '../events/domain-events.service';
import { PrismaService, type PrismaTx } from '../prisma/prisma.service';

/** Result of one write: the item it is about and the whole checklist, or `null` for a no-op. */
interface ChecklistChange {
  item: ChecklistItemRow;
  items: ChecklistItemRow[] | null;
}

function findItem(items: readonly ChecklistItemRow[], itemId: string): ChecklistItemRow {
  const item = items.find((candidate) => candidate.id === itemId);
  if (!item) {
    throw AppError.notFound();
  }
  return item;
}

function replaceItem(items: readonly ChecklistItemRow[], next: ChecklistItemRow) {
  return items.map((item) => (item.id === next.id ? next : item));
}

/**
 * Checklist of a card (US-CARD-06, spec 8.6). Every route needs `card:write`. A write that changes
 * something emits `checklist.changed` with the whole ordered checklist (ADR-27) after the commit;
 * `cards.updated_at` is never touched and no activity or notification follows.
 */
@Injectable()
export class ChecklistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: DomainEvents,
  ) {}

  /**
   * Appended after the last item. `409 CHECKLIST_FULL` at `LIMITS.checklistItems`; a client `id`
   * that already exists fails with Prisma `P2002` (`409 ID_ALREADY_EXISTS`).
   */
  async create(
    ctx: MutationContext,
    cardId: string,
    input: CreateChecklistItemInput,
  ): Promise<ChecklistItemDto> {
    const access = await this.access.forCard(ctx.actorId, cardId);
    this.access.assert(access, 'card:write');

    return this.write(ctx, access, access.cardId, async (tx, items, lockedCardId) => {
      if (items.length >= LIMITS.checklistItems) {
        throw new AppError(
          ErrorCode.CHECKLIST_FULL,
          `A card holds at most ${LIMITS.checklistItems} checklist items`,
        );
      }
      const item = await tx.checklistItem.create({
        data: {
          ...(input.id !== undefined && { id: input.id }),
          cardId: lockedCardId,
          title: input.title,
          position: generateKeyAfter(items.at(-1)?.position ?? null),
        },
        select: CHECKLIST_ITEM_SELECT,
      });
      return { item, items: [...items, item] };
    });
  }

  /** Only fields that really change are written; nothing changed means no write and no event. */
  async update(
    ctx: MutationContext,
    itemId: string,
    input: UpdateChecklistItemInput,
  ): Promise<ChecklistItemDto> {
    const access = await this.access.forChecklistItem(ctx.actorId, itemId);
    this.access.assert(access, 'card:write');

    return this.write(ctx, access, access.cardId, async (tx, items) => {
      const current = findItem(items, access.itemId);
      const data = {
        ...(input.title !== undefined && input.title !== current.title && { title: input.title }),
        ...(input.done !== undefined && input.done !== current.done && { done: input.done }),
      };
      if (Object.keys(data).length === 0) {
        return { item: current, items: null };
      }
      const item = await tx.checklistItem.update({
        where: { id: current.id },
        data,
        select: CHECKLIST_ITEM_SELECT,
      });
      return { item, items: replaceItem(items, item) };
    });
  }

  /**
   * `afterItemId = null` moves to the top; only the moved row is written. An item that is not of
   * this card (or the moved item itself) is `409 POSITION_CONFLICT`. Dropping an item where it
   * already is changes nothing.
   */
  async move(
    ctx: MutationContext,
    itemId: string,
    input: MoveChecklistItemInput,
  ): Promise<ChecklistItemDto> {
    const access = await this.access.forChecklistItem(ctx.actorId, itemId);
    this.access.assert(access, 'card:write');

    return this.write(ctx, access, access.cardId, async (tx, items) => {
      const current = findItem(items, access.itemId);
      const previous = items[items.indexOf(current) - 1];
      if (input.afterItemId === (previous?.id ?? null)) {
        return { item: current, items: null };
      }
      const position = computeMovePosition(items, current.id, input.afterItemId);
      if (position === null) {
        throw new AppError(ErrorCode.POSITION_CONFLICT, 'afterItemId is not an item of this card');
      }
      const item = await tx.checklistItem.update({
        where: { id: current.id },
        data: { position },
        select: CHECKLIST_ITEM_SELECT,
      });
      return { item, items: replaceItem(items, item).sort(compareByPosition) };
    });
  }

  async remove(ctx: MutationContext, itemId: string): Promise<void> {
    const access = await this.access.forChecklistItem(ctx.actorId, itemId);
    this.access.assert(access, 'card:write');

    await this.write(ctx, access, access.cardId, async (tx, items) => {
      const item = findItem(items, access.itemId);
      await tx.checklistItem.delete({ where: { id: item.id } });
      return { item, items: items.filter((candidate) => candidate.id !== item.id) };
    });
  }

  /**
   * Runs `change` with the card row locked (`FOR NO KEY UPDATE`: new comments
   * and other rows that only reference the card do not wait) and the checklist read after the lock.
   * Writes on one card are therefore serialised: the item limit and the positions hold under
   * concurrency and every emitted snapshot is a committed state. Emits after the commit.
   */
  private async write(
    ctx: MutationContext,
    scope: AccessContext,
    cardId: string,
    change: (
      tx: PrismaTx,
      items: ChecklistItemRow[],
      lockedCardId: string,
    ) => Promise<ChecklistChange>,
  ): Promise<ChecklistItemDto> {
    const result = await this.prisma.$transaction(async (tx) => {
      const [card] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM cards WHERE id = ${cardId}::uuid FOR NO KEY UPDATE`;
      if (!card) {
        throw AppError.notFound();
      }
      const items = await tx.checklistItem.findMany({
        where: { cardId: card.id },
        select: CHECKLIST_ITEM_SELECT,
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      });
      return { cardId: card.id, ...(await change(tx, items, card.id)) };
    });

    if (result.items) {
      this.events.emit(DOMAIN_EVENTS.CHECKLIST_CHANGED, {
        ...baseEvent(ctx, scope),
        cardId: result.cardId,
        items: result.items.map(toChecklistItemDto),
      });
    }
    return toChecklistItemDto(result.item);
  }
}
