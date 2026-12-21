import type { BoardJoinAck } from '@taskflow/shared';
import type { AppSocket } from '../../lib/socket';

/**
 * Board room membership of the ONE tab socket (spec 9.2, US-RT-03). React-free.
 *
 * - Ref-counted per board: `board:join` when the first user retains it, `board:leave` when the
 *   last releases it. The leave is deferred by a tick so a StrictMode remount (or a quick
 *   re-render with the same board) keeps the room instead of leave + join racing on the server.
 * - Re-joins every retained board on each (re)connect.
 * - Ack handling: `NOT_FOUND` -> `not-found` (board gone / no access); `RATE_LIMITED`,
 *   `INTERNAL_ERROR` and an ack timeout are transient -> retry with exponential backoff, the
 *   board stays open; `VALIDATION_ERROR` is a client bug -> reported through `warn`, no retry.
 * - Holds who is viewing each joined board (`presence:updated`, US-RT-05). It lives here because it
 *   has exactly the lifetime of the membership: the event may arrive before the join ack, it is
 *   worthless after a disconnect, and it goes away with the room.
 */

/**
 * - `joining`: first join in progress (the board GET waits for it, see BoardPage).
 * - `joined`: in the room, events arrive.
 * - `unavailable`: never joined yet and cannot right now (offline, transient error, retrying).
 * - `rejoining`: was joined, lost the room (disconnect / transient error) and is retrying.
 * - `not-found`: the server refused the board (deleted or no access).
 */
export type BoardJoinState = 'joining' | 'joined' | 'unavailable' | 'rejoining' | 'not-found';

export interface BoardRoomCallbacks {
  /** After every successful join (first and re-joins). `ackAt` = when the ack arrived. */
  onJoined?: (info: { ackAt: number }) => void;
  /** `NOT_FOUND` ack (board deleted / access lost, e.g. while disconnected). */
  onNotFound?: () => void;
  /** `VALIDATION_ERROR` ack: a bug, not a user-facing state. */
  warn?: (message: string) => void;
}

export const JOIN_ACK_TIMEOUT_MS = 5000;
export const JOIN_RETRY_BASE_MS = 1000;
export const JOIN_RETRY_MAX_MS = 30_000;

type Timer = ReturnType<typeof setTimeout>;

interface RoomEntry {
  boardId: string;
  refs: number;
  state: BoardJoinState;
  everJoined: boolean;
  joinedAt: number;
  /** Bumped to invalidate outstanding acks and retries. */
  seq: number;
  attempt: number;
  retryTimer: Timer | null;
  leaveTimer: Timer | null;
  subscribers: Set<BoardRoomCallbacks>;
  /** User ids of the last `presence:updated` of this connection. */
  viewers: readonly string[];
}

interface RoomManager {
  socket: AppSocket;
  entries: Map<string, RoomEntry>;
  listeners: Set<() => void>;
}

const managers = new WeakMap<AppSocket, RoomManager>();

const noop = () => undefined;
const NOBODY: readonly string[] = [];

function notify(manager: RoomManager): void {
  manager.listeners.forEach((listener) => listener());
}

function setState(manager: RoomManager, entry: RoomEntry, state: BoardJoinState): void {
  if (entry.state !== state) {
    entry.state = state;
    notify(manager);
  }
}

function clearRetry(entry: RoomEntry): void {
  if (entry.retryTimer) {
    clearTimeout(entry.retryTimer);
    entry.retryTimer = null;
  }
}

function isCurrent(manager: RoomManager, entry: RoomEntry, seq: number): boolean {
  return manager.entries.get(entry.boardId) === entry && entry.seq === seq;
}

/** Waiting state of a board that is not (or no longer) in its room. */
function notJoinedState(entry: RoomEntry): BoardJoinState {
  return entry.everJoined ? 'rejoining' : 'unavailable';
}

function retryLater(manager: RoomManager, entry: RoomEntry): void {
  setState(manager, entry, notJoinedState(entry));
  clearRetry(entry);
  const base = Math.min(JOIN_RETRY_BASE_MS * 2 ** entry.attempt, JOIN_RETRY_MAX_MS);
  entry.attempt += 1;
  // Jitter (50-100 %) so many tabs refused at once do not retry in lockstep.
  const delay = base / 2 + Math.random() * (base / 2);
  entry.retryTimer = setTimeout(() => {
    entry.retryTimer = null;
    if (manager.entries.get(entry.boardId) === entry && manager.socket.connected) {
      join(manager, entry);
    }
  }, delay);
}

function join(manager: RoomManager, entry: RoomEntry): void {
  const { socket } = manager;
  if (!socket.connected) {
    return; // the `connect` handler joins again
  }
  clearRetry(entry);
  entry.seq += 1;
  const seq = entry.seq;
  const { boardId } = entry;
  socket
    .timeout(JOIN_ACK_TIMEOUT_MS)
    .emit('board:join', { boardId }, (error: Error | null, ack: BoardJoinAck) => {
      if (!isCurrent(manager, entry, seq)) {
        // Released meanwhile: if the server let us in after our leave, leave again.
        if (!error && ack.ok && !manager.entries.has(boardId) && socket.connected) {
          socket.emit('board:leave', { boardId }, noop);
        }
        return;
      }
      if (error) {
        retryLater(manager, entry); // no ack in time
        return;
      }
      if (ack.ok) {
        entry.attempt = 0;
        entry.everJoined = true;
        entry.joinedAt = Date.now();
        setState(manager, entry, 'joined');
        const info = { ackAt: entry.joinedAt };
        entry.subscribers.forEach((subscriber) => subscriber.onJoined?.(info));
        return;
      }
      switch (ack.error.code) {
        case 'NOT_FOUND':
          clearRetry(entry);
          entry.viewers = NOBODY;
          setState(manager, entry, 'not-found');
          entry.subscribers.forEach((subscriber) => subscriber.onNotFound?.());
          return;
        case 'RATE_LIMITED':
        case 'INTERNAL_ERROR':
          retryLater(manager, entry);
          return;
        case 'VALIDATION_ERROR':
          setState(manager, entry, notJoinedState(entry));
          entry.subscribers.forEach((subscriber) =>
            subscriber.warn?.(`board:join rejected: ${ack.error.message}`),
          );
          return;
      }
    });
}

function getManager(socket: AppSocket): RoomManager {
  const existing = managers.get(socket);
  if (existing) {
    return existing;
  }
  const manager: RoomManager = { socket, entries: new Map(), listeners: new Set() };
  managers.set(socket, manager);
  // Intentional exception to "clean up every listener": exactly one connect / disconnect /
  // presence listener per socket, living as long as the socket itself (the manager is held in a WeakMap).
  socket.on('connect', () => {
    manager.entries.forEach((entry) => {
      if (entry.state !== 'not-found') {
        entry.attempt = 0;
        join(manager, entry);
      }
    });
    notify(manager);
  });
  socket.on('disconnect', () => {
    manager.entries.forEach((entry) => {
      entry.seq += 1; // acks of the old connection are meaningless now
      clearRetry(entry);
      entry.viewers = NOBODY;
      if (entry.state !== 'not-found') {
        entry.state = notJoinedState(entry);
      }
    });
    notify(manager);
  });
  // The whole list each time: applying it twice or out of an echo rule changes nothing.
  socket.on('presence:updated', ({ data }) => {
    const entry = manager.entries.get(data.boardId);
    if (entry) {
      entry.viewers = data.userIds;
      notify(manager);
    }
  });
  return manager;
}

/**
 * Keeps `board:{boardId}` joined until the returned release function is called.
 * `callbacks.onJoined` also runs (asynchronously) when the room is already joined.
 */
export function retainBoardRoom(
  socket: AppSocket,
  boardId: string,
  callbacks: BoardRoomCallbacks = {},
): () => void {
  const manager = getManager(socket);
  let entry = manager.entries.get(boardId);
  if (entry) {
    entry.refs += 1;
    if (entry.leaveTimer) {
      clearTimeout(entry.leaveTimer);
      entry.leaveTimer = null;
    }
    if (entry.state === 'joined') {
      const info = { ackAt: entry.joinedAt };
      queueMicrotask(() => callbacks.onJoined?.(info));
    }
  } else {
    entry = {
      boardId,
      refs: 1,
      state: socket.connected ? 'joining' : 'unavailable',
      everJoined: false,
      joinedAt: 0,
      seq: 0,
      attempt: 0,
      retryTimer: null,
      leaveTimer: null,
      subscribers: new Set(),
      viewers: NOBODY,
    };
    manager.entries.set(boardId, entry);
    join(manager, entry);
    notify(manager);
  }
  const current = entry;
  current.subscribers.add(callbacks);

  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    current.subscribers.delete(callbacks);
    current.refs -= 1;
    if (current.refs > 0) {
      return;
    }
    current.leaveTimer = setTimeout(() => {
      current.leaveTimer = null;
      if (current.refs > 0 || manager.entries.get(boardId) !== current) {
        return;
      }
      manager.entries.delete(boardId);
      current.seq += 1;
      clearRetry(current);
      if (socket.connected) {
        socket.emit('board:leave', { boardId }, noop);
      }
      notify(manager);
    }, 0);
  };
}

/** Join state of a board; a board nobody retained yet reports what retaining it would start with. */
export function getBoardRoomState(socket: AppSocket, boardId: string): BoardJoinState {
  return (
    managers.get(socket)?.entries.get(boardId)?.state ??
    (socket.connected ? 'joining' : 'unavailable')
  );
}

/** User ids with the board open right now, this user included (stable array between changes). */
export function getBoardViewers(socket: AppSocket, boardId: string): readonly string[] {
  return managers.get(socket)?.entries.get(boardId)?.viewers ?? NOBODY;
}

/** Change notifications for `useSyncExternalStore` (join states, viewers, connect/disconnect). */
export function subscribeBoardRooms(socket: AppSocket, listener: () => void): () => void {
  const manager = getManager(socket);
  manager.listeners.add(listener);
  return () => {
    manager.listeners.delete(listener);
  };
}
