/**
 * Spec 11.4, the rows that are not already in collaboration.spec.ts (R2, R5, R9, presence) or
 * access.spec.ts (R10). R12 needs Cloudinary: covered by the API tests.
 */
import { makeBoard } from '../support/api';
import {
  cardOf,
  cardTitles,
  column,
  dragWithMouse,
  expectCards,
  holdOver,
  listTitles,
  moveSaved,
  openBoard,
  openCard,
} from '../support/board';
import { type Actor, expect, test } from '../support/test';

async function pair(signUp: (name: string) => Promise<Actor>, lists: Record<string, string[]>) {
  const an = await signUp('An Owner');
  const binh = await signUp('Binh Member');
  const board = await makeBoard(an.api, lists);
  await an.api.addMember(board.workspaceId, binh.user);
  await openBoard(an.page, board.boardId);
  await openBoard(binh.page, board.boardId);
  return { an, binh, board };
}

test('R1: a list added by one person appears for the other', async ({ signUp }) => {
  const { an, binh, board } = await pair(signUp, { Todo: ['Alpha'] });
  await an.api.list(board.boardId, 'Ideas');
  await expect(listTitles(binh.page)).toHaveText(['Todo', 'Ideas']);
  await expect(listTitles(an.page)).toHaveText(['Todo', 'Ideas']);
});

test('R6: a board that was offline catches up once the network is back', async ({ signUp }) => {
  const { an, binh, board } = await pair(signUp, { Todo: ['Alpha'], Doing: [] });
  // `setOffline` leaves an open WebSocket open (and socket.io ignores `offline` on localhost), so
  // the connection is cut here. Without that the test would pass without any reconnect.
  const cuts: (() => Promise<void>)[] = [];
  await binh.page.routeWebSocket(/\/socket\.io\//, (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      server.send(message);
      // Engine.IO "upgrade": from here on nothing travels over long polling any more. Cut earlier,
      // a poll that is already waiting would still deliver the event.
      if (message === '5') {
        cuts.push(async () => {
          await server.close();
          await socket.close();
        });
      }
    });
  });
  await openBoard(binh.page, board.boardId);
  await expect.poll(() => cuts.length).toBe(1);

  await binh.page.context().setOffline(true);
  await cuts[0]?.();
  await expect(binh.page.getByText('Reconnecting…', { exact: true }).first()).toBeAttached();
  await an.api.card(board.listIds['Doing'] ?? '', 'Added meanwhile');
  await expectCards(an.page, 'Doing', ['Added meanwhile']);
  await expectCards(binh.page, 'Doing', []);

  await binh.page.context().setOffline(false);
  await expectCards(binh.page, 'Doing', ['Added meanwhile']);
  await expect(binh.page.getByText('Live', { exact: true }).first()).toBeAttached();
  expect(cuts, 'a second connection').toHaveLength(2);
});

test('R3: a list dragged to the front moves for the other person', async ({ signUp }) => {
  const { an, binh } = await pair(signUp, { Todo: ['Alpha'], Doing: [], Done: ['Omega'] });
  const saved = moveSaved(an.page, 'lists');
  await dragWithMouse(
    an.page,
    column(an.page, 'Done').getByRole('heading'),
    column(an.page, 'Todo').getByRole('heading'),
    'List Done is over list Todo.',
  );
  await saved;
  await expect(listTitles(an.page)).toHaveText(['Done', 'Todo', 'Doing']);
  await expect(listTitles(binh.page)).toHaveText(['Done', 'Todo', 'Doing']);
});

test('R7: two cards dropped on the same spot at once end in one order', async ({ signUp }) => {
  const { an, binh, board } = await pair(signUp, {
    Todo: ['Xray', 'Yankee'],
    Doing: ['Golf', 'Hotel'],
  });
  await holdOver(
    an.page,
    cardOf(an.page, 'Xray'),
    cardOf(an.page, 'Hotel'),
    'Card Xray is over card Hotel in list Doing.',
  );
  await holdOver(
    binh.page,
    cardOf(binh.page, 'Yankee'),
    cardOf(binh.page, 'Hotel'),
    'Card Yankee is over card Hotel in list Doing.',
  );
  const answered = [an.page, binh.page].map((page) =>
    page.waitForResponse((response) => /\/api\/v1\/cards\/[^/]+\/move$/.test(response.url())),
  );
  await Promise.all([an.page.mouse.up(), binh.page.mouse.up()]);
  await Promise.all(answered);

  // What the server stored is the truth both windows must reach.
  const response = await an.context.request.get(`/api/v1/boards/${board.boardId}`, {
    headers: { Authorization: `Bearer ${an.user.token}` },
  });
  const detail = (await response.json()) as {
    cards: { listId: string; title: string; position: string }[];
  };
  const stored = detail.cards
    .filter((card) => card.listId === board.listIds['Doing'])
    .sort((a, b) => (a.position < b.position ? -1 : 1))
    .map((card) => card.title);
  expect(stored).toHaveLength(4);
  await expect(cardTitles(an.page, 'Doing')).toHaveText(stored);
  await expect(cardTitles(binh.page, 'Doing')).toHaveText(stored);
});

test('R8: deleting a card closes it for the person reading it', async ({ signUp }) => {
  const { an, binh } = await pair(signUp, { Todo: ['Alpha', 'Beta'] });
  const reading = await openCard(binh.page, 'Alpha');

  const anCard = await openCard(an.page, 'Alpha');
  await anCard.getByRole('button', { name: 'Delete card' }).click();
  await an.page
    .getByRole('dialog', { name: 'Delete card "Alpha"?' })
    .getByRole('button', { name: 'Delete card' })
    .click();

  await expect(reading).toBeHidden();
  await expect(binh.page.getByRole('region', { name: 'Notifications' })).toContainText(
    'The card was deleted by An Owner.',
  );
  await expectCards(binh.page, 'Todo', ['Beta']);
});

test('a board deleted while someone has it open sends them away', async ({ signUp }) => {
  const { an, binh, board } = await pair(signUp, { Todo: ['Alpha'] });
  await an.page.getByRole('button', { name: 'Board menu' }).click();
  await an.page.getByRole('menuitem', { name: 'Delete board' }).click();
  await an.page
    .getByRole('dialog', { name: 'Delete board "Release plan"?' })
    .getByRole('button', { name: 'Delete board' })
    .click();

  await expect(binh.page.getByRole('region', { name: 'Notifications' })).toContainText(
    'The board was deleted by An Owner.',
  );
  await expect(binh.page).toHaveURL(new RegExp(`/w/${board.workspaceId}$`));
  await expect(binh.page.getByRole('link', { name: /Release plan/ })).toHaveCount(0);
});

test('R11: a second tab of the same person follows a move', async ({ signUp }) => {
  const { page, context, api } = await signUp('Tam Tabs');
  const board = await makeBoard(api, { Todo: ['Alpha'], Doing: ['Gamma'] });
  await openBoard(page, board.boardId);
  const second = await context.newPage();
  await openBoard(second, board.boardId);
  await page.bringToFront();

  await dragWithMouse(
    page,
    cardOf(page, 'Alpha'),
    cardOf(page, 'Gamma'),
    'Card Alpha is over card Gamma in list Doing.',
  );
  await expectCards(second, 'Doing', ['Alpha', 'Gamma']);
  await expectCards(second, 'Todo', []);
});

/*
 * R12 (attachment upload seen by the other window) is not here: the suite runs without Cloudinary.
 * apps/api/test/attachments.e2e-spec.ts covers it with a fake provider.
 */

test('R13: changing the language only changes your own window', async ({ signUp }) => {
  const { an, binh } = await pair(signUp, { Todo: ['Alpha'] });
  await an.page.getByRole('button', { name: 'Account menu' }).click();
  await an.page.getByRole('button', { name: 'Tiếng Việt' }).click();
  await an.page.keyboard.press('Escape');

  await expect(an.page.locator('html')).toHaveAttribute('lang', 'vi');
  await expect(an.page.getByRole('button', { name: 'Add a card' })).toHaveCount(0);
  await expect(binh.page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(binh.page.getByRole('button', { name: 'Add a card' }).first()).toBeVisible();
});

test('a label is created, edited and deleted from the card picker', async ({ signUp }) => {
  const { an, binh } = await pair(signUp, { Todo: ['Alpha'] });
  const dialog = await openCard(an.page, 'Alpha');
  await dialog.getByRole('button', { name: 'Add Labels' }).click();

  await dialog.getByRole('button', { name: 'Create a new label' }).click();
  await dialog.getByRole('textbox', { name: 'Label name' }).fill('Urgent');
  await dialog.getByRole('radio', { name: 'Red' }).check();
  await dialog.getByRole('button', { name: 'Create label' }).click();
  await expect(dialog.getByRole('checkbox', { name: /Urgent/ })).toBeChecked();
  await expect(cardOf(binh.page, 'Alpha')).toContainText('Urgent');

  await dialog.getByRole('button', { name: 'Edit label Urgent' }).click();
  await dialog.getByRole('textbox', { name: 'Label name' }).fill('Blocked');
  await dialog.getByRole('radio', { name: 'Purple' }).check();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('checkbox', { name: /Blocked/ })).toBeChecked();
  await expect(cardOf(binh.page, 'Alpha')).toContainText('Blocked');

  await dialog.getByRole('button', { name: 'Edit label Blocked' }).click();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await an.page
    .getByRole('dialog', { name: 'Delete label "Blocked"?' })
    .getByRole('button', { name: 'Delete label' })
    .click();
  await expect(dialog.getByText('This board has no labels yet.')).toBeVisible();
  await expect(cardOf(binh.page, 'Alpha')).not.toContainText('Blocked');
});
