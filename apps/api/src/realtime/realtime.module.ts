import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BoardAccessTracker } from './board-access-tracker';
import { RealtimeBroadcaster } from './realtime-broadcaster';
import { RealtimeGateway } from './realtime.gateway';
import { RealtimeListener } from './realtime.listener';
import {
  DEFAULT_ROOM_SWEEP_INTERVAL_MS,
  ROOM_SWEEP_INTERVAL_MS,
  RoomSweeper,
} from './room-sweeper';

/**
 * Socket.IO gateway + listener (spec 6.3, 9). Core modules never import this module: they emit
 * domain events and RealtimeListener broadcasts them. Access checks go through the global
 * AccessService; the handshake uses AccessTokenService exported by AuthModule.
 */
@Module({
  imports: [AuthModule],
  providers: [
    BoardAccessTracker,
    RealtimeGateway,
    { provide: RealtimeBroadcaster, useExisting: RealtimeGateway },
    RealtimeListener,
    { provide: ROOM_SWEEP_INTERVAL_MS, useValue: DEFAULT_ROOM_SWEEP_INTERVAL_MS },
    RoomSweeper,
  ],
})
export class RealtimeModule {}
