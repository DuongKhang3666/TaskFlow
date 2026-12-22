import { makeBoard } from '../support/api';
import { cardOf, column, dragWithMouse, expectCards, openBoard, openCard } from '../support/board';
import { expect, test } from '../support/test';

test('two people on one board see each other, moves, checklist changes and mentions', async ({
  signUp,
}) => {
  const an = await signUp('An Owner');
  const binh = await signUp('Binh Member');
  const board = await makeBoard(an.api, { Todo: ['Alpha', 'Beta'], Doing: ['Gamma'] });
  await an.api.addMember(board.workspaceId, binh.user);

  await openBoard(an.page, board.boardId);
  await openBoard(binh.page, board.boardId);

  await test.step('presence', async () => {
    const viewers = an.page.getByRole('list', { name: 'Viewing this board' });
    await expect(viewers.getByRole('listitem')).toHaveCount(2);
    await expect(viewers.getByTitle('Binh Member')).toBeVisible();
    await expect(viewers.getByTitle('An Owner (you)')).toBeVisible();
  });

  await test.step('a card moved by one moves for the other', async () => {
    await dragWithMouse(
      an.page,
      cardOf(an.page, 'Alpha'),
      cardOf(an.page, 'Gamma'),
      'Card Alpha is over card Gamma in list Doing.',
    );
    await expectCards(binh.page, 'Doing', ['Alpha', 'Gamma']);
    await expectCards(binh.page, 'Todo', ['Beta']);
    await expect(column(binh.page, 'Doing')).toContainText('An Owner just moved this here');
  });

  const anCard = await openCard(an.page, 'Beta');
  const binhCard = await openCard(binh.page, 'Beta');

  await test.step('checklist changes travel both ways', async () => {
    const item = anCard.getByRole('textbox', { name: 'Item' });
    await item.fill('Write tests');
    await item.press('Enter');
    await binhCard.getByRole('checkbox', { name: 'Write tests' }).click();
    await expect(anCard.getByRole('checkbox', { name: 'Write tests' })).toBeChecked();
    await expect(anCard.getByRole('progressbar', { name: 'Progress' })).toHaveAttribute(
      'aria-valuetext',
      '1 of 1 items done',
    );
  });

  await binhCard.getByRole('button', { name: 'Close' }).click();
  await expect(binhCard).toBeHidden();

  await test.step('a mention notifies the other in real time', async () => {
    const comment = anCard.getByRole('textbox', { name: 'Write a comment' });
    await comment.pressSequentially('@Binh');
    await anCard.getByRole('option', { name: /Binh Member/ }).click();
    await comment.pressSequentially('ready for review');
    await comment.press('Control+Enter');

    const bell = binh.page.getByRole('button', { name: 'Notifications, 1 unread' });
    await expect(bell).toBeVisible();
    await expect(cardOf(binh.page, 'Beta')).toContainText('1 comment');
    await bell.click();
    await binh.page
      .getByRole('dialog', { name: 'Notifications' })
      .getByRole('button', { name: /An Owner mentioned you on "Beta" in Release plan/ })
      .click();
    await expect(binh.page).toHaveURL(new RegExp(`/c/${board.cardIds['Beta']}$`));
    await expect(
      binh.page.getByRole('dialog', { name: 'Beta' }).getByRole('list', { name: 'Comments' }),
    ).toContainText('@Binh Member ready for review');
    await expect(
      binh.page.getByRole('button', { name: 'Notifications', exact: true }),
    ).toBeVisible();
  });

  await test.step('presence follows people leaving', async () => {
    await binh.page.close();
    await expect(
      an.page
        .getByRole('list', { name: 'Viewing this board', includeHidden: true })
        .getByRole('listitem', { includeHidden: true }),
    ).toHaveCount(1);
  });
});

test('a removed member leaves the board at once', async ({ signUp }) => {
  const an = await signUp('An Remover');
  const binh = await signUp('Binh Removed');
  const board = await makeBoard(an.api, { Todo: ['Alpha'] });
  await an.api.addMember(board.workspaceId, binh.user);
  await openBoard(binh.page, board.boardId);

  await an.page.goto(`/w/${board.workspaceId}/settings`);
  await an.page.getByRole('button', { name: 'Actions for Binh Removed' }).click();
  await an.page.getByRole('menuitem', { name: /Remove/ }).click();
  await an.page.getByRole('dialog').getByRole('button', { name: 'Remove member' }).click();

  await expect(binh.page).toHaveURL(/\/w$/);
  await expect(binh.page.getByRole('region', { name: 'Notifications' })).toContainText(
    'You were removed from the workspace "E2E Team".',
  );
});
