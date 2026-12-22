import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { cardOf, column, openBoard, openCard } from '../support/board';
import { DOCS_MEDIA, RAW, Film, boardId, settle, signIn } from './stage';

const AN = 'an@taskflow.test';
const BINH = 'binh@taskflow.test';
const SPRINT = 'Sprint 12 - Web';
const SHOT = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.25 };
const HALF = { viewport: { width: 820, height: 700 }, pointer: true };

// Screenshots first: the GIFs below change the demo board.
test.describe.configure({ mode: 'serial' });

test('screenshots', async ({ browser }) => {
  mkdirSync(RAW, { recursive: true });

  const guest = await browser.newContext({ ...SHOT, colorScheme: 'light' });
  const login = await guest.newPage();
  await login.goto('/login');
  await expect(login.getByRole('button', { name: 'Try the demo account' })).toBeVisible();
  await settle(login, 1500);
  await login.screenshot({ path: join(DOCS_MEDIA, 'login.png') });
  await guest.close();

  const binh = await signIn(browser, BINH, SHOT);
  const board = await boardId(binh, SPRINT);
  for (const theme of ['light', 'dark'] as const) {
    const an = await signIn(browser, AN, { ...SHOT, theme });
    await openBoard(an.page, board);
    await openBoard(binh.page, board);
    await settle(an.page, 1200);
    await an.page.screenshot({
      path: join(DOCS_MEDIA, theme === 'light' ? 'board.png' : 'board-dark.png'),
    });
    if (theme === 'light') {
      const card = await openCard(an.page, 'Card detail modal');
      await expect(card.getByRole('list', { name: 'Comments' })).toBeVisible();
      await an.page.mouse.move(0, 0);
      await settle(an.page);
      await an.page.screenshot({ path: join(DOCS_MEDIA, 'card-modal.png') });
    }
    await an.context.close();
  }

  await binh.page.getByRole('button', { name: /^Notifications/ }).click();
  await expect(binh.page.getByRole('dialog', { name: 'Notifications' })).toContainText('mentioned');
  await settle(binh.page);
  await binh.page.screenshot({ path: join(DOCS_MEDIA, 'notifications.png') });
  await binh.context.close();

  const phone = await signIn(browser, AN, {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    touch: true,
  });
  await openBoard(phone.page, board);
  await settle(phone.page, 1200);
  await phone.page.screenshot({ path: join(RAW, 'phone-board.png') });
  await openCard(phone.page, 'Card detail modal');
  await settle(phone.page);
  await phone.page.screenshot({ path: join(RAW, 'phone-card.png') });
  await phone.context.close();
});

test('r13-language-switch.gif', async ({ browser }) => {
  const an = await signIn(browser, AN, { ...HALF, locale: 'vi' });
  const binh = await signIn(browser, BINH, { ...HALF, locale: 'vi' });
  const board = await boardId(an, SPRINT);
  // `openBoard` waits for the English "Live", so these two wait for a card instead.
  for (const { page } of [an, binh]) {
    await page.goto(`/b/${board}`);
    await expect(
      page.getByRole('button', { name: /Notification bell badge/ }).first(),
    ).toBeVisible();
  }
  await settle(an.page, 1500);
  const film = new Film('r13-language-switch', [
    { page: an.page, label: 'An switches to English' },
    { page: binh.page, label: 'Binh keeps Vietnamese' },
  ]);
  await film.frame(1200);
  await film.click(an.page, an.page.getByRole('button', { name: 'Menu tài khoản' }), 700);
  await film.click(an.page, an.page.getByRole('button', { name: 'English' }), 900);
  await an.page.keyboard.press('Escape');
  await expect(an.page.locator('html')).toHaveAttribute('lang', 'en');
  await film.play(2500, 3);
  film.finish();
  await an.context.close();
  await binh.context.close();
});

test('r2-drag-sync.gif', async ({ browser }) => {
  const an = await signIn(browser, AN, HALF);
  const binh = await signIn(browser, BINH, HALF);
  const board = await boardId(an, SPRINT);
  await openBoard(an.page, board);
  await openBoard(binh.page, board);
  await settle(an.page, 1500);
  const film = new Film('r2-drag-sync', [
    { page: an.page, label: 'An (owner)' },
    { page: binh.page, label: 'Binh (member)' },
  ]);
  await film.frame(1000);
  await film.drag(
    an.page,
    cardOf(an.page, 'Empty state for boards'),
    cardOf(an.page, 'Cloudinary signed uploads'),
  );
  await film.play(2200, 8);
  film.finish();
  await an.context.close();
  await binh.context.close();
});

test('r5-comment-notification.gif', async ({ browser }) => {
  const an = await signIn(browser, AN, HALF);
  const binh = await signIn(browser, BINH, HALF);
  const board = await boardId(an, SPRINT);
  await binh.context.request.post('/api/v1/notifications/read-all', {
    headers: { Authorization: `Bearer ${binh.token}` },
  });
  await openBoard(an.page, board);
  await openBoard(binh.page, board);
  const anCard = await openCard(an.page, 'Card detail modal');
  const binhCard = await openCard(binh.page, 'Card detail modal');
  await settle(an.page);
  const film = new Film('r5-comment-notification', [
    { page: an.page, label: 'An (owner)' },
    { page: binh.page, label: 'Binh (member)' },
  ]);
  await film.frame(900);
  await film.click(an.page, anCard.getByRole('checkbox', { name: 'Labels and assignees' }), 900);
  await expect(binhCard.getByRole('checkbox', { name: 'Labels and assignees' })).toBeChecked();
  await film.play(900, 2);
  await binhCard.getByRole('button', { name: 'Close' }).click();
  await expect(binhCard).toBeHidden();
  await film.play(500, 2);

  const comment = anCard.getByRole('textbox', { name: 'Write a comment' });
  await comment.scrollIntoViewIfNeeded();
  await film.click(an.page, comment, 200);
  await film.type(an.page, '@Tran', 2);
  await expect(anCard.getByRole('option', { name: /Tran Thi Binh/ })).toBeVisible();
  await film.frame(700);
  await an.page.keyboard.press('Enter');
  await film.type(an.page, 'ready for review', 4);
  await an.page.keyboard.press('Control+Enter');
  const bell = binh.page.getByRole('button', { name: 'Notifications, 1 unread' });
  await expect(bell).toBeVisible();
  await film.play(1200, 6);
  await film.click(binh.page, bell, 2500);
  film.finish();
  await an.context.close();
  await binh.context.close();
});

// Last: it changes the order of the lists.
test('drag-and-drop.gif', async ({ browser }) => {
  const an = await signIn(browser, AN, { viewport: { width: 1440, height: 760 }, pointer: true });
  const board = await boardId(an, SPRINT);
  await openBoard(an.page, board);
  await settle(an.page, 1200);
  const film = new Film('drag-and-drop', [{ page: an.page, label: '' }]);
  await film.frame(900);
  await film.drag(
    an.page,
    cardOf(an.page, 'Login page'),
    cardOf(an.page, 'Realtime reconnect banner'),
  );
  await film.play(900);
  await film.drag(
    an.page,
    column(an.page, 'Done').getByRole('heading'),
    column(an.page, 'Todo').getByRole('heading'),
  );
  await film.play(1800);
  film.finish();
  await an.context.close();
});
