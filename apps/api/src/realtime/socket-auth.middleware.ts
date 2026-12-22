import type { Logger } from '@nestjs/common';
import type { SocketAuthErrorCode, SocketConnectErrorData, SocketData } from '@taskflow/shared';
import type { ExtendedError } from 'socket.io';
import type { AccessTokenService } from '../auth/access-token.service';
import { REALTIME_LIMITS } from './realtime.types';

/** `connect_error` message of every rejected handshake (spec 9.1). */
export const SOCKET_AUTH_ERROR_MESSAGE = 'UNAUTHORIZED';

/** Error passed to `next()`: the client receives `err.message` and `err.data` (spec 9.1). */
export function socketAuthError(code: SocketAuthErrorCode): ExtendedError {
  const data: SocketConnectErrorData = { code };
  return Object.assign(new Error(SOCKET_AUTH_ERROR_MESSAGE), { data });
}

/**
 * The raw access token from `handshake.auth.token` (spec 9.1), or null when missing / not a
 * string / oversized. A leading `Bearer ` is tolerated. Never logged.
 */
export function extractHandshakeToken(auth: unknown): string | null {
  if (typeof auth !== 'object' || auth === null) {
    return null;
  }
  const raw = (auth as Record<string, unknown>).token;
  if (typeof raw !== 'string') {
    return null;
  }
  const token = raw.startsWith('Bearer ') ? raw.slice('Bearer '.length).trim() : raw.trim();
  if (token.length === 0 || token.length > REALTIME_LIMITS.maxTokenLength) {
    return null;
  }
  return token;
}

/** The part of a socket the handshake check touches. */
export interface HandshakeSocket {
  id: string;
  handshake: { auth: unknown; headers: unknown; query: unknown; url: string };
  data: Partial<SocketData>;
}

/**
 * Nothing reads the handshake after this check, but the Redis adapter publishes it to the other
 * instances whenever one of them calls `fetchSockets()` (presence). So the token must not stay in
 * it, nor anything else a client may have sent a credential in: headers (`Cookie`,
 * `Authorization`) and the query string.
 */
function forgetCredentials(handshake: HandshakeSocket['handshake']): void {
  handshake.auth = {};
  handshake.headers = {};
  handshake.query = {};
  handshake.url = '';
}

type SocketMiddleware = (socket: HandshakeSocket, next: (err?: ExtendedError) => void) => void;

/**
 * `io.use` middleware: verifies the access token of the handshake (HS256, `JWT_ACCESS_SECRET`).
 * - valid -> `socket.data.userId = sub`, the token is erased from the handshake, connection
 *   accepted;
 * - expired -> `connect_error` `{ message: 'UNAUTHORIZED', data: { code: 'AUTH_TOKEN_EXPIRED' } }`
 *   (the client refreshes its token and reconnects, US-RT-03 AC3);
 * - missing / malformed / bad signature / wrong claims -> same error with `code: 'UNAUTHORIZED'`.
 *
 * The token is checked only here. A token that expires while the socket stays connected does not
 * disconnect it (spec 9.1, assumption A9): every `board:join` still goes through AccessService and
 * a removed member is forced out of the board rooms by the listener, so an expired token cannot be
 * used to gain access; it only lets an existing connection keep receiving what it already may see.
 */
export function createSocketAuthMiddleware(
  tokens: Pick<AccessTokenService, 'verify'>,
  logger: Pick<Logger, 'debug'>,
): SocketMiddleware {
  return (socket, next) => {
    const token = extractHandshakeToken(socket.handshake.auth);
    if (token === null) {
      logger.debug(`Handshake rejected (no token) socketId=${socket.id}`);
      next(socketAuthError('UNAUTHORIZED'));
      return;
    }
    tokens.verify(token).then(
      (result) => {
        if (result.ok) {
          socket.data.userId = result.user.id;
          forgetCredentials(socket.handshake);
          next();
          return;
        }
        logger.debug(`Handshake rejected (${result.reason} token) socketId=${socket.id}`);
        next(socketAuthError(result.reason === 'expired' ? 'AUTH_TOKEN_EXPIRED' : 'UNAUTHORIZED'));
      },
      () => {
        // verify() never rejects; fail closed if that ever changes.
        next(socketAuthError('UNAUTHORIZED'));
      },
    );
  };
}
