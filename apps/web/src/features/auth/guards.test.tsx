import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContextValue } from './AuthProvider';
import { GuestOnly } from './guards';

const auth = vi.hoisted(() => ({
  current: { status: 'authenticated', landing: null as string | null, clearLanding: vi.fn() },
}));
vi.mock('./AuthProvider', () => ({
  useAuth: () => auth.current as unknown as AuthContextValue,
}));

let root: Root;

async function visit(url: string) {
  const router = createMemoryRouter(
    [
      {
        element: <GuestOnly />,
        children: [
          { path: '/login', element: null },
          { path: '/register', element: null },
        ],
      },
      { path: '*', element: null },
    ],
    { initialEntries: [url] },
  );
  await act(async () =>
    root.render(
      <StrictMode>
        <RouterProvider router={router} />
      </StrictMode>,
    ),
  );
  return router.state.location.pathname;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  auth.current = { status: 'authenticated', landing: null, clearLanding: vi.fn() };
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

describe('GuestOnly for a signed-in user', () => {
  it.each([
    ['/login', '/w'],
    ['/login?next=%2Fb%2F1', '/b/1'],
    ['/login?next=%2Flogin', '/w'],
    ['/login?next=%2Fregister', '/w'],
    ['/register?next=%2Flogin%3Fnext%3D%252Fregister', '/w'],
  ])('%s goes to %s', async (url, target) => {
    expect(await visit(url)).toBe(target);
  });

  it('prefers the demo landing and forgets it on the way out', async () => {
    auth.current.landing = '/w/demo';
    expect(await visit('/login')).toBe('/w/demo');
    expect(auth.current.clearLanding).toHaveBeenCalled();
  });
});

it('GuestOnly keeps a guest on the page', async () => {
  auth.current.status = 'guest';
  expect(await visit('/login?next=%2Fw')).toBe('/login');
});
