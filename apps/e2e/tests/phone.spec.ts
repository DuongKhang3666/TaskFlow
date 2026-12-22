import type { Page } from '@playwright/test';
import { makeBoard } from '../support/api';
import { openBoard, openCard } from '../support/board';
import { expect, test } from '../support/test';

/** English labels are the longer ones: nothing may push a phone screen sideways. */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

/** The elements sticking out to the right of the page, if the page scrolls sideways. */
function overflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = window.innerWidth;
    const root = document.documentElement;
    const found: string[] = [];
    // A dialog scrolls inside itself, so it is measured on its own.
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
    const scrollers = dialog
      ? Array.from(dialog.querySelectorAll('*')).filter(
          (element) => getComputedStyle(element).overflowY === 'auto',
        )
      : [];
    for (const element of [root, ...scrollers]) {
      if (element.scrollWidth > element.clientWidth + 1) {
        found.push(`${element.tagName} ${element.className}: ${element.scrollWidth}px`);
      }
    }
    if (root.clientWidth > 390 || width > 390) {
      found.push(`layout viewport grew to ${Math.max(width, root.clientWidth)}px`);
    }
    return found;
  });
}

test('sign in and register fit 390 px', async ({ page }) => {
  for (const path of ['/login', '/register']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await overflow(page), path).toEqual([]);
  }
});

test('the signed-in pages, the board and a card fit 390 px', async ({ signUp }) => {
  const { page, api } = await signUp('Phuong Phone With A Rather Long Name');
  const board = await makeBoard(api, { 'Waiting for review': ['Alpha'], Doing: [] });
  const paths = [
    '/w',
    `/w/${board.workspaceId}`,
    `/w/${board.workspaceId}/settings`,
    `/w/${board.workspaceId}/search`,
    '/account',
    '/invitations',
  ];
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    expect.soft(await overflow(page), path).toEqual([]);
  }

  await openBoard(page, board.boardId);
  expect.soft(await overflow(page), 'board').toEqual([]);
  await openCard(page, 'Alpha');
  await expect(page.getByText('No comments yet.')).toBeVisible();
  expect.soft(await overflow(page), 'card').toEqual([]);
});
