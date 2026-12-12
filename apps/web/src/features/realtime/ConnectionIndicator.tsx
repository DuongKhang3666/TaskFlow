import { useState } from 'react';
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

/** Offline still reads "Reconnecting…" (US-RT-03 AC2, §11.4 R6); only the style and hint differ. */
const LABEL_KEY = {
  connected: 'realtime.connection.connected',
  connecting: 'realtime.connection.connecting',
  reconnecting: 'realtime.connection.reconnecting',
  offline: 'realtime.connection.reconnecting',
} as const;

const HINT_KEY = {
  connected: 'realtime.connection.connectedHint',
  connecting: 'realtime.connection.connectingHint',
  reconnecting: 'realtime.connection.reconnectingHint',
  offline: 'realtime.connection.offlineHint',
} as const;

/**
 * `initial`: nothing announced yet (opening the board is not news); `quiet`: first connected,
 * still silent; `live`: the status changed after that, every change is announced.
 */
type AnnouncePhase = 'initial' | 'quiet' | 'live';

/**
 * Live-update status of the board (US-RT-03 AC2). Purely informative: actions are never
 * blocked (they go through REST; the board is refetched after reconnecting). Screen readers get
 * the label + hint as text and a polite live region that stays silent until the status changes
 * after the first successful connection.
 */
export function ConnectionIndicator({ joinState }: { joinState: BoardJoinState }) {
  const t = useT();
  const connection = useConnectionState();
  const online = useOnlineStatus();
  const status = realtimeStatus(joinState, connection, online);
  const [phase, setPhase] = useState<AnnouncePhase>('initial');
  // Adjusting state from the current render (React "storing information from previous renders").
  if (phase === 'initial' && status === 'connected') {
    setPhase('quiet');
  } else if (phase === 'quiet' && status !== 'connected') {
    setPhase('live');
  }
  const label = t(LABEL_KEY[status]);
  const hint = t(HINT_KEY[status]);
  const { box, dot } = STYLES[status];
  return (
    <div
      title={hint}
      className={cn(
        'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium',
        box,
      )}
    >
      <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', dot)} />
      <span aria-hidden="true" className={cn(status === 'connected' && 'hidden sm:inline')}>
        {label}
      </span>
      <span className="sr-only">{label}</span>
      <span className="sr-only">{hint}</span>
      <span role="status" aria-live="polite" className="sr-only">
        {phase === 'live' ? label : null}
      </span>
    </div>
  );
}
