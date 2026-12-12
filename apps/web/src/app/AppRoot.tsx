import { Outlet } from 'react-router';
import { AuthProvider } from '../features/auth/AuthProvider';
import { SocketProvider } from './SocketProvider';

/**
 * Root route element. AuthProvider and SocketProvider live INSIDE the router (not in
 * `providers.tsx`) because AuthProvider navigates; Query/I18n/Toast stay above it.
 */
export function AppRoot() {
  return (
    <AuthProvider>
      <SocketProvider>
        <Outlet />
      </SocketProvider>
    </AuthProvider>
  );
}
