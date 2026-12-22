import { type BrowserContext, type Page, test as base } from '@playwright/test';
import { Api, register, type TestUser } from './api';

export interface Actor {
  context: BrowserContext;
  page: Page;
  user: TestUser;
  api: Api;
}

interface Fixtures {
  /** Opens a new browser context signed in as a new user; every context is closed after the test. */
  signUp: (name: string) => Promise<Actor>;
}

export const test = base.extend<Fixtures>({
  signUp: async ({ browser }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async (name) => {
      const context = await browser.newContext();
      contexts.push(context);
      const user = await register(context.request, name);
      const page = await context.newPage();
      return { context, page, user, api: new Api(context.request, user) };
    });
    await Promise.all(contexts.map((context) => context.close()));
  },
});

export { expect } from '@playwright/test';
