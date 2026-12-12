import {
  type ClientToServerEvents,
  SOCKET_PATH,
  type ServerToClientEvents,
} from '@taskflow/shared';
import { io, type Socket } from 'socket.io-client';
import { env } from './env';

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * Creates the single Socket.IO client (spec 9.1). `getToken` is read on every (re)connect so a
 * refreshed access token is used automatically. Call `connect()` after login, `disconnect()` on logout.
 */
export function createSocket(getToken: () => string | null): AppSocket {
  return io(env.VITE_SOCKET_URL || '/', {
    path: SOCKET_PATH,
    autoConnect: false,
    withCredentials: true,
    auth: (cb) => cb({ token: getToken() ?? '' }),
  });
}
