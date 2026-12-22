import { expect, type Locator, type Page } from '@playwright/test';

export const column = (page: Page, title: string): Locator =>
  page.getByRole('region', { name: title, exact: true });

/** Card titles of a list, top to bottom. */
export async function expectCards(page: Page, list: string, titles: string[]): Promise<void> {
  await expect(cardTitles(page, list)).toHaveText(titles);
}

export const cardButton = (page: Page, title: string): Locator =>
  page.getByRole('button', { name: `Open card ${title}`, exact: true });

export const cardOf = (page: Page, title: string): Locator =>
  page.getByRole('listitem').filter({ has: cardButton(page, title) });

/** Board loaded and joined to its realtime room: changes of others will arrive from now on. */
export async function openBoard(page: Page, boardId: string): Promise<void> {
  await page.goto(`/b/${boardId}`);
  await expect(page.getByText('Live', { exact: true })).toBeAttached();
}

export async function openCard(page: Page, title: string): Promise<Locator> {
  await cardButton(page, title).click();
  const dialog = page.getByRole('dialog', { name: title });
  await expect(dialog.getByRole('heading', { name: 'Checklist' })).toBeVisible();
  return dialog;
}

/** Picks `source` up with the mouse and holds it over `target` until dnd-kit announces it. */
export async function holdOver(
  page: Page,
  source: Locator,
  target: Locator,
  announcement: string,
): Promise<void> {
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) {
    throw new Error('Nothing to drag: the element is not on screen.');
  }
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2, { steps: 3 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 });
  await expect(page.getByRole('status').filter({ hasText: announcement })).toBeAttached();
}

/** A whole drag with the mouse. */
export async function dragWithMouse(
  page: Page,
  source: Locator,
  target: Locator,
  announcement: string,
): Promise<void> {
  await holdOver(page, source, target, announcement);
  await page.mouse.up();
}

export const listTitles = (page: Page): Locator => page.getByRole('heading', { level: 2 });

export const cardTitles = (page: Page, list: string): Locator =>
  page
    .getByRole('list', { name: `Cards in list ${list}` })
    .getByRole('button', { name: /^Open card / });

/** Resolves once the server has stored a move. */
export function moveSaved(page: Page, kind: 'cards' | 'lists' = 'cards') {
  return page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new RegExp(`/api/v1/${kind}/[^/]+/move$`).test(response.url()) &&
      response.ok(),
  );
}
