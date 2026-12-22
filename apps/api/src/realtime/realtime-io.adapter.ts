import { type INestApplicationContext, Logger } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { SOCKET_PATH } from '@taskflow/shared';
import type { Redis } from 'ioredis';
import type { Server, ServerOptions } from 'socket.io';
import { createRedisClient } from '../cache/redis-client';
import { AppConfig } from '../config/app-config';
import { RedisRecovery } from './redis-recovery';

/** How long presence waits for the other instances before it falls back to its own sockets. */
const PEER_ANSWER_TIMEOUT_MS = 1_000;

/**
 * Socket.IO adapter that applies the HTTP CORS whitelist to the gateway (spec 10.1 S7):
 * `CORS_ORIGINS`, `credentials: true`, path `/socket.io`. Gateway decorators are static, so the
 * runtime config has to come in here. Installed by `configureApp`:
 *
 *   app.useWebSocketAdapter(new RealtimeIoAdapter(app));
 *
 * Only the HTTP long-polling transport is subject to CORS; browsers do not apply CORS to
 * WebSocket upgrades, which is fine because the handshake is authenticated with the access token
 * (not a cookie), so another origin cannot ride on the user's session.
 *
 * With `REDIS_URL` it also installs the Redis adapter (ADR-30), so rooms span several API
 * instances. Without it the in-memory adapter stays and nothing connects. When Redis is down,
 * every instance keeps serving its own sockets and broadcasts to the others are lost. The clients
 * do not notice that by themselves, their connection to the API is fine. So after the recovery
 * each instance closes its client connections: the browsers reconnect, join their boards again
 * (which checks access again) and refetch, exactly as after a network failure (US-RT-03).
 */
export class RealtimeIoAdapter extends IoAdapter {
  private readonly corsOrigins: string[];
  private readonly redisUrl: string | undefined;
  private readonly redisClients: Redis[] = [];
  private recovery: RedisRecovery | undefined;

  constructor(app: INestApplicationContext) {
    super(app);
    const { env } = app.get(AppConfig);
    this.corsOrigins = env.CORS_ORIGINS;
    this.redisUrl = env.REDIS_URL;
  }

  override createIOServer(port: number, options?: ServerOptions): Server {
    const server = super.createIOServer(port, {
      ...options,
      path: SOCKET_PATH,
      cors: { origin: this.corsOrigins, credentials: true },
    }) as Server;
    if (this.redisUrl) {
      server.adapter(this.createRedisAdapter(this.redisUrl));
      this.recovery = new RedisRecovery(this.redisClients, () => reconnectClients(server));
    }
    return server;
  }

  /** Nest calls it after every Socket.IO server was closed. */
  override async dispose(): Promise<void> {
    this.recovery?.stop();
    await super.dispose();
    for (const client of this.redisClients.splice(0)) {
      client.disconnect();
    }
  }

  private createRedisAdapter(url: string): ReturnType<typeof createAdapter> {
    const logger = new Logger('Redis');
    // A broadcast that cannot be sent now is worthless later: fail instead of queueing.
    const publisher = createRedisClient(url, 'socket-pub', logger, {
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
      commandTimeout: PEER_ANSWER_TIMEOUT_MS,
    });
    // The subscriptions wait for the connection, however long that takes.
    const subscriber = createRedisClient(url, 'socket-sub', logger, { maxRetriesPerRequest: null });
    this.redisClients.push(publisher, subscriber);
    ignoreRejections(publisher, ['publish']);
    ignoreRejections(subscriber, ['subscribe', 'psubscribe', 'unsubscribe', 'punsubscribe']);
    return createAdapter(publisher, subscriber, { requestsTimeout: PEER_ANSWER_TIMEOUT_MS });
  }
}

/**
 * Closes the transport, not the Socket.IO session: after `disconnectSockets()` a client does not
 * reconnect on its own. The clients spread their reconnects with a random delay.
 */
function reconnectClients(server: Server): void {
  for (const socket of server.of('/').sockets.values()) {
    socket.conn.close();
  }
}

type AsyncCommand = 'publish' | 'subscribe' | 'psubscribe' | 'unsubscribe' | 'punsubscribe';

/**
 * The Redis adapter drops the promises of these commands. During an outage or a shutdown they
 * reject, and an unhandled rejection ends the Node process. The outage itself is logged by
 * `createRedisClient`.
 */
function ignoreRejections(client: Redis, commands: readonly AsyncCommand[]): void {
  for (const name of commands) {
    const original = client[name].bind(client) as (...args: unknown[]) => Promise<unknown>;
    Object.assign(client, {
      [name]: (...args: unknown[]) => {
        const result = original(...args);
        result.catch(() => undefined);
        return result;
      },
    });
  }
}
