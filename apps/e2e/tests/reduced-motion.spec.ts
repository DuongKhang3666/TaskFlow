import type { Page } from '@playwright/test';
import { makeBoard } from '../support/api';
import { cardOf, dragWithMouse, expectCards, openBoard, openCard } from '../support/board';
import { expect, test } from '../support/test';

declare global {
  interface Window {
    scriptedAnimations: number;
  }
}

/** Counts Web Animations API calls (card slides, the bell): CSS cannot switch those off. */
async function countScriptedAnimations(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.scriptedAnimations = 0;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      window.scriptedAnimations += 1;
      return animate.apply(this, args);
    };
  });
}

const scripted = (page: Page) => page.evaluate(() => window.scriptedAnimations);

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`motion with prefers-reduced-motion: ${reducedMotion}`, async ({ signUp }) => {
    const mover = await signUp('Remi Mover');
    const watcher = await signUp('Wren Watcher');
    const board = await makeBoard(mover.api, { Todo: ['Alpha'], Doing: ['Gamma'] });
    await mover.api.addMember(board.workspaceId, watcher.user);
    await mover.page.emulateMedia({ reducedMotion });
    await watcher.page.emulateMedia({ reducedMotion });
    await countScriptedAnimations(watcher.page);
    await openBoard(mover.page, board.boardId);
    await openBoard(watcher.page, board.boardId);

    await dragWithMouse(
      mover.page,
      cardOf(mover.page, 'Alpha'),
      cardOf(mover.page, 'Gamma'),
      'Card Alpha is over card Gamma in list Doing.',
    );
    await expectCards(watcher.page, 'Doing', ['Alpha', 'Gamma']);

    if (reducedMotion === 'reduce') {
      expect(await scripted(watcher.page)).toBe(0);
    } else {
      // The control: without the preference the slide really is scripted.
      await expect.poll(() => scripted(watcher.page)).toBeGreaterThan(0);
    }

    const dialog = await openCard(watcher.page, 'Alpha');
    const seconds = await dialog.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).animationDuration),
    );
    if (reducedMotion === 'reduce') {
      expect(seconds).toBeLessThanOrEqual(0.001);
    } else {
      expect(seconds).toBeGreaterThanOrEqual(0.1);
    }
  });
}
