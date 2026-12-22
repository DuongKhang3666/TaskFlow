import { expect, test } from '../support/test';

test('switching the language changes the page and is kept', async ({ signUp }) => {
  const { page } = await signUp('Lan Language');
  await page.goto('/w');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('button', { name: 'Tiếng Việt' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
  await expect(page.getByRole('heading', { name: 'Your workspaces' })).toHaveCount(0);
  const title = await page.getByRole('heading', { level: 1 }).innerText();

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
});

test('dark mode stays after a reload, before the app scripts run', async ({ signUp }) => {
  const { page } = await signUp('Dara Dark');
  await page.goto('/w');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your workspaces' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  // No flash of the light theme: /theme.js sets it even when the app bundle never loads.
  await page.route('**/assets/*.js', (route) => route.abort());
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('"System" follows the setting of the device', async ({ signUp }) => {
  const { page } = await signUp('Sam System');
  await page.goto('/w');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});
