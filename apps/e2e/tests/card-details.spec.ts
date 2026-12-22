import { makeBoard, register } from '../support/api';
import { cardOf, openBoard, openCard } from '../support/board';
import { expect, test } from '../support/test';

test('due date, label, assignee, description, checklist and comment with a mention', async ({
  signUp,
  playwright,
  baseURL,
}) => {
  const { page, api } = await signUp('Dana Detail');
  const board = await makeBoard(api, { Todo: ['Alpha'] });
  const request = await playwright.request.newContext({ baseURL });
  const mate = await register(request, 'Minh Trần');
  await api.addMember(board.workspaceId, mate);
  await request.dispose();

  await openBoard(page, board.boardId);
  const dialog = await openCard(page, 'Alpha');

  await dialog.getByRole('button', { name: 'Add Due date' }).click();
  await dialog.getByLabel('Due date and time').fill('2030-05-17T09:30');
  await dialog.getByRole('button', { name: 'Save' }).click();

  await dialog.getByRole('button', { name: 'Add Labels' }).click();
  await dialog.getByRole('button', { name: 'Create a new label' }).click();
  await dialog.getByRole('textbox', { name: 'Label name' }).fill('Urgent');
  await dialog.getByRole('button', { name: 'Create label' }).click();
  // A label created from the card is put on it at once.
  await expect(dialog.getByRole('checkbox', { name: /Urgent/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Done Labels' }).click();

  await dialog.getByRole('button', { name: 'Add Assignees' }).click();
  await dialog.getByRole('checkbox', { name: /Minh Trần/ }).click();
  await expect(dialog.getByRole('checkbox', { name: /Minh Trần/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Done Assignees' }).click();

  await dialog.getByRole('button', { name: 'Add a more detailed description…' }).click();
  const description = dialog.getByRole('textbox', { name: 'Card description' });
  await description.fill('Line one\n<b>not bold</b>');
  await description.press('Control+Enter');

  const item = dialog.getByRole('textbox', { name: 'Item' });
  await item.fill('First step');
  await item.press('Enter');
  await item.fill('Second step');
  await item.press('Enter');
  await dialog.getByRole('checkbox', { name: 'First step' }).click();
  await expect(dialog.getByRole('checkbox', { name: 'First step' })).toBeChecked();
  await expect(dialog.getByRole('progressbar', { name: 'Progress' })).toHaveAttribute(
    'aria-valuetext',
    '1 of 2 items done',
  );

  const comment = dialog.getByRole('textbox', { name: 'Write a comment' });
  // Accents and case do not matter when looking a member up.
  await comment.pressSequentially('Please check @minh tran');
  await expect(dialog.getByRole('option', { name: /Minh Trần/ })).toBeVisible();
  await comment.press('Enter');
  await expect(comment).toHaveValue('Please check @Minh Trần ');
  const sent = page.waitForResponse(
    (response) => response.request().method() === 'POST' && /\/comments$/.test(response.url()),
  );
  await comment.press('Control+Enter');
  expect((await sent).status()).toBe(201);

  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  await page.reload();

  const face = cardOf(page, 'Alpha');
  await expect(face).toContainText('Urgent');
  await expect(face).toContainText('1 of 2 items done');
  await expect(face).toContainText('1 comment');
  await expect(face).toContainText('2030');

  const reopened = await openCard(page, 'Alpha');
  await expect(reopened.getByRole('checkbox', { name: 'First step' })).toBeChecked();
  await expect(reopened.getByRole('checkbox', { name: 'Second step' })).not.toBeChecked();
  // Plain text: markup typed by a user is shown as written.
  await expect(reopened.getByText('<b>not bold</b>')).toBeVisible();
  await expect(reopened.getByRole('list', { name: 'Comments' })).toContainText(
    'Please check @Minh Trần',
  );
});
