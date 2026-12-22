import {
  type CollisionDetection,
  closestCenter,
  type KeyboardCoordinateGetter,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';

/** `data` attached to every draggable/droppable of the board. */
export type DragData =
  { type: 'list'; listId: string; title: string } | { type: 'card'; listId: string; title: string };

export function dragData(value: { data: { current?: Record<string, unknown> } }): DragData | null {
  const data = value.data.current as DragData | undefined;
  return data?.type === 'list' || data?.type === 'card' ? data : null;
}

/**
 * Arrow keys jump to the closest sortable in that direction. While a list is dragged only the other
 * lists count: its own cards are a few pixels off its corner and would swallow the first key press.
 */
const boardKeyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  const { context } = args;
  if (!context.active || dragData(context.active)?.type !== 'list') {
    return sortableKeyboardCoordinates(event, args);
  }
  const droppableRects = new Map(context.droppableRects);
  for (const container of context.droppableContainers.getEnabled()) {
    if (dragData(container)?.type !== 'list') {
      droppableRects.delete(container.id); // the getter skips containers without a rect
    }
  }
  return sortableKeyboardCoordinates(event, { ...args, context: { ...context, droppableRects } });
};

/** Spread on controls inside a draggable (menu, buttons, inputs): pressing them never drags. */
export const NO_DRAG = { 'data-no-drag': '' } as const;

function isNoDragTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-no-drag]') !== null;
}

/**
 * Mouse/pen only: touch is handled by `TouchSensor` with a 200 ms press delay (US-BOARD-04 AC6),
 * so a finger can still scroll the board horizontally without starting a drag.
 */
class MousePenSensor extends PointerSensor {
  static override activators: typeof PointerSensor.activators = [
    {
      eventName: 'onPointerDown',
      handler: ({ nativeEvent: event }, { onActivation }) => {
        if (!event.isPrimary || event.button !== 0 || event.pointerType === 'touch') {
          return false;
        }
        if (isNoDragTarget(event.target)) {
          return false;
        }
        onActivation?.({ event });
        return true;
      },
    },
  ];
}

class PressTouchSensor extends TouchSensor {
  static override activators: typeof TouchSensor.activators = [
    {
      eventName: 'onTouchStart',
      handler: ({ nativeEvent: event }, { onActivation }) => {
        if (event.touches.length > 1 || isNoDragTarget(event.target)) {
          return false;
        }
        onActivation?.({ event });
        return true;
      },
    },
  ];
}

/**
 * Pointer (5 px to start, so clicks still work), touch (200 ms hold) and keyboard sensors for any
 * sortable. The plain `PointerSensor` must not be used: it also takes touches, which the browser
 * then cancels to scroll the page.
 */
export function useSortableSensors(
  coordinateGetter: KeyboardCoordinateGetter = sortableKeyboardCoordinates,
) {
  return useSensors(
    useSensor(MousePenSensor, { activationConstraint: { distance: 5 } }),
    useSensor(PressTouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter }),
  );
}

export function useBoardSensors() {
  return useSortableSensors(boardKeyboardCoordinates);
}

/**
 * Lists collide only with lists. Cards prefer the card under the pointer, else the list under the
 * pointer (then the closest card inside it, or the list itself when it is empty). Keyboard drags
 * have no pointer and fall back to rectangle intersection.
 */
export const boardCollisionDetection: CollisionDetection = (args) => {
  const activeType = (args.active.data.current as DragData | undefined)?.type;
  const ofType = (type: DragData['type']) =>
    args.droppableContainers.filter(
      (container) => (container.data.current as DragData | undefined)?.type === type,
    );

  if (activeType === 'list') {
    return closestCenter({ ...args, droppableContainers: ofType('list') });
  }

  const pointerHits = pointerWithin(args);
  const hits = pointerHits.length > 0 ? pointerHits : rectIntersection(args);
  const typeOf = (id: string | number) =>
    (
      args.droppableContainers.find((container) => container.id === id)?.data.current as
        DragData | undefined
    )?.type;

  // The active card itself counts: hovering its own placeholder means "stay here".
  const cardHit = hits.find((hit) => typeOf(hit.id) === 'card');
  if (cardHit) {
    return [cardHit];
  }
  const listHit = hits.find((hit) => typeOf(hit.id) === 'list');
  if (!listHit) {
    return [];
  }
  const cardsInList = ofType('card').filter(
    (container) => (container.data.current as DragData | undefined)?.listId === listHit.id,
  );
  if (cardsInList.length === 0) {
    return [listHit];
  }
  return closestCenter({ ...args, droppableContainers: cardsInList });
};
