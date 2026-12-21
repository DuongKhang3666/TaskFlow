import {
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import { horizontalListSortingStrategy, SortableContext } from '@dnd-kit/sortable';
import type { BoardDetailDto, CardSummaryDto } from '@taskflow/shared';
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useT } from '../../../i18n/I18nProvider';
import { prefersReducedMotion } from '../../../lib/motion';
import { CardDragPreview } from '../../cards/CardItem';
import { moveCard as moveCardInCache, moveList as moveListInCache } from '../board-cache';
import { applyCardOrder, applyListOrder, type BoardView, idsByList } from '../board-view';
import { ListColumn, ListDragPreview } from '../ListColumn';
import { BoardMotion } from '../motion/BoardMotion';
import type { BoardActions, BoardLookups, BoardPermissions } from '../types';
import { boardAnnouncements, boardScreenReaderInstructions } from './announcements';
import { computeAfterId, findContainer, moveToContainer, reorderWithin } from './compute-after-id';
import { boardCollisionDetection, dragData, useBoardSensors } from './sensors';

type CardOrder = Readonly<Record<string, readonly string[]>>;

interface DragState {
  active: { id: string; type: 'card' | 'list' } | null;
  /** Card ids per list while a card is dragged (cross-list moves happen here, not in the cache). */
  cardOrder: CardOrder | null;
  listOrder: readonly string[] | null;
  /** Where the dragged item started: `{ container, afterId }` to detect no-op drops. */
  origin: { listId: string; afterId: string | null } | null;
  /**
   * After a drop the preview stays on screen until the cache shows the optimistic result, i.e.
   * until `data` is no longer this object (the cache update lands a tick later: no flicker).
   */
  heldData: BoardDetailDto | null;
}

const IDLE: DragState = {
  active: null,
  cardOrder: null,
  listOrder: null,
  origin: null,
  heldData: null,
};

export interface DndBoardProps {
  data: BoardDetailDto;
  view: BoardView;
  lookups: BoardLookups;
  permissions: BoardPermissions;
  actions: BoardActions;
  moveCard: (cardId: string, listId: string, afterCardId: string | null) => void;
  moveList: (listId: string, afterListId: string | null) => void;
  /**
   * Board filter active: the matching cards per list. Cards cannot be dragged then (the hidden
   * neighbours would make `afterCardId` wrong, US-SEARCH-01 AC3); lists still can.
   */
  visibleCards: Readonly<Record<string, CardSummaryDto[]>> | null;
  /** The scroll area around the lists (the board motion measures inside it). */
  rootRef: RefObject<HTMLElement | null>;
  /** Opens the "add a card" form of a list (header button, `n` key). */
  addCardRequest: { listId: string; count: number } | null;
  /** Rendered after the last list (the "add a list" form). */
  trailing?: ReactNode;
}

const asId = (id: UniqueIdentifier) => String(id);

/**
 * Drag and drop of lists (horizontal) and cards (within and across lists) with dnd-kit
 * (US-BOARD-02 AC2, US-BOARD-04). On drop it computes `afterCardId` / `afterListId` from the new
 * neighbours and hands them to the optimistic move mutations; positions are never sent.
 */
export function DndBoard({
  data,
  view,
  lookups,
  permissions,
  actions,
  moveCard,
  moveList,
  visibleCards,
  rootRef,
  addCardRequest,
  trailing,
}: DndBoardProps) {
  const t = useT();
  const sensors = useBoardSensors();
  const [drag, setDrag] = useState<DragState>(IDLE);

  // Anti-oscillation (dnd-kit multiple-containers recipe): right after a card jumps to another
  // list the DOM has not caught up yet and collisions can flip back and forth between lists.
  const lastOverId = useRef<UniqueIdentifier | null>(null);
  const recentlyMovedToNewContainer = useRef(false);
  const collisionDetection = useCallback<CollisionDetection>((args) => {
    const hits = boardCollisionDetection(args);
    if (dragData(args.active)?.type !== 'card') {
      return hits;
    }
    const first = hits[0];
    if (first) {
      lastOverId.current = first.id;
      return hits;
    }
    if (recentlyMovedToNewContainer.current) {
      lastOverId.current = args.active.id;
    }
    return lastOverId.current !== null ? [{ id: lastOverId.current }] : [];
  }, []);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      recentlyMovedToNewContainer.current = false;
    });
    return () => cancelAnimationFrame(frame);
  }, [drag.cardOrder]);

  const previewOn = drag.active !== null || (drag.heldData !== null && drag.heldData === data);
  const lists = useMemo(
    () => (previewOn && drag.listOrder ? applyListOrder(view.lists, drag.listOrder) : view.lists),
    [previewOn, drag.listOrder, view.lists],
  );
  const cardsByList = useMemo(
    () =>
      visibleCards ??
      (previewOn && drag.cardOrder ? applyCardOrder(view, drag.cardOrder) : view.cardsByList),
    [visibleCards, previewOn, drag.cardOrder, view],
  );
  const canDragCards = permissions.canWriteCard && visibleCards === null;
  const listIds = useMemo(() => lists.map((list) => list.id), [lists]);

  const accessibility = useMemo(() => {
    const titles = new Map(view.lists.map((list) => [list.id, list.title]));
    return {
      announcements: boardAnnouncements(t, (listId) => titles.get(listId) ?? ''),
      screenReaderInstructions: boardScreenReaderInstructions(t),
    };
  }, [t, view.lists]);

  const onDragStart = ({ active }: DragStartEvent) => {
    lastOverId.current = null;
    recentlyMovedToNewContainer.current = false;
    const info = dragData(active);
    const id = asId(active.id);
    if (!info) {
      return;
    }
    if (info.type === 'card') {
      if (visibleCards !== null) {
        return; // filtered: card handles are disabled, this is only a safety net
      }
      const cardOrder = idsByList(view);
      setDrag({
        ...IDLE,
        active: { id, type: 'card' },
        cardOrder,
        origin: { listId: info.listId, afterId: computeAfterId(cardOrder[info.listId] ?? [], id) },
      });
    } else {
      const listOrder = view.lists.map((list) => list.id);
      setDrag({
        ...IDLE,
        active: { id, type: 'list' },
        listOrder,
        origin: { listId: id, afterId: computeAfterId(listOrder, id) },
      });
    }
  };

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || dragData(active)?.type !== 'card') {
      return;
    }
    const overInfo = dragData(over);
    const translated = active.rect.current.translated;
    const placeAfter =
      overInfo?.type === 'card' &&
      translated !== null &&
      translated.top + translated.height / 2 > over.rect.top + over.rect.height / 2;
    const order = drag.cardOrder;
    if (order && findContainer(order, asId(active.id)) !== findContainer(order, asId(over.id))) {
      recentlyMovedToNewContainer.current = true;
    }
    // Functional update: several drag-over events can fire before the next render.
    setDrag((current) => {
      if (!current.cardOrder) {
        return current;
      }
      const next = moveToContainer(current.cardOrder, asId(active.id), asId(over.id), placeAfter);
      return next === current.cardOrder ? current : { ...current, cardOrder: next };
    });
  };

  const dropCard = (activeId: string, overId: string | null) => {
    const { cardOrder, origin } = drag;
    const container = cardOrder ? findContainer(cardOrder, activeId) : null;
    if (!cardOrder || !origin || container === null || overId === null) {
      setDrag(IDLE);
      return;
    }
    let ids = cardOrder[container] ?? [];
    if (overId !== activeId && ids.includes(overId)) {
      ids = reorderWithin(ids, activeId, overId);
    }
    const afterCardId = computeAfterId(ids, activeId);
    const changed = container !== origin.listId || afterCardId !== origin.afterId;
    const willApply = changed && moveCardInCache(data, activeId, container, afterCardId) !== null;
    setDrag({
      ...IDLE,
      cardOrder: { ...cardOrder, [container]: ids },
      heldData: willApply ? data : null,
    });
    if (changed) {
      moveCard(activeId, container, afterCardId);
    }
  };

  const dropList = (activeId: string, overId: string | null) => {
    const { listOrder, origin } = drag;
    if (!listOrder || !origin || overId === null) {
      setDrag(IDLE);
      return;
    }
    const ids = overId === activeId ? listOrder : reorderWithin(listOrder, activeId, overId);
    const afterListId = computeAfterId(ids, activeId);
    const changed = afterListId !== origin.afterId;
    const willApply = changed && moveListInCache(data, activeId, afterListId) !== null;
    setDrag({ ...IDLE, listOrder: ids, heldData: willApply ? data : null });
    if (changed) {
      moveList(activeId, afterListId);
    }
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const overId = over ? asId(over.id) : null;
    if (drag.active?.type === 'card') {
      dropCard(asId(active.id), overId);
    } else if (drag.active?.type === 'list') {
      dropList(asId(active.id), overId);
    } else {
      setDrag(IDLE);
    }
  };

  const activeCard =
    drag.active?.type === 'card' ? (view.cardById.get(drag.active.id) ?? null) : null;
  const activeList =
    drag.active?.type === 'list'
      ? (view.lists.find((list) => list.id === drag.active?.id) ?? null)
      : null;

  /** The list a dragged card is over right now. */
  const targetListId =
    drag.active?.type === 'card' && drag.cardOrder
      ? findContainer(drag.cardOrder, drag.active.id)
      : null;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDrag(IDLE)}
      accessibility={accessibility}
    >
      <BoardMotion data={data} paused={previewOn} rootRef={rootRef}>
        <SortableContext items={listIds} strategy={horizontalListSortingStrategy}>
          {lists.map((list) => (
            <ListColumn
              key={list.id}
              list={list}
              cards={cardsByList[list.id] ?? []}
              totalCards={
                visibleCards
                  ? (view.cardsByList[list.id]?.length ?? 0)
                  : (cardsByList[list.id]?.length ?? 0)
              }
              canDragCards={canDragCards}
              isDropTarget={list.id === targetListId}
              addCardSignal={addCardRequest?.listId === list.id ? addCardRequest.count : 0}
              lookups={lookups}
              permissions={permissions}
              actions={actions}
            />
          ))}
        </SortableContext>
      </BoardMotion>
      {trailing}
      <DragOverlay dropAnimation={prefersReducedMotion() ? null : undefined}>
        {activeCard ? (
          <div data-tone={view.lists.find((list) => list.id === targetListId)?.color}>
            <CardDragPreview card={activeCard} lookups={lookups} />
          </div>
        ) : null}
        {activeList ? (
          <ListDragPreview list={activeList} cards={view.cardsByList[activeList.id] ?? []} />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
