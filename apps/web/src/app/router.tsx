import { createBrowserRouter, Navigate } from 'react-router';
import { FullPageSpinner } from '../components/ui/Spinner';
import { GuestOnly, RequireAuth } from '../features/auth/guards';
import { LoginPage } from '../features/auth/LoginPage';
import { AppLayout } from './AppLayout';
import { AppRoot } from './AppRoot';
import { NotFoundPage } from './NotFoundPage';
import { PlaceholderPage } from './PlaceholderPage';
import { RouteErrorPage } from './RouteErrorPage';

/**
 * Routes of spec 6.4. Agents swap a placeholder element for their page (additive edit only);
 * pages off the first screen are lazy-loaded to keep the initial bundle small (spec 10.2).
 *
 * - guest-only: /login, /register
 * - protected (`RequireAuth` + `AppLayout` header): everything under /w, /b, /invite, /invitations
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
                    element: <PlaceholderPage titleKey="placeholder.pages.workspaces" />,
                  },
                  {
                    path: '/w/:workspaceId',
                    element: <PlaceholderPage titleKey="placeholder.pages.workspaceBoards" />,
                  },
                  {
                    path: '/w/:workspaceId/settings',
                    element: <PlaceholderPage titleKey="placeholder.pages.workspaceSettings" />,
                  },
                  {
                    path: '/w/:workspaceId/search',
                    element: <PlaceholderPage titleKey="placeholder.pages.workspaceSearch" />,
                  },
                  {
                    path: '/b/:boardId',
                    // Lazy: BoardPage and dnd-kit stay out of the initial bundle (spec 10.2).
                    lazy: async () => ({
                      Component: (await import('../features/boards/BoardPage')).BoardPage,
                    }),
                    children: [{ path: 'c/:cardId', element: null }],
                  },
                  {
                    path: '/invite/:token',
                    element: <PlaceholderPage titleKey="placeholder.pages.inviteAccept" />,
                  },
                  {
                    path: '/invitations',
                    element: <PlaceholderPage titleKey="placeholder.pages.myInvitations" />,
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
