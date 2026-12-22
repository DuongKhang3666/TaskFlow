import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Browser,
  type BrowserContext,
  expect,
  type Locator,
  type Page,
} from '@playwright/test';
import { apiEnv, WEB_URL } from '../support/env';

export const DOCS_MEDIA = join(__dirname, '..', '..', '..', 'docs', 'media');
/** Raw shots that assemble.py turns into the files of docs/media. */
export const RAW = join(__dirname, '..', 'test-results', 'media-raw');

export interface Person {
  context: BrowserContext;
  page: Page;
  token: string;
}

export interface Look {
  viewport: { width: number; height: number };
  locale?: 'vi' | 'en';
  theme?: 'light' | 'dark';
  deviceScaleFactor?: number;
  touch?: boolean;
  /** Draw a mouse pointer (for the GIFs). */
  pointer?: boolean;
}

/** Headless shots have no mouse pointer, so the page draws one. */
function drawPointer(): void {
  document.addEventListener('DOMContentLoaded', () => {
    const pointer = document.createElement('div');
    pointer.innerHTML =
      '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2l15 8-7 1.6L8 19z" fill="#111" stroke="#fff" stroke-width="1.6"/></svg>';
    pointer.style.cssText =
      'position:fixed;left:-40px;top:-40px;z-index:2147483647;pointer-events:none';
    document.body.append(pointer);
    document.addEventListener(
      'mousemove',
      (event) => {
        pointer.style.left = `${event.clientX - 3}px`;
        pointer.style.top = `${event.clientY - 2}px`;
      },
      true,
    );
  });
}

/** A browser window signed in as one of the seeded demo accounts. */
export async function signIn(browser: Browser, email: string, look: Look): Promise<Person> {
  const context = await browser.newContext({
    viewport: look.viewport,
    deviceScaleFactor: look.deviceScaleFactor ?? 1,
    colorScheme: look.theme ?? 'light',
    hasTouch: look.touch ?? false,
    isMobile: look.touch ?? false,
  });
  const response = await context.request.post('/api/v1/auth/login', {
    headers: { Origin: WEB_URL },
    data: { email, password: apiEnv['SEED_DEMO_PASSWORD'] },
  });
  expect(response.ok()).toBe(true);
  const { accessToken } = (await response.json()) as { accessToken: string };
  await context.request.patch('/api/v1/users/me', {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: { locale: look.locale ?? 'en' },
  });
  const page = await context.newPage();
  if (look.pointer) {
    await page.addInitScript(drawPointer);
  }
  return { context, page, token: accessToken };
}

export async function boardId(person: Person, title: string): Promise<string> {
  const get = async <T>(path: string): Promise<T> =>
    (await (
      await person.context.request.get(`/api/v1${path}`, {
        headers: { Authorization: `Bearer ${person.token}` },
      })
    ).json()) as T;
  for (const workspace of await get<{ id: string }[]>('/workspaces')) {
    const boards = await get<{ id: string; title: string }[]>(`/workspaces/${workspace.id}/boards`);
    const board = boards.find((candidate) => candidate.title === title);
    if (board) {
      return board.id;
    }
  }
  throw new Error(`No seeded board "${title}".`);
}

export const settle = (page: Page, ms = 600): Promise<void> => page.waitForTimeout(ms);

/** Collects the frames of one GIF: every frame is one shot of each window. */
export class Film {
  private readonly frames: { files: string[]; ms: number }[] = [];
  private readonly dir: string;

  constructor(
    private readonly name: string,
    private readonly windows: { page: Page; label: string }[],
  ) {
    this.dir = join(RAW, name);
    mkdirSync(this.dir, { recursive: true });
  }

  /** One frame shown for `ms`. */
  async frame(ms = 90): Promise<void> {
    const index = String(this.frames.length).padStart(4, '0');
    const files = await Promise.all(
      this.windows.map(async ({ page }, window) => {
        const file = `${index}-${window}.png`;
        await page.screenshot({ path: join(this.dir, file) });
        return file;
      }),
    );
    this.frames.push({ files, ms });
  }

  /** A few frames in a row, to catch an animation, then the last one held. */
  async play(hold = 900, count = 5): Promise<void> {
    for (let i = 0; i < count; i += 1) {
      await this.frame(70);
    }
    // The held frame is the settled one: menus and drop animations are over.
    await this.windows[0]?.page.waitForTimeout(400);
    await this.frame(hold);
  }

  /** Moves the pointer of `page` to the middle of `target` in visible steps. */
  async glide(page: Page, target: Locator, steps = 8): Promise<{ x: number; y: number }> {
    const box = await target.boundingBox();
    if (!box) {
      throw new Error('The target is not on screen.');
    }
    const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const from = pointers.get(page) ?? { x: to.x + 160, y: to.y + 120 };
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      const ease = t * t * (3 - 2 * t);
      await page.mouse.move(from.x + (to.x - from.x) * ease, from.y + (to.y - from.y) * ease);
      await this.frame(60);
    }
    pointers.set(page, to);
    return to;
  }

  async click(page: Page, target: Locator, hold = 500): Promise<void> {
    await this.glide(page, target);
    await target.click();
    await this.play(hold, 3);
  }

  async type(page: Page, text: string, chunk = 3): Promise<void> {
    for (let i = 0; i < text.length; i += chunk) {
      await page.keyboard.type(text.slice(i, i + chunk));
      await this.frame(80);
    }
  }

  async drag(page: Page, source: Locator, target: Locator): Promise<void> {
    await this.glide(page, source);
    await page.mouse.down();
    await page.mouse.move((pointers.get(page)?.x ?? 0) + 10, pointers.get(page)?.y ?? 0);
    pointers.set(page, {
      x: (pointers.get(page)?.x ?? 0) + 10,
      y: pointers.get(page)?.y ?? 0,
    });
    await this.glide(page, target, 16);
    await this.frame(350);
    await page.mouse.up();
  }

  finish(): void {
    writeFileSync(
      join(this.dir, 'film.json'),
      JSON.stringify({
        name: this.name,
        labels: this.windows.map((window) => window.label),
        frames: this.frames,
      }),
    );
  }
}

const pointers = new WeakMap<Page, { x: number; y: number }>();
