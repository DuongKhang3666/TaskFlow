import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useAuth } from '../features/auth/AuthProvider';
import { refreshSession } from '../lib/api-client';
import { getAccessToken, subscribeSession } from '../lib/auth-session';
import { type AppSocket, createSocket } from '../lib/socket';
import { createSocketRetryGate } from '../lib/socket-retry';

/**
 * `connected`: handshake done. `reconnecting`: connecting for the first time or retrying after a drop.
 * `disconnected`: not connected and not retrying (logged out, or gave up).
 */
export type ConnectionState = 'connected' | 'reconnecting' | 'disconnected';

interface SocketContextValue {
  socket: AppSocket;
  connectionState: ConnectionState;
}

const SocketContext = createContext<SocketContextValue | null>(null);

/** Refresh-and-reconnect attempts after an `AUTH_TOKEN_EXPIRED` handshake error, reset on connect. */
const MAX_AUTH_RECONNECTS = 2;
/** Backoff before reconnecting after the server closed the connection on purpose. */
const SERVER_DROP_BASE_DELAY_MS = 1000;
const SERVER_DROP_MAX_DELAY_MS = 15_000;
const STABLE_CONNECTION_MS = 10_000;

function handshakeCode(error: Error): string | undefined {
  return (error as { data?: { code?: string } }).data?.code;
}

/**
 * Owns the ONE Socket.IO client (spec 9.1): connected while the user is authenticated, disconnected
 * on logout. The handshake reads the newest access token on every (re)connect. Board / notification
 * subscriptions are built on top of `useSocket()` by other features.
 */
export function SocketProvider({ children }: { children: ReactNode }) {
  const { status, user } = useAuth();
  const userId = user?.id ?? null;
  const [socket] = useState(() => createSocket(getAccessToken));
  // `idle` = no event seen yet since the provider mounted (first connection attempt).
  const [rawState, setConnectionState] = useState<ConnectionState | 'idle'>('idle');
  const authReconnects = useRef(0);
  const serverDrops = useRef(0);
  /** After an `UNAUTHORIZED` handshake: one reconnect is tried when a DIFFERENT access token appears. */
  const [retryGate] = useState(createSocketRetryGate);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stableTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (retryTimer.current) clearTimeout(retryTimer.current);
    if (stableTimer.current) clearTimeout(stableTimer.current);
    retryTimer.current = null;
    stableTimer.current = null;
  }, []);

  useEffect(() => {
    const onConnect = () => {
      authReconnects.current = 0;
      retryGate.reset();
      setConnectionState('connected');
      // Only a connection that survives a while resets the backoff of server-side drops.
      stableTimer.current = setTimeout(() => {
        serverDrops.current = 0;
      }, STABLE_CONNECTION_MS);
    };
    const onDisconnect = (reason: string) => {
      clearTimers();
      if (reason === 'io client disconnect') {
        setConnectionState('idle');
        return;
      }
      if (reason === 'io server disconnect') {
        // The server dropped us on purpose and socket.io will not retry by itself: back off.
        const delay = Math.min(
          SERVER_DROP_BASE_DELAY_MS * 2 ** serverDrops.current,
          SERVER_DROP_MAX_DELAY_MS,
        );
        serverDrops.current += 1;
        retryTimer.current = setTimeout(() => {
          if (getAccessToken() !== null) {
            socket.connect(); // never connect without a session (logout / user switch)
          }
        }, delay);
      }
      setConnectionState('reconnecting');
    };
    const onConnectError = (error: Error) => {
      const code = handshakeCode(error);
      if (code === 'UNAUTHORIZED') {
        // The token is missing or invalid, not merely expired: refreshing here cannot help. Give up
        // for now; the first new token (a refresh or login elsewhere) earns ONE more attempt.
        retryGate.reject(getAccessToken());
        socket.disconnect();
        setConnectionState('disconnected');
        return;
      }
      if (code === 'AUTH_TOKEN_EXPIRED' && authReconnects.current < MAX_AUTH_RECONNECTS) {
        authReconnects.current += 1;
        setConnectionState('reconnecting');
        refreshSession().then(
          () => socket.connect(),
          () => setConnectionState('disconnected'), // a fatal refresh error also logs the user out
        );
        return;
      }
      setConnectionState(socket.active ? 'reconnecting' : 'disconnected');
    };
    const onReconnectAttempt = () => setConnectionState('reconnecting');
    const onReconnectFailed = () => setConnectionState('disconnected');

    const stopSession = subscribeSession((auth) => {
      if (retryGate.shouldRetry(auth?.accessToken ?? null)) {
        setConnectionState('reconnecting');
        socket.connect();
      }
    });

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.io.on('reconnect_attempt', onReconnectAttempt);
    socket.io.on('reconnect_failed', onReconnectFailed);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.io.off('reconnect_attempt', onReconnectAttempt);
      socket.io.off('reconnect_failed', onReconnectFailed);
      stopSession();
      clearTimers();
    };
  }, [socket, retryGate, clearTimers]);

  useEffect(() => {
    clearTimers(); // a pending retry belongs to the previous session
    retryGate.reset(); // and so does a spent retry attempt
    if (status === 'authenticated') {
      socket.connect();
    } else {
      socket.disconnect();
    }
    return () => {
      clearTimers();
      socket.disconnect();
    };
  }, [status, userId, socket, retryGate, clearTimers]);

  // Logged out => never connected; logged in but nothing heard yet => still connecting.
  const connectionState: ConnectionState =
    status !== 'authenticated' ? 'disconnected' : rawState === 'idle' ? 'reconnecting' : rawState;
  const value = { socket, connectionState };
  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}

function useSocketContext(): SocketContextValue {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error('useSocket must be used inside <SocketProvider>');
  }
  return context;
}

/** The shared socket (stable identity). Subscribe in effects and clean up with `socket.off`. */
export function useSocket(): AppSocket {
  return useSocketContext().socket;
}

export function useConnectionState(): ConnectionState {
  return useSocketContext().connectionState;
}
