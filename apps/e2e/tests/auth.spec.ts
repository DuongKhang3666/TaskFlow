import { PASSWORD, uniqueEmail } from '../support/api';
import { expect, test } from '../support/test';

test('register, log out and log in again', async ({ page }) => {
  const email = uniqueEmail();
  await page.goto('/register');
  await page.getByRole('textbox', { name: 'Full name' }).fill('Ann Register');
  await page.getByRole('textbox', { name: 'Email' }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Your workspaces' })).toBeVisible();

  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();

  // The session is really gone: a protected page asks to sign in.
  await page.goto('/w');
  await expect(page).toHaveURL(/\/login/);

  await page.getByRole('textbox', { name: 'Email' }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Wrong-password-1');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Incorrect email or password.');

  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your workspaces' })).toBeVisible();

  // The refresh cookie keeps the session across a reload.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your workspaces' })).toBeVisible();
});

test('the demo button opens the seeded workspace', async ({ page }) => {
  await page.goto('/'); // the address a visitor gets, not /login
  await page.getByRole('button', { name: 'Try the demo account' }).click();
  // No password typed: the visitor lands in the seeded workspace.
  await expect(page.getByRole('heading', { level: 1, name: 'TaskFlow Demo' })).toBeVisible();
  await page.getByRole('link', { name: /Sprint 12 - Web/ }).click();
  await expect(page.getByRole('region', { name: 'Backlog', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Login page/ }).first()).toBeVisible();
});
