/**
 * Keyboard focus after a card/list is deleted: it must not fall back to `<body>`. The target is
 * picked BEFORE the optimistic removal (neighbours are known then) and focused after the confirm
 * dialog closed (the dialog restores focus to its opener, which is being removed).
 *
 * DOM hooks: `data-card-id` / `data-card-handle` on cards, `data-list-id` / `data-list-handle` /
 * `data-add-card` on lists, `data-board-canvas` (tabIndex -1) on the lists area.
 *
 * Ids go into attribute selectors through `CSS.escape`: the card id of the modal comes from the
 * URL, and an unescaped quote or bracket would make `querySelector` throw.
 */

/** `[data-<name>="<id>"]` with the id escaped. */
function byData(name: 'card-id' | 'list-id', id: string): string {
  return `[data-${name}="${CSS.escape(id)}"]`;
}

function canvas(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-board-canvas]');
}

function focusLater(target: HTMLElement | null): void {
  if (!target) {
    return;
  }
  requestAnimationFrame(() => {
    setTimeout(() => {
      if (target.isConnected) {
        target.focus();
      }
    }, 0);
  });
}

function sibling(element: Element, selector: string): HTMLElement | null {
  for (const candidate of [element.nextElementSibling, element.previousElementSibling]) {
    if (candidate instanceof HTMLElement && candidate.matches(selector)) {
      return candidate;
    }
  }
  return null;
}

/** Next (else previous) card's drag handle, else the list's "Add a card" button, else the canvas. */
export function focusAfterCardRemoval(cardId: string): void {
  const item = document.querySelector(byData('card-id', cardId));
  const neighbour = item ? sibling(item, '[data-card-id]') : null;
  const target =
    neighbour?.querySelector<HTMLElement>('[data-card-handle]') ??
    item?.closest('[data-list-id]')?.querySelector<HTMLElement>('[data-add-card]') ??
    canvas();
  focusLater(target);
}

/** Next (else previous) list's drag handle, else the canvas. */
export function focusAfterListRemoval(listId: string): void {
  const column = document.querySelector(byData('list-id', listId));
  const neighbour = column ? sibling(column, '[data-list-id]') : null;
  focusLater(neighbour?.querySelector<HTMLElement>('[data-list-handle]') ?? canvas());
}

/** After the card modal closed: back to the card's open button (if the card is still shown). */
export function focusCardOpener(cardId: string): void {
  focusLater(
    document.querySelector<HTMLElement>(`${byData('card-id', cardId)} [data-card-open]`) ??
      canvas(),
  );
}
