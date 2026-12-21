import { flushSync } from 'react-dom';
import { prefersReducedMotion } from '../../../lib/motion';
import { type BoardLayout, type Box, type PlacedCard, planCards, planLists } from './flip';

/**
 * Plays the board FLIP with the Web Animations API on `transform` / `opacity` only. The elements
 * are found by the board's `data-list-id` / `data-card-id` hooks, so no list or card component
 * takes part (their memoisation is untouched) and React never sees an animation style.
 */
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const MOVE: KeyframeAnimationOptions = { duration: 280, easing: EASE };
const ENTER: KeyframeAnimationOptions = { duration: 200, easing: EASE };
const EXIT: KeyframeAnimationOptions = { duration: 160, easing: 'ease-in', fill: 'forwards' };

interface MeasuredBoard extends BoardLayout {
  elements: ReadonlyMap<string, HTMLElement>;
}

function boxOf(element: Element): Box {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
}

/** Reads every box in one go (one layout, no writes in between). */
export function measureBoard(root: HTMLElement): MeasuredBoard {
  const elements = new Map<string, HTMLElement>();
  const lists = new Map<string, Box>();
  const cards = new Map<string, PlacedCard>();
  for (const column of root.querySelectorAll<HTMLElement>('[data-list-id]')) {
    const listId = column.dataset.listId ?? '';
    elements.set(listId, column);
    lists.set(listId, boxOf(column));
    for (const item of column.querySelectorAll<HTMLElement>('[data-card-id]')) {
      const cardId = item.dataset.cardId ?? '';
      elements.set(cardId, item);
      cards.set(cardId, { listId, box: boxOf(item) });
    }
  }
  return { lists, cards, elements };
}

/** Undo functions of everything that is playing. */
const running = new Set<() => void>();

export function cancelLayoutAnimations(): void {
  for (const cancel of [...running]) {
    cancel();
  }
}

function play(
  element: HTMLElement,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions,
  onDone?: () => void,
): void {
  const animation = element.animate(keyframes, options);
  const finish = () => {
    if (running.delete(cancel)) {
      onDone?.();
    }
  };
  const cancel = () => {
    finish();
    animation.cancel();
  };
  running.add(cancel);
  animation.onfinish = finish;
}

const HOOKS = ['id', 'data-list-id', 'data-card-id', 'data-card-handle', 'data-list-handle'];

/**
 * A lifeless copy above the board: lists clip their cards, and a removed element has no place in
 * the document any more. `tone` keeps the list color, which normally comes from an ancestor.
 */
function createGhost(source: HTMLElement, box: Box, tone: string | undefined): HTMLElement {
  const ghost = document.createElement('div');
  ghost.inert = true;
  ghost.setAttribute('aria-hidden', 'true');
  if (tone) {
    ghost.dataset.tone = tone;
  }
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
    zIndex: '20',
    listStyle: 'none',
    pointerEvents: 'none',
  });
  const copy = source.cloneNode(true) as HTMLElement;
  for (const node of [copy, ...copy.querySelectorAll('*')]) {
    HOOKS.forEach((name) => node.removeAttribute(name));
  }
  Object.assign(copy.style, { transform: 'none', transition: 'none', maxWidth: 'none' });
  ghost.append(copy);
  document.body.append(ghost);
  return ghost;
}

const slideFrom = ({ x, y }: { x: number; y: number }): Keyframe[] => [
  { transform: `translate(${x}px, ${y}px)` },
  { transform: 'none' },
];
const FADE_IN: Keyframe[] = [{ opacity: 0, transform: 'scale(0.96)' }, {}];
const FADE_OUT: Keyframe[] = [{}, { opacity: 0, transform: 'scale(0.96)' }];

/** Animates from the layout measured before a DOM change to the present one. */
export function playLayout(root: HTMLElement, first: MeasuredBoard): void {
  cancelLayoutAnimations(); // a running slide would falsify the new boxes
  const last = measureBoard(root);
  const viewport = boxOf(root);
  const toneOf = (listId: string) =>
    (last.elements.get(listId) ?? first.elements.get(listId))?.dataset.tone;

  const exit = (id: string, box: Box | undefined, listId: string) => {
    const element = first.elements.get(id);
    if (element && box) {
      const ghost = createGhost(element, box, toneOf(listId));
      play(ghost, FADE_OUT, EXIT, () => ghost.remove());
    }
  };

  for (const motion of planLists(first, last, viewport)) {
    const element = last.elements.get(motion.id);
    if (motion.kind === 'exit') {
      exit(motion.id, first.lists.get(motion.id), motion.id);
    } else if (element) {
      play(element, motion.kind === 'slide' ? slideFrom(motion.from) : FADE_IN, MOVE);
    }
  }
  for (const motion of planCards(first, last, viewport)) {
    if (motion.kind === 'exit') {
      const before = first.cards.get(motion.id);
      exit(motion.id, before?.box, before?.listId ?? '');
      continue;
    }
    const element = last.elements.get(motion.id);
    const placed = last.cards.get(motion.id);
    if (!element || !placed) {
      continue;
    }
    if (motion.kind === 'enter') {
      play(element, FADE_IN, ENTER);
    } else if (motion.kind === 'slide') {
      play(element, slideFrom(motion.from), MOVE);
    } else {
      const ghost = createGhost(element, placed.box, toneOf(placed.listId));
      play(element, [{ opacity: 0 }, { opacity: 0 }], MOVE);
      play(ghost, slideFrom(motion.from), MOVE, () => ghost.remove());
    }
  }
}

let boardRoot: HTMLElement | null = null;
let paused = false;

/** The board on screen, for changes that do not come through its props (see below). */
export function setBoardMotionRoot(root: HTMLElement | null, isPaused: boolean): void {
  boardRoot = root;
  paused = isPaused;
}

/** Runs a state update that changes the height of cards and lets their neighbours slide. */
export function animateLayoutChange(update: () => void): void {
  if (!boardRoot || paused || prefersReducedMotion()) {
    update();
    return;
  }
  const root = boardRoot;
  const first = measureBoard(root);
  flushSync(update);
  playLayout(root, first);
}
