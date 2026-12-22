import type { AddressInfo } from 'node:net';
import {
  type BoardJoinAck,
  type BoardLeaveAck,
  SOCKET_EVENTS,
  SOCKET_PATH,
  type SocketConnectErrorData,
  type SocketEnvelope,
} from '@taskflow/shared';
import { io, type Socket } from 'socket.io-client';
import type { TestApp } from './app';

/** A socket.io client; everything the server sends it is logged (see `waitForEvent`). */
export type TestSocket = Socket;

interface ReceivedEvent {
  name: string;
  envelope: SocketEnvelope<unknown>;
}

/** Events a socket received and the index up to which the test already consumed them. */
interface EventLog {
  events: ReceivedEvent[];
  cursor: number;
}

const logs = new WeakMap<TestSocket, EventLog>();
const openSockets = new Set<TestSocket>();

/** `app.listen(0)`: a random free port, so parallel runs never collide. Returns the base URL. */
export async function listen(t: TestApp): Promise<string> {
  await t.app.listen(0, '127.0.0.1');
  const { port } = t.server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

function newSocket(url: string, auth: Record<string, unknown>): TestSocket {
  const socket = io(url, {
    path: SOCKET_PATH,
    transports: ['websocket'],
    auth,
    reconnection: false,
    forceNew: true,
  });
  const log: EventLog = { events: [], cursor: 0 };
  logs.set(socket, log);
  socket.onAny((name: string, envelope: SocketEnvelope<unknown>) => {
    log.events.push({ name, envelope });
  });
  openSockets.add(socket);
  return socket;
}

/** Connects with `auth: { token }` and resolves once the handshake succeeded. */
export async function connectSocket(url: string, token: string): Promise<TestSocket> {
  const socket = newSocket(url, { token });
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', (error) => reject(error));
  });
  return socket;
}

export interface RejectedHandshake {
  message: string;
  data: SocketConnectErrorData | undefined;
}

/** Connects with an arbitrary `auth` object and resolves with the `connect_error` it provokes. */
export function connectExpectingRejection(
  url: string,
  auth: Record<string, unknown>,
): Promise<RejectedHandshake> {
  const socket = newSocket(url, auth);
  return new Promise<RejectedHandshake>((resolve, reject) => {
    socket.once('connect', () => reject(new Error('handshake was accepted')));
    socket.once('connect_error', (error: Error & { data?: SocketConnectErrorData }) => {
      resolve({ message: error.message, data: error.data });
      socket.close();
    });
  });
}

/** `board:join` and its ack. `boardId` is deliberately untyped so tests can send bad values. */
export function joinBoard(socket: TestSocket, boardId: unknown): Promise<BoardJoinAck> {
  return socket.timeout(2000).emitWithAck(SOCKET_EVENTS.BOARD_JOIN, { boardId });
}

export function leaveBoard(socket: TestSocket, boardId: unknown): Promise<BoardLeaveAck> {
  return socket.timeout(2000).emitWithAck(SOCKET_EVENTS.BOARD_LEAVE, { boardId });
}

function logOf(socket: TestSocket): EventLog {
  const log = logs.get(socket);
  if (!log) {
    throw new Error('Socket was not created by test/helpers/socket.ts');
  }
  return log;
}

const POLL_MS = 5;

/**
 * Resolves with the first not yet consumed event called `name` (events that arrived before the
 * call count, so there is no race between the HTTP request and the wait). Consumes everything up
 * to and including it. Rejects after `timeoutMs`.
 */
export async function waitForEvent<T = unknown>(
  socket: TestSocket,
  name: string,
  timeoutMs = 2000,
): Promise<SocketEnvelope<T>> {
  const log = logOf(socket);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const at = log.events.findIndex((event, index) => index >= log.cursor && event.name === name);
    if (at !== -1) {
      log.cursor = at + 1;
      return log.events[at]!.envelope as SocketEnvelope<T>;
    }
    if (Date.now() >= deadline) {
      const seen = pendingEvents(socket, { includeDerived: true }).join(', ') || 'none';
      throw new Error(`No "${name}" event within ${timeoutMs} ms (unconsumed: ${seen})`);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/**
 * Socket events derived from other mutations. Only the activity feed and presence (debounced, so
 * it arrives between any two other events) are hidden by default:
 * `notification:created` goes to user rooms, so it never clutters board-room asserts and
 * isolation checks on it must stay active.
 */
const DERIVED_SOCKET_EVENTS = new Set(['activity:created', 'presence:updated']);

/**
 * Names of the events received and not consumed yet (does not consume them). Derived events
 * (`activity:created`, `presence:updated`) are left out unless `{ includeDerived: true }`.
 */
export function pendingEvents(
  socket: TestSocket,
  options: { includeDerived?: boolean } = {},
): string[] {
  const log = logOf(socket);
  return log.events
    .slice(log.cursor)
    .map((event) => event.name)
    .filter((name) => options.includeDerived === true || !DERIVED_SOCKET_EVENTS.has(name));
}

/** Marks everything received so far as consumed. */
export function clearEvents(socket: TestSocket): void {
  const log = logOf(socket);
  log.cursor = log.events.length;
}

/**
 * Quiet-window assertion: no event (or no event called `name`) is waiting or arrives within `ms`.
 * Prefer a sentinel mutation when the exact order matters; this is for "nothing at all" cases.
 */
export async function expectNoEvent(socket: TestSocket, ms = 250, name?: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
  const pending = pendingEvents(socket, { includeDerived: name !== undefined }).filter(
    (event) => name === undefined || event === name,
  );
  expect(pending).toEqual([]);
}

/** Closes every socket created through this module (call in `afterEach` / `afterAll`). */
export function closeAllSockets(): void {
  for (const socket of openSockets) {
    socket.removeAllListeners();
    socket.close();
  }
  openSockets.clear();
}
