import type { AuthResponse } from '@taskflow/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './api-client';
import { ApiError, NetworkError } from './api-error';
import { clearSession, commitSession } from './auth-session';
import { clearMutations, isOwnMutation } from './mutation-registry';

const USER: AuthResponse['user'] = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'a@b.test',
  name: 'A',
  avatarUrl: null,
  locale: 'en',
  hasPassword: true,
  googleLinked: false,
  emailNotifications: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const unauthorized = () =>
  json(401, { error: { code: 'UNAUTHORIZED', message: 'expired', requestId: 'r' } });

describe('api client', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    commitSession({ accessToken: 'old', user: USER });
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    clearSession();
    clearMutations();
  });

  const header = (call: number, name: string) =>
    new Headers(fetchMock.mock.calls[call]?.[1]?.headers).get(name);

  it('sends the bearer token and no mutation id on GET', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { ok: true }));
    await expect(api.get('/workspaces')).resolves.toEqual({ ok: true });
    expect(header(0, 'Authorization')).toBe('Bearer old');
    expect(header(0, 'X-Client-Mutation-Id')).toBeNull();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/workspaces');
  });

  it('registers a fresh mutation id on every mutating request', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(json(200, {})));
    await api.post('/workspaces', { name: 'x' });
    await api.post('/workspaces', { name: 'y' });
    const first = header(0, 'X-Client-Mutation-Id');
    const second = header(1, 'X-Client-Mutation-Id');
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(first).not.toBe(second);
    expect(isOwnMutation(first)).toBe(true);
  });

  it('turns the error envelope into an ApiError', async () => {
    fetchMock.mockResolvedValueOnce(
      json(404, { error: { code: 'NOT_FOUND', message: 'nope', requestId: 'abc' } }),
    );
    const error = await api.get('/boards/x').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, code: 'NOT_FOUND', requestId: 'abc' });
  });

  it('maps a failed fetch to NetworkError', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(api.get('/x')).rejects.toBeInstanceOf(NetworkError);
  });

  it('refreshes once for concurrent 401s and replays each request', async () => {
    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      const token = new Headers(init?.headers).get('Authorization');
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(json(200, { accessToken: 'new', user: USER }));
      }
      return Promise.resolve(token === 'Bearer new' ? json(200, { url }) : unauthorized());
    });
    const [a, b] = await Promise.all([api.get('/a'), api.get('/b')]);
    expect(a).toEqual({ url: '/api/v1/a' });
    expect(b).toEqual({ url: '/api/v1/b' });
    const refreshCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith('/auth/refresh'),
    );
    expect(refreshCalls).toHaveLength(1);
  });

  it('does not retry a request that keeps failing with 401 after the refresh', async () => {
    fetchMock.mockImplementation((input) =>
      Promise.resolve(
        String(input).endsWith('/auth/refresh')
          ? json(200, { accessToken: 'new', user: USER })
          : unauthorized(),
      ),
    );
    await expect(api.get('/a')).rejects.toMatchObject({ status: 401 });
    // original + refresh + one replay
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
