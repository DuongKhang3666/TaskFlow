import { randomUUID } from 'node:crypto';
import { type APIRequestContext, expect } from '@playwright/test';
import { WEB_URL } from './env';

export const PASSWORD = 'E2e-password-1';

export interface TestUser {
  id: string;
  name: string;
  email: string;
  token: string;
}

export function uniqueEmail(): string {
  return `e2e-${randomUUID()}@example.test`;
}

async function send<T>(
  request: APIRequestContext,
  method: 'POST' | 'GET' | 'DELETE' | 'PATCH' | 'PUT',
  path: string,
  token?: string,
  data?: object,
): Promise<T> {
  const response = await request.fetch(`/api/v1${path}`, {
    method,
    data,
    // `Origin` is what a browser sends; the auth endpoints refuse requests without it.
    headers: { Origin: WEB_URL, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  expect(response.ok(), `${method} ${path} -> ${response.status()}`).toBe(true);
  return (response.status() === 204 ? undefined : await response.json()) as T;
}

/**
 * Registers a user. With a browser context's `request`, the refresh cookie lands in that context,
 * so the next `page.goto` is already signed in.
 */
export async function register(request: APIRequestContext, name: string): Promise<TestUser> {
  const email = uniqueEmail();
  const body = await send<{ accessToken: string; user: { id: string } }>(
    request,
    'POST',
    '/auth/register',
    undefined,
    { name, email, password: PASSWORD, locale: 'en' },
  );
  return { id: body.user.id, name, email, token: body.accessToken };
}

/** Test data set up through the public API, as the given user. */
export class Api {
  constructor(
    private readonly request: APIRequestContext,
    private readonly user: TestUser,
  ) {}

  private post<T>(path: string, data?: object): Promise<T> {
    return send<T>(this.request, 'POST', path, this.user.token, data);
  }

  workspace(name: string): Promise<{ id: string; name: string }> {
    return this.post('/workspaces', { name });
  }

  board(workspaceId: string, title: string): Promise<{ id: string; title: string }> {
    return this.post(`/workspaces/${workspaceId}/boards`, { title });
  }

  list(boardId: string, title: string): Promise<{ id: string }> {
    return this.post(`/boards/${boardId}/lists`, { title });
  }

  card(listId: string, title: string): Promise<{ id: string }> {
    return this.post(`/lists/${listId}/cards`, { title });
  }

  /** Invites `member` and accepts for them; their "invited" notification is marked read. */
  async addMember(
    workspaceId: string,
    member: TestUser,
    role: 'ADMIN' | 'MEMBER' = 'MEMBER',
  ): Promise<void> {
    const { invitation } = await this.post<{ invitation: { id: string } }>(
      `/workspaces/${workspaceId}/invitations`,
      { email: member.email, role },
    );
    await send(this.request, 'POST', `/invitations/${invitation.id}/accept`, member.token);
    await send(this.request, 'POST', '/notifications/read-all', member.token);
  }
}

export interface BoardFixture {
  workspaceId: string;
  workspaceName: string;
  boardId: string;
  boardTitle: string;
  listIds: Record<string, string>;
  cardIds: Record<string, string>;
}

/** A workspace with one board; `lists` maps a list title to its card titles. */
export async function makeBoard(api: Api, lists: Record<string, string[]>): Promise<BoardFixture> {
  const workspace = await api.workspace('E2E Team');
  const board = await api.board(workspace.id, 'Release plan');
  const listIds: Record<string, string> = {};
  const cardIds: Record<string, string> = {};
  for (const [title, cards] of Object.entries(lists)) {
    const list = await api.list(board.id, title);
    listIds[title] = list.id;
    for (const card of cards) {
      cardIds[card] = (await api.card(list.id, card)).id;
    }
  }
  return {
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    boardId: board.id,
    boardTitle: board.title,
    listIds,
    cardIds,
  };
}
