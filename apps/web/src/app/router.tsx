import { createBrowserRouter, Navigate } from 'react-router';
import { FullPageSpinner } from '../components/ui/Spinner';
import { GuestOnly, RequireAuth } from '../features/auth/guards';
import { LoginPage } from '../features/auth/LoginPage';
import { AppLayout } from './AppLayout';
import { AppRoot } from './AppRoot';
import { NotFoundPage } from './NotFoundPage';
import { RouteErrorPage } from './RouteErrorPage';

/**
 * Routes of spec 6.4. Agents swap a placeholder element for their page (additive edit only);
 * pages off the first screen are lazy-loaded to keep the initial bundle small (spec 10.2).
 *
 * - guest-only: /login, /register
 * - protected (`RequireAuth` + `AppLayout` header): everything under /w, /b, /invite, /invitations,
 *   /account
 */
export const router = createBrowserRouter([
  {
    element: <AppRoot />,
    errorElement: <RouteErrorPage />,
    // Shown while a lazy route (e.g. /register opened directly) loads on the first render.
    hydrateFallbackElement: <FullPageSpinner />,
    children: [
      {
        // Page render errors are caught here, so AuthProvider/SocketProvider above stay mounted.
        errorElement: <RouteErrorPage />,
        children: [
          { path: '/', element: <Navigate to="/w" replace /> },
          {
            element: <GuestOnly />,
            children: [
              { path: '/login', element: <LoginPage /> },
              {
                path: '/register',
                lazy: async () => ({
                  Component: (await import('../features/auth/RegisterPage')).RegisterPage,
                }),
              },
            ],
          },
          {
            path: '/auth/callback',
            lazy: async () => ({
              Component: (await import('../features/auth/OAuthCallbackPage')).OAuthCallbackPage,
            }),
          },
          {
            element: <RequireAuth />,
            children: [
              {
                element: <AppLayout />,
                children: [
                  {
                    path: '/w',
                    lazy: async () => ({
                      Component: (await import('../features/workspaces/WorkspaceListPage'))
                        .WorkspaceListPage,
                    }),
                  },
                  {
                    path: '/w/:workspaceId',
                    lazy: async () => ({
                      Component: (await import('../features/workspaces/WorkspaceBoardsPage'))
                        .WorkspaceBoardsPage,
                    }),
                  },
                  {
                    path: '/w/:workspaceId/settings',
                    lazy: async () => ({
                      Component: (await import('../features/workspaces/WorkspaceSettingsPage'))
                        .WorkspaceSettingsPage,
                    }),
                  },
                  {
                    path: '/w/:workspaceId/search',
                    lazy: async () => ({
                      Component: (await import('../features/search/WorkspaceSearchPage'))
                        .WorkspaceSearchPage,
                    }),
                  },
                  {
                    path: '/b/:boardId',
                    // Lazy: BoardPage and dnd-kit stay out of the initial bundle (spec 10.2).
                    lazy: async () => ({
                      Component: (await import('../features/boards/BoardPage')).BoardPage,
                    }),
                    children: [
                      {
                        path: 'c/:cardId',
                        // Lazy: the card modal is its own chunk (spec 10.2).
                        lazy: async () => ({
                          Component: (await import('../features/cards/CardModal')).CardModalRoute,
                        }),
                      },
                    ],
                  },
                  {
                    path: '/account',
                    lazy: async () => ({
                      Component: (await import('../features/auth/AccountPage')).AccountPage,
                    }),
                  },
                  {
                    path: '/invite/:token',
                    lazy: async () => ({
                      Component: (await import('../features/invitations/InviteAcceptPage'))
                        .InviteAcceptPage,
                    }),
                  },
                  {
                    path: '/invitations',
                    lazy: async () => ({
                      Component: (await import('../features/invitations/MyInvitationsPage'))
                        .MyInvitationsPage,
                    }),
                  },
                ],
              },
            ],
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
