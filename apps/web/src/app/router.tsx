import { createBrowserRouter, Navigate, Outlet } from 'react-router';
import { NotFoundPage } from './NotFoundPage';
import { PlaceholderPage } from './PlaceholderPage';

/**
 * Routes of spec 6.4. Agents swap a placeholder element for their page (additive edit only).
 * Guards (RequireAuth / guest-only) are added by frontend-shell in WP 1.2.
 */
export const router = createBrowserRouter([
  {
    element: <Outlet />,
    children: [
      { path: '/', element: <Navigate to="/w" replace /> },
      { path: '/login', element: <PlaceholderPage titleKey="placeholder.pages.login" /> },
      { path: '/register', element: <PlaceholderPage titleKey="placeholder.pages.register" /> },
      {
        path: '/auth/callback',
        element: <PlaceholderPage titleKey="placeholder.pages.oauthCallback" />,
      },
      { path: '/w', element: <PlaceholderPage titleKey="placeholder.pages.workspaces" /> },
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
        element: <PlaceholderPage titleKey="placeholder.pages.board" />,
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
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
