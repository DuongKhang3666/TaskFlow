import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { makeBoard } from '../support/api';
import { openBoard, openCard } from '../support/board';
import { test } from '../support/test';

/**
 * Reported findings that are not fixed yet, matched as narrowly as possible. Each one is noted on
 * the test and has a `test.fail` below, which turns red once the app is fixed: remove both then.
 */
const KNOWN = [
  {
    // WCAG 2.5.3: the account button is named "Account menu" but shows the user's name.
    id: 'label-content-name-mismatch',
    html: /aria-label="Account menu"/,
  },
];

/** WCAG 2.1 A + AA. Every other violation fails the test and is attached to the report. */
async function scan(page: Page, name: string, testInfo: TestInfo): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const found = violations.flatMap((violation) => {
    const known = KNOWN.filter((entry) => entry.id === violation.id);
    const nodes = violation.nodes.filter(
      (node) => !known.some((entry) => entry.html.test(node.html)),
    );
    if (nodes.length < violation.nodes.length) {
      testInfo.annotations.push({
        type: 'known-a11y-issue',
        description: `${name}: ${violation.id}`,
      });
    }
    return nodes.length === 0
      ? []
      : {
          page: name,
          id: violation.id,
          impact: violation.impact,
          nodes: nodes.map((node) => `${node.target.join(' ')}: ${node.failureSummary}`),
        };
  });
  if (found.length > 0) {
    await testInfo.attach(`axe-${name}`, {
      body: JSON.stringify(found, null, 2),
      contentType: 'application/json',
    });
  }
  expect.soft(found, name).toEqual([]);
}

for (const colorScheme of ['light', 'dark'] as const) {
  // Animations off, so nothing is measured half faded in.
  test.describe(`accessibility, ${colorScheme}`, () => {
    test.use({ colorScheme, contextOptions: { reducedMotion: 'reduce' } });

    test('sign in and register', async ({ page }, testInfo) => {
      for (const path of ['/login', '/register']) {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await scan(page, path.slice(1), testInfo);
      }
    });

    test('workspaces, boards, settings, search and account', async ({ signUp }, testInfo) => {
      const { page, api } = await signUp('Axel Axe');
      const board = await makeBoard(api, { Todo: ['Alpha'] });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      const pages = {
        workspaces: ['/w', 'Your workspaces'],
        boards: [`/w/${board.workspaceId}`, board.workspaceName],
        settings: [`/w/${board.workspaceId}/settings`, board.workspaceName],
        search: [`/w/${board.workspaceId}/search`, board.workspaceName],
        account: ['/account', 'Account'],
      } as const;
      for (const [name, [path, heading]] of Object.entries(pages)) {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
        await expect(page.getByRole('status', { name: /loading/i })).toHaveCount(0);
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
        await scan(page, name, testInfo);
      }
    });

    test('board and card dialog', async ({ signUp }, testInfo) => {
      const { page, api } = await signUp('Bea Board');
      const board = await makeBoard(api, { Todo: ['Alpha'], Doing: ['Beta'], Done: [] });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await openBoard(page, board.boardId);
      await scan(page, 'board', testInfo);
      await openCard(page, 'Alpha');
      await expect(page.getByText('No comments yet.')).toBeVisible();
      await scan(page, 'card', testInfo);
    });
  });
}

// BUG (frontend-shell, app/AppLayout.tsx UserMenu): voice control users cannot say the name they see.
test('the account button is named after what it shows', async ({ signUp }) => {
  test.fail();
  const { page, user } = await signUp('Nina Named');
  await page.goto('/w');
  await expect(page.getByRole('button', { name: new RegExp(user.name) })).toBeVisible({
    timeout: 2_000,
  });
});
