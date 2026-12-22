import type { AuthResponse, WorkspaceDto } from '@taskflow/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearSession, getAccessToken } from '../../lib/auth-session';
import { clearMutations } from '../../lib/mutation-registry';
import { AuthProvider, type AuthContextValue, useAuth } from './AuthProvider';

const navigate = vi.hoisted(() => vi.fn());
vi.mock('react-router', () => ({ useNavigate: () => navigate }));
vi.mock('../../components/ui/Toaster', () => {
  const toast = { info: vi.fn(), error: vi.fn(), success: vi.fn() };
  return { useToast: () => toast };
});
vi.mock('../../i18n/I18nProvider', () => {
  const i18n = { adoptLocale: vi.fn(), setLocalePersister: vi.fn() };
  return { useI18n: () => i18n };
});

const AUTH: AuthResponse = {
  accessToken: 'demo-token',
  user: {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'demo@taskflow.test',
    name: 'Demo',
    avatarUrl: null,
    locale: 'vi',
    hasPassword: true,
    googleLinked: false,
    emailNotifications: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
};

const workspace = (id: string, createdAt: string): WorkspaceDto => ({
  id,
  name: id,
  description: null,
  myRole: 'OWNER',
  memberCount: 1,
  createdAt,
  updatedAt: createdAt,
});

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('demoLogin', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let auth: AuthContextValue | null = null;
  let root: ReturnType<typeof createRoot>;

  function Probe() {
    auth = useAuth();
    return null;
  }

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('fetch', fetchMock);
    navigate.mockReset();
    root = createRoot(document.createElement('div'));
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <AuthProvider>
            <Probe />
          </AuthProvider>
        </QueryClientProvider>,
      );
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    clearSession();
    clearMutations();
  });

  it('logs in, then lands on the OLDEST workspace (the seeded demo one)', async () => {
    const calls: string[] = [];
    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.endsWith('/auth/demo-login')) return Promise.resolve(json(200, AUTH));
      if (url.endsWith('/workspaces')) {
        return Promise.resolve(
          json(200, [
            workspace('newer', '2026-06-01T00:00:00.000Z'),
            workspace('demo', '2026-01-01T00:00:00.000Z'),
          ]),
        );
      }
      return Promise.resolve(json(401, { error: { code: 'UNAUTHORIZED', message: 'x' } }));
    });
    await act(async () => {
      await vi.waitFor(() => expect(auth?.status).toBe('guest'));
    });
    calls.length = 0;
    await act(async () => {
      await auth?.demoLogin(null);
    });
    expect(calls).toEqual(['POST /api/v1/auth/demo-login', 'GET /api/v1/workspaces']);
    const listCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/workspaces'));
    expect(new Headers(listCall?.[1]?.headers).get('Authorization')).toBe('Bearer demo-token');
    expect(getAccessToken()).toBe('demo-token');
    expect(navigate).toHaveBeenCalledWith('/w/demo', { replace: true });
  });

  it.each(['/login', '/register'])('ignores next=%s and lands on the workspace', async (next) => {
    fetchMock.mockImplementation((input) =>
      Promise.resolve(
        String(input).endsWith('/workspaces')
          ? json(200, [workspace('demo', '2026-01-01T00:00:00.000Z')])
          : json(200, AUTH),
      ),
    );
    await act(async () => {
      await auth?.demoLogin(next);
    });
    expect(auth?.landing).toBe('/w/demo');
    expect(navigate).toHaveBeenCalledWith('/w/demo', { replace: true });
    act(() => auth?.clearLanding());
    expect(auth?.landing).toBeNull();
  });
});
