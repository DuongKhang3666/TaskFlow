import { makeBoard, uniqueEmail, PASSWORD } from '../support/api';
import { cardOf, openBoard } from '../support/board';
import { expect, test } from '../support/test';

test('an invited person registers through the link and joins', async ({ signUp, browser }) => {
  const owner = await signUp('Olga Owner');
  const board = await makeBoard(owner.api, { Todo: [] });
  const email = uniqueEmail();

  await owner.page.goto(`/w/${board.workspaceId}/settings`);
  await owner.page.getByRole('button', { name: 'Invite member' }).click();
  const dialog = owner.page.getByRole('dialog', { name: 'Invite member' });
  await dialog.getByRole('textbox', { name: 'Email' }).fill(email);
  await dialog.getByRole('button', { name: 'Create invitation' }).click();
  const link = await owner.page.getByRole('textbox', { name: 'Invite link' }).inputValue();

  const context = await browser.newContext();
  const guest = await context.newPage();
  await guest.goto(new URL(link).pathname);
  await expect(guest).toHaveURL(/\/login/);
  await guest.getByRole('link', { name: 'Create one' }).click();
  await guest.getByRole('textbox', { name: 'Full name' }).fill('Ivy Invited');
  await guest.getByRole('textbox', { name: 'Email' }).fill(email);
  await guest.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await guest.getByRole('button', { name: 'Create account' }).click();
  await guest.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(guest).toHaveURL(new RegExp(`/w/${board.workspaceId}$`));
  await expect(guest.getByRole('link', { name: /Release plan/ })).toBeVisible();
  await context.close();
});

test('a member does not get owner and admin actions', async ({ signUp }) => {
  const owner = await signUp('Opal Owner');
  const member = await signUp('Milo Member');
  const board = await makeBoard(owner.api, { Todo: ['Owner card'] });
  await owner.api.addMember(board.workspaceId, member.user);
  const { page } = member;

  await openBoard(page, board.boardId);
  await page.getByRole('button', { name: 'Actions for list Todo' }).click();
  // The whole menu: no "Delete list" for a member; the color choice stays.
  await expect(page.getByRole('menuitem')).toHaveText(['Rename']);
  await expect(page.getByRole('radio', { name: 'Purple' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Board menu' }).click();
  // Somebody else's board: neither color nor deletion (R10 is the API refusal below).
  await expect(page.getByRole('menuitem')).toHaveText(['Keyboard shortcuts']);
  await page.keyboard.press('Escape');
  await expect(cardOf(page, 'Owner card')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete card Owner card' })).toHaveCount(0);

  await page.goto(`/w/${board.workspaceId}/settings`);
  await expect(
    page.getByText('Only the owner and admins can edit the workspace details.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Leave workspace' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Invite member' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete workspace' })).toHaveCount(0);

  // The API refuses too, whatever the UI shows.
  const refused = await member.context.request.delete(`/api/v1/lists/${board.listIds['Todo']}`, {
    headers: { Authorization: `Bearer ${member.user.token}` },
  });
  expect(refused.status()).toBe(403);
  expect(await refused.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });
});

test('an outsider gets "not found", never a hint that the board exists', async ({ signUp }) => {
  const owner = await signUp('Orla Owner');
  const outsider = await signUp('Xavi Outsider');
  const board = await makeBoard(owner.api, { Todo: ['Secret plan'] });

  await outsider.page.goto(`/b/${board.boardId}`);
  await expect(outsider.page.getByRole('heading', { name: 'Board not found' })).toBeVisible();
  await expect(outsider.page.getByText('Secret plan')).toHaveCount(0);

  const response = await outsider.context.request.get(`/api/v1/boards/${board.boardId}`, {
    headers: { Authorization: `Bearer ${outsider.user.token}` },
  });
  expect(response.status()).toBe(404);
  expect(await response.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
});
