import { type ConnectionState, useConnectionState } from '../../app/SocketProvider';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import type { BoardJoinState } from './board-rooms';
import { useOnlineStatus } from './use-online-status';

type RealtimeStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

/** "connected" means what matters to the user: this board's live updates are arriving. */
function realtimeStatus(
  joinState: BoardJoinState,
  connection: ConnectionState,
  online: boolean,
): RealtimeStatus {
  if (!online || connection === 'disconnected') {
    return 'offline';
  }
  if (joinState === 'joined' && connection === 'connected') {
    return 'connected';
  }
  return joinState === 'rejoining' ? 'reconnecting' : 'connecting';
}

const STYLES: Record<RealtimeStatus, { box: string; dot: string }> = {
  connected: { box: 'text-slate-600', dot: 'bg-green-600' },
  connecting: { box: 'bg-slate-100 text-slate-700', dot: 'bg-slate-500 motion-safe:animate-pulse' },
  reconnecting: {
    box: 'bg-amber-50 text-amber-900 ring-1 ring-amber-200',
    dot: 'bg-amber-500 motion-safe:animate-pulse',
  },
  offline: { box: 'bg-red-50 text-red-800 ring-1 ring-red-200', dot: 'bg-red-600' },
};

/**
 * Live-update status of the board (US-RT-03 AC2). Purely informative: actions are never
 * blocked (they go through REST; the board is refetched after reconnecting). Announced politely
 * to screen readers; the "connected" text is visible from `sm` up only (the dot stays).
 */
export function ConnectionIndicator({ joinState }: { joinState: BoardJoinState }) {
  const t = useT();
  const connection = useConnectionState();
  const online = useOnlineStatus();
  const status = realtimeStatus(joinState, connection, online);
  const { box, dot } = STYLES[status];
  return (
    <div
      role="status"
      aria-live="polite"
      title={t(`realtime.connection.${status}Hint`)}
      className={cn(
        'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium',
        box,
      )}
    >
      <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', dot)} />
      <span className={cn(status === 'connected' && 'sr-only sm:not-sr-only')}>
        {t(`realtime.connection.${status}`)}
      </span>
    </div>
  );
}
