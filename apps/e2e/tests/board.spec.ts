import { makeBoard } from '../support/api';
import {
  cardButton,
  cardOf,
  column,
  dragWithMouse,
  expectCards,
  moveSaved,
  openBoard,
} from '../support/board';
import { expect, test } from '../support/test';

test('create a workspace, a board, lists and a card', async ({ signUp }) => {
  const { page } = await signUp('Cora Creator');
  await page.goto('/w');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  const workspaceDialog = page.getByRole('dialog', { name: 'Create workspace' });
  await workspaceDialog.getByRole('textbox', { name: 'Workspace name' }).fill('Night shift');
  await workspaceDialog.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Night shift' })).toBeVisible();

  await page.getByRole('button', { name: 'Create board' }).first().click();
  const boardDialog = page.getByRole('dialog', { name: 'Create board' });
  await boardDialog.getByRole('textbox', { name: 'Board title' }).fill('Roadmap');
  await boardDialog.getByRole('button', { name: 'Create board' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Roadmap' })).toBeVisible();

  await page.getByRole('button', { name: 'Add a list' }).click();
  const listTitle = page.getByRole('textbox', { name: 'List title' });
  await listTitle.fill('Ideas');
  await listTitle.press('Enter');
  await expect(column(page, 'Ideas')).toBeVisible();

  await column(page, 'Ideas').getByRole('button', { name: 'Add a card' }).click();
  const cardTitle = column(page, 'Ideas').getByRole('textbox', { name: 'Card title' });
  const created = page.waitForResponse(
    (response) => response.request().method() === 'POST' && /\/cards$/.test(response.url()),
  );
  await cardTitle.fill('Write the pitch');
  await cardTitle.press('Enter');
  expect((await created).status()).toBe(201);

  await page.reload();
  await expectCards(page, 'Ideas', ['Write the pitch']);
});

test('drag a card with the mouse; it stays there after a reload', async ({ signUp }) => {
  const { page, api } = await signUp('Mona Mouse');
  const board = await makeBoard(api, { Todo: ['Alpha', 'Beta'], Doing: ['Gamma'] });
  await openBoard(page, board.boardId);

  const saved = moveSaved(page);
  await dragWithMouse(
    page,
    cardOf(page, 'Alpha'),
    cardOf(page, 'Gamma'),
    'Card Alpha is over card Gamma in list Doing.',
  );
  await saved;
  await expectCards(page, 'Todo', ['Beta']);
  await expectCards(page, 'Doing', ['Alpha', 'Gamma']);

  await page.reload();
  await expectCards(page, 'Todo', ['Beta']);
  await expectCards(page, 'Doing', ['Alpha', 'Gamma']);
});

test('drag a card and a list with the keyboard', async ({ signUp }) => {
  const { page, api } = await signUp('Kai Keyboard');
  const board = await makeBoard(api, { Todo: ['Alpha', 'Beta'], Doing: [] });
  await openBoard(page, board.boardId);
  const announce = (text: string | RegExp) =>
    expect(page.getByRole('status').filter({ hasText: text })).toBeAttached();
  // Space, then two frames: dnd-kit measures the drop targets after it has announced the pick-up,
  // and an arrow key that arrives in between is ignored.
  const pickUp = async (announcement: string) => {
    await page.keyboard.press('Space');
    await announce(announcement);
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
  };

  // The grip only shows with keyboard focus inside the card.
  const grip = cardOf(page, 'Alpha').locator('[data-card-handle]');
  await grip.focus();
  await expect(grip).toHaveAccessibleName('Move card Alpha');
  await pickUp('Picked up card Alpha.');
  await page.keyboard.press('ArrowDown');
  await announce('Card Alpha is over card Beta in list Todo.');
  let saved = moveSaved(page);
  await page.keyboard.press('Space');
  await saved;
  await expectCards(page, 'Todo', ['Beta', 'Alpha']);

  // Across lists, into an empty one.
  await grip.focus();
  await pickUp('Picked up card Alpha.');
  await page.keyboard.press('ArrowRight');
  await announce('Card Alpha is in list Doing.');
  saved = moveSaved(page);
  await page.keyboard.press('Space');
  await saved;
  await expectCards(page, 'Doing', ['Alpha']);

  await page.getByRole('button', { name: 'Move list Todo' }).focus();
  await pickUp('Picked up list Todo.');
  await page.keyboard.press('ArrowRight');
  await announce('List Todo is over list Doing.');
  const listSaved = moveSaved(page, 'lists');
  await page.keyboard.press('Space');
  await listSaved;

  await page.reload();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Doing', 'Todo']);
  await expectCards(page, 'Doing', ['Alpha']);
  await expectCards(page, 'Todo', ['Beta']);
});

test('the board shortcuts open the filter, a new card and the help', async ({ signUp }) => {
  const { page, api } = await signUp('Sia Shortcut');
  const board = await makeBoard(api, { Todo: ['Alpha', 'Beta'] });
  await openBoard(page, board.boardId);

  await page.keyboard.press('?');
  const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(help).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();

  await page.keyboard.press('/');
  const filter = page.getByRole('searchbox', { name: 'Filter cards by title' });
  await expect(filter).toBeFocused();
  await filter.fill('alp');
  await expect(cardButton(page, 'Beta')).toBeHidden();
  await expectCards(page, 'Todo', ['Alpha']);
  await filter.fill('');
  await filter.blur();

  await page.keyboard.press('n');
  await expect(page.getByRole('textbox', { name: 'Card title' })).toBeFocused();
});
