import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { SOCKET_PATH } from '@taskflow/shared';
import type { Server, ServerOptions } from 'socket.io';
import { AppConfig } from '../config/app-config';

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
 */
export class RealtimeIoAdapter extends IoAdapter {
  private readonly corsOrigins: string[];

  constructor(app: INestApplicationContext) {
    super(app);
    this.corsOrigins = app.get(AppConfig).env.CORS_ORIGINS;
  }

  override createIOServer(port: number, options?: ServerOptions): Server {
    return super.createIOServer(port, {
      ...options,
      path: SOCKET_PATH,
      cors: { origin: this.corsOrigins, credentials: true },
    }) as Server;
  }
}
