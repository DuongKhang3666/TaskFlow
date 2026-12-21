/**
 * Real Socket.IO round trip without a database: the actual gateway, listener, adapter (CORS) and
 * AccessTokenService over a listening HTTP server, with `socket.io-client` sockets. Only
 * AccessService is replaced by an in-memory membership table. Domain events are emitted through
 * DomainEvents exactly like core services do after a commit.
 */
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type INestApplication, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import type {
  BoardDto,
  CardSummaryDto,
  ClientToServerEvents,
  ListDto,
  ServerToClientEventName,
  ServerToClientEvents,
  SocketConnectErrorData,
} from '@taskflow/shared';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import { AccessService } from '../access/access.service';
import type { BoardAccess } from '../access/access.types';
import { AccessTokenService } from '../auth/access-token.service';
import { AppError } from '../common/errors/app-error';
import { AppConfig, loadAppConfig } from '../config/app-config';
import { DOMAIN_EVENTS, type BaseDomainEvent } from '../events/domain-events';
import { DomainEvents } from '../events/domain-events.service';
import { EventsModule } from '../events/events.module';
import { BoardAccessTracker } from './board-access-tracker';
import { RealtimeBroadcaster } from './realtime-broadcaster';
import { RealtimeIoAdapter } from './realtime-io.adapter';
import { RealtimeGateway } from './realtime.gateway';
import { RealtimeListener } from './realtime.listener';

type Client = ClientSocket<ServerToClientEvents, ClientToServerEvents>;

const SECRET = 'realtime-socket-spec-secret-0123456789abcdef';
const ALLOWED_ORIGIN = 'http://localhost:5173';
const AT = '2026-12-12T08:30:00.000Z';

const U = {
  an: '10000000-0000-4000-8000-00000000000a',
  binh: '10000000-0000-4000-8000-00000000000b',
  outsider: '10000000-0000-4000-8000-00000000000c',
};
const W = '20000000-0000-4000-8000-000000000001';
const B1 = '30000000-0000-4000-8000-000000000001';
const B2 = '30000000-0000-4000-8000-000000000002';
const LIST = '40000000-0000-4000-8000-000000000001';

/** In-memory replacement of AccessService.forBoard: board -> workspace, workspace -> members. */
class FakeAccess {
  readonly boards = new Map<string, string>([
    [B1, W],
    [B2, W],
  ]);
  readonly members = new Map<string, Set<string>>([[W, new Set([U.an, U.binh])]]);

  forBoard(userId: string, boardId: string): Promise<BoardAccess> {
    const workspaceId = this.boards.get(boardId);
    if (!workspaceId || !this.members.get(workspaceId)?.has(userId)) {
      return Promise.reject(AppError.notFound());
    }
    return Promise.resolve({ userId, workspaceId, role: 'MEMBER', boardId, createdById: null });
  }

  assert(): void {}
}

function base(boardId: string | null, eventId: string): BaseDomainEvent {
  return {
    eventId,
    actorId: U.an,
    clientMutationId: 'mutation-1',
    workspaceId: W,
    boardId,
    occurredAt: AT,
  };
}

function listDto(boardId: string): ListDto {
  return {
    id: LIST,
    boardId,
    title: 'QA',
    color: 'BLUE',
    position: 'a0',
    createdAt: AT,
    updatedAt: AT,
  };
}

function cardDto(boardId: string): CardSummaryDto {
  return {
    id: '50000000-0000-4000-8000-000000000001',
    boardId,
    listId: LIST,
    title: 'Login page',
    position: 'a0',
    dueAt: null,
    completedAt: null,
    assigneeIds: [],
    labelIds: [],
    commentCount: 0,
    attachmentCount: 0,
    checklistTotal: 0,
    checklistDone: 0,
    hasDescription: false,
    createdById: U.an,
    createdAt: AT,
    updatedAt: AT,
  };
}

describe('Realtime over a real Socket.IO server', () => {
  let app: INestApplication;
  let url: string;
  let jwt: JwtService;
  let events: DomainEvents;
  let emitter: EventEmitter2;
  const access = new FakeAccess();
  const clients: Client[] = [];

  beforeAll(async () => {
    const config = loadAppConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://unused:unused@localhost:5432/unused',
      WEB_URL: ALLOWED_ORIGIN,
      CORS_ORIGINS: ALLOWED_ORIGIN,
      JWT_ACCESS_SECRET: SECRET,
    });
    const moduleRef = await Test.createTestingModule({
      imports: [
        EventsModule,
        JwtModule.register({
          secret: SECRET,
          signOptions: { algorithm: 'HS256' },
          verifyOptions: { algorithms: ['HS256'] },
        }),
      ],
      providers: [
        { provide: AppConfig, useValue: config },
        { provide: AccessService, useValue: access },
        AccessTokenService,
        BoardAccessTracker,
        RealtimeGateway,
        { provide: RealtimeBroadcaster, useExisting: RealtimeGateway },
        RealtimeListener,
      ],
    }).compile();

    app = moduleRef.createNestApplication({ logger: false });
    app.useWebSocketAdapter(new RealtimeIoAdapter(app));
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    url = `http://127.0.0.1:${port}`;
    jwt = app.get(JwtService);
    events = app.get(DomainEvents);
    emitter = app.get(EventEmitter2);
  });

  afterEach(() => {
    for (const client of clients.splice(0)) {
      client.disconnect();
    }
  });

  afterAll(async () => {
    await app.close();
  });

  function token(userId: string, expired = false): string {
    const now = Math.floor(Date.now() / 1000);
    return jwt.sign(
      {
        sub: userId,
        email: 'user@taskflow.test',
        iat: now - 3600,
        exp: expired ? now - 60 : now + 900,
      },
      { secret: SECRET },
    );
  }

  function client(auth: Record<string, unknown>): Client {
    const socket: Client = io(url, {
      path: '/socket.io',
      auth,
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    clients.push(socket);
    return socket;
  }

  function connected(userId: string): Promise<Client> {
    const socket = client({ token: token(userId) });
    return new Promise((resolve, reject) => {
      socket.once('connect', () => resolve(socket));
      socket.once('connect_error', reject);
    });
  }

  function connectError(
    auth: Record<string, unknown>,
  ): Promise<{ message: string; data: unknown }> {
    const socket = client(auth);
    return new Promise((resolve, reject) => {
      socket.once('connect', () => reject(new Error('unexpectedly connected')));
      socket.once('connect_error', (err) => {
        resolve({ message: err.message, data: (err as Error & { data?: unknown }).data });
      });
    });
  }

  /** Every event name the socket received, in order. */
  function record(socket: Client): Array<{ event: string; envelope: unknown }> {
    const seen: Array<{ event: string; envelope: unknown }> = [];
    socket.onAny((event: string, envelope: unknown) => seen.push({ event, envelope }));
    return seen;
  }

  function next(socket: Client, event: ServerToClientEventName): Promise<unknown> {
    return new Promise((resolve) => {
      const handler = (name: string, envelope: unknown) => {
        if (name === event) {
          socket.offAny(handler);
          resolve(envelope);
        }
      };
      socket.onAny(handler);
    });
  }

  /**
   * Barrier: a membership_changed event to `userId`'s user room. Socket.IO keeps per-socket
   * order, so once it arrived on every given socket, every earlier broadcast to them arrived too.
   */
  async function flush(sockets: Client[], userId: string, eventId: string): Promise<void> {
    const arrived = sockets.map((socket) => next(socket, 'workspace:membership_changed'));
    events.emit(DOMAIN_EVENTS.WORKSPACE_MEMBER_ROLE_CHANGED, {
      ...base(null, eventId),
      member: {
        user: { id: userId, name: 'x', avatarUrl: null, email: 'x@taskflow.test' },
        role: 'MEMBER',
        joinedAt: AT,
      },
      previousRole: 'MEMBER',
    });
    await Promise.all(arrived);
  }

  async function join(socket: Client, boardId: string): Promise<void> {
    await expect(socket.emitWithAck('board:join', { boardId })).resolves.toEqual({ ok: true });
  }

  describe('listener registration', () => {
    it('subscribes to every broadcast domain event and to none of the internal ones', () => {
      const broadcast = [
        DOMAIN_EVENTS.BOARD_UPDATED,
        DOMAIN_EVENTS.BOARD_DELETED,
        DOMAIN_EVENTS.LIST_CREATED,
        DOMAIN_EVENTS.LIST_UPDATED,
        DOMAIN_EVENTS.LIST_MOVED,
        DOMAIN_EVENTS.LIST_DELETED,
        DOMAIN_EVENTS.CARD_CREATED,
        DOMAIN_EVENTS.CARD_UPDATED,
        DOMAIN_EVENTS.CARD_MOVED,
        DOMAIN_EVENTS.CARD_DELETED,
        DOMAIN_EVENTS.WORKSPACE_MEMBER_ADDED,
        DOMAIN_EVENTS.WORKSPACE_MEMBER_ROLE_CHANGED,
        DOMAIN_EVENTS.WORKSPACE_MEMBER_REMOVED,
        DOMAIN_EVENTS.WORKSPACE_OWNERSHIP_TRANSFERRED,
        DOMAIN_EVENTS.WORKSPACE_DELETED,
      ];
      const internal = [
        DOMAIN_EVENTS.BOARD_CREATED,
        DOMAIN_EVENTS.WORKSPACE_UPDATED,
        DOMAIN_EVENTS.INVITATION_CREATED,
        DOMAIN_EVENTS.USER_REGISTERED,
        DOMAIN_EVENTS.CARD_DUE_SOON,
      ];
      for (const name of broadcast) {
        expect([name, emitter.listenerCount(name)]).toEqual([name, 1]);
      }
      for (const name of internal) {
        expect([name, emitter.listenerCount(name)]).toEqual([name, 0]);
      }
    });
  });

  describe('handshake (spec 9.1)', () => {
    it('accepts a valid access token', async () => {
      const socket = await connected(U.an);
      expect(socket.connected).toBe(true);
    });

    it('rejects a missing token with UNAUTHORIZED', async () => {
      const error = await connectError({});
      const expected: SocketConnectErrorData = { code: 'UNAUTHORIZED' };
      expect(error).toEqual({ message: 'UNAUTHORIZED', data: expected });
    });

    it('rejects an expired token with AUTH_TOKEN_EXPIRED', async () => {
      const error = await connectError({ token: token(U.an, true) });
      expect(error).toEqual({ message: 'UNAUTHORIZED', data: { code: 'AUTH_TOKEN_EXPIRED' } });
    });

    it('rejects a token signed with another secret with UNAUTHORIZED', async () => {
      const forged = jwt.sign(
        { sub: U.an, email: 'a@taskflow.test' },
        { secret: 'another-secret-another-secret-another-secret', expiresIn: 900 },
      );
      const error = await connectError({ token: forged });
      expect(error).toEqual({ message: 'UNAUTHORIZED', data: { code: 'UNAUTHORIZED' } });
    });
  });

  describe('CORS on the polling transport (spec 10.1 S7)', () => {
    function pollingHandshake(origin: string): Promise<Record<string, unknown>> {
      return new Promise((resolve, reject) => {
        const req = httpRequest(
          `${url}/socket.io/?EIO=4&transport=polling`,
          { headers: { Origin: origin } },
          (res) => {
            res.resume();
            resolve(res.headers);
          },
        );
        req.on('error', reject);
        req.end();
      });
    }

    it('allows an origin of CORS_ORIGINS with credentials', async () => {
      const headers = await pollingHandshake(ALLOWED_ORIGIN);
      expect(headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
      expect(headers['access-control-allow-credentials']).toBe('true');
    });

    it('does not allow another origin', async () => {
      const headers = await pollingHandshake('https://evil.example');
      expect(headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('board:join (spec 9.2)', () => {
    it('acks ok for a member and NOT_FOUND for a non-member / unknown board / bad payload', async () => {
      const binh = await connected(U.binh);
      const outsider = await connected(U.outsider);

      await expect(binh.emitWithAck('board:join', { boardId: B1 })).resolves.toEqual({ ok: true });
      await expect(outsider.emitWithAck('board:join', { boardId: B1 })).resolves.toEqual({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Board not found' },
      });
      await expect(
        binh.emitWithAck('board:join', { boardId: '30000000-0000-4000-8000-0000000000ff' }),
      ).resolves.toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
      await expect(binh.emitWithAck('board:join', { boardId: 'nope' })).resolves.toMatchObject({
        ok: false,
        error: { code: 'VALIDATION_ERROR' },
      });
      await expect(binh.emitWithAck('board:leave', { boardId: B1 })).resolves.toEqual({ ok: true });
    });

    it('acks even when the payload itself is missing (callback as the only argument)', async () => {
      const binh = await connected(U.binh);
      // Untyped on purpose: a client that sends no payload at all.
      const raw = binh as unknown as {
        emit(event: string, ...args: unknown[]): unknown;
      };
      const ack = (event: string, ...args: unknown[]) =>
        new Promise<unknown>((resolve) => {
          raw.emit(event, ...args, resolve);
        });

      await expect(ack('board:join')).resolves.toEqual({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: expect.any(String) },
      });
      await expect(ack('board:leave')).resolves.toEqual({ ok: true });
      await expect(ack('board:join', undefined)).resolves.toMatchObject({
        error: { code: 'VALIDATION_ERROR' },
      });
      await expect(ack('board:join', { boardId: B1 }, 'extra')).resolves.toEqual({ ok: true });
    });
  });

  describe('broadcast (spec 9.3, 9.4)', () => {
    it('delivers board events with the envelope to the board room only', async () => {
      const an = await connected(U.an);
      const binh = await connected(U.binh);
      const outsider = await connected(U.outsider);
      await join(an, B1);
      await join(binh, B1);
      await outsider.emitWithAck('board:join', { boardId: B1 });
      const outsiderSeen = record(outsider);

      const binhGot = next(binh, 'list:created');
      const anGot = next(an, 'list:created');
      events.emit(DOMAIN_EVENTS.LIST_CREATED, { ...base(B1, 'e-list'), list: listDto(B1) });

      const expected = {
        eventId: 'e-list',
        actorId: U.an,
        clientMutationId: 'mutation-1',
        boardId: B1,
        occurredAt: AT,
        data: { list: listDto(B1) },
      };
      await expect(binhGot).resolves.toEqual(expected);
      // The actor's own tab gets the echo too and drops it by clientMutationId (US-RT-02).
      await expect(anGot).resolves.toEqual(expected);
      await flush([outsider], U.outsider, 'e-flush-1');
      expect(outsiderSeen.map((seen) => seen.event)).toEqual(['workspace:membership_changed']);
    });

    it('does not broadcast internal events (board.created)', async () => {
      const binh = await connected(U.binh);
      await join(binh, B1);
      const seen = record(binh);
      const board: BoardDto = {
        id: B1,
        workspaceId: W,
        title: 'New',
        color: 'BLUE',
        createdById: U.an,
        createdAt: AT,
        updatedAt: AT,
      };

      events.emit(DOMAIN_EVENTS.BOARD_CREATED, { ...base(B1, 'e-created'), board });
      await flush([binh], U.binh, 'e-flush-2');

      expect(seen.map((s) => s.event)).toEqual(['workspace:membership_changed']);
    });

    it('sends workspace:membership_changed to the added user only', async () => {
      const an = await connected(U.an);
      const binh = await connected(U.binh);
      const anSeen = record(an);

      const got = next(binh, 'workspace:membership_changed');
      events.emit(DOMAIN_EVENTS.WORKSPACE_MEMBER_ADDED, {
        ...base(null, 'e-added'),
        member: {
          user: { id: U.binh, name: 'Binh', avatarUrl: null, email: 'binh@taskflow.test' },
          role: 'MEMBER',
          joinedAt: AT,
        },
      });

      await expect(got).resolves.toMatchObject({
        eventId: 'e-added',
        boardId: null,
        data: { workspaceId: W, role: 'MEMBER' },
      });
      await flush([an], U.an, 'e-flush-3');
      expect(anSeen.map((s) => s.event)).toEqual(['workspace:membership_changed']);
      expect(anSeen[0]?.envelope).toMatchObject({ eventId: 'e-flush-3' });
    });
  });

  describe('revocation (US-RT-04)', () => {
    it('a removed member leaves every board room of the workspace and receives nothing afterwards', async () => {
      const binh = await connected(U.binh);
      const binhTab2 = await connected(U.binh);
      await join(binh, B1);
      await join(binh, B2);
      await join(binhTab2, B1);
      const seen = record(binh);
      const seenTab2 = record(binhTab2);

      const revoked = next(binh, 'workspace:access_revoked');
      access.members.get(W)?.delete(U.binh);
      try {
        // B2 is missing from the event (e.g. created concurrently): the tracker still covers it.
        events.emit(DOMAIN_EVENTS.WORKSPACE_MEMBER_REMOVED, {
          ...base(null, 'e-removed'),
          userId: U.binh,
          reason: 'REMOVED',
          boardIds: [B1],
        });
        events.emit(DOMAIN_EVENTS.CARD_CREATED, {
          ...base(B1, 'e-after-1'),
          card: cardDto(B1),
          list: { id: LIST, title: 'QA' },
        });
        events.emit(DOMAIN_EVENTS.LIST_CREATED, { ...base(B2, 'e-after-2'), list: listDto(B2) });

        await expect(revoked).resolves.toMatchObject({
          eventId: 'e-removed',
          data: { workspaceId: W, reason: 'REMOVED' },
        });
        await flush([binh, binhTab2], U.binh, 'e-flush-4');

        expect(seen.map((s) => s.event)).toEqual([
          'workspace:access_revoked',
          'workspace:membership_changed',
        ]);
        expect(seenTab2.map((s) => s.event)).toEqual([
          'workspace:access_revoked',
          'workspace:membership_changed',
        ]);
        await expect(binh.emitWithAck('board:join', { boardId: B1 })).resolves.toMatchObject({
          ok: false,
          error: { code: 'NOT_FOUND' },
        });
      } finally {
        access.members.get(W)?.add(U.binh);
      }
    });

    it('board.deleted: board:deleted is delivered, then the room is emptied', async () => {
      const binh = await connected(U.binh);
      await join(binh, B1);
      const seen = record(binh);

      events.emit(DOMAIN_EVENTS.BOARD_DELETED, {
        ...base(B1, 'e-board-deleted'),
        board: { id: B1, title: 'Sprint 12' },
        attachments: [],
      });
      events.emit(DOMAIN_EVENTS.LIST_CREATED, { ...base(B1, 'e-late'), list: listDto(B1) });
      await flush([binh], U.binh, 'e-flush-5');

      expect(seen.map((s) => s.event)).toEqual(['board:deleted', 'workspace:membership_changed']);
      expect(seen[0]?.envelope).toMatchObject({ boardId: B1, data: { boardId: B1 } });
    });

    it('workspace.deleted: every member gets access_revoked WORKSPACE_DELETED, rooms emptied', async () => {
      // B2 is missing from the event: the tracker still empties its room (joined on this instance).
      const an = await connected(U.an);
      const binh = await connected(U.binh);
      await join(an, B1);
      await join(binh, B2);
      const anSeen = record(an);
      const binhSeen = record(binh);

      events.emit(DOMAIN_EVENTS.WORKSPACE_DELETED, {
        ...base(null, 'e-ws-deleted'),
        workspace: { id: W, name: 'Acme' },
        memberUserIds: [U.an, U.binh],
        boardIds: [B1],
        attachments: [],
      });
      events.emit(DOMAIN_EVENTS.LIST_CREATED, { ...base(B1, 'e-late-1'), list: listDto(B1) });
      events.emit(DOMAIN_EVENTS.LIST_CREATED, { ...base(B2, 'e-late-2'), list: listDto(B2) });
      await flush([an], U.an, 'e-flush-6');
      await flush([binh], U.binh, 'e-flush-7');

      for (const seen of [anSeen, binhSeen]) {
        expect(seen.map((s) => s.event)).toEqual([
          'workspace:access_revoked',
          'workspace:membership_changed',
        ]);
        expect(seen[0]?.envelope).toMatchObject({
          data: { workspaceId: W, reason: 'WORKSPACE_DELETED' },
        });
      }
    });
  });

  describe('listener isolation (spec 6.3)', () => {
    it('a throwing broadcaster breaks neither DomainEvents.emit nor another listener of the event', async () => {
      const gateway = app.get(RealtimeGateway);
      const toBoard = jest.spyOn(gateway, 'toBoard').mockImplementationOnce(() => {
        throw new Error('socket layer down');
      });
      let resolveOther: (payload: unknown) => void = () => undefined;
      const otherGot = new Promise<unknown>((resolve) => {
        resolveOther = resolve;
      });
      // A sibling listener (e.g. notifications) registered after the realtime one.
      const other = jest.fn((payload: unknown) => resolveOther(payload));
      emitter.on(DOMAIN_EVENTS.LIST_CREATED, other, { async: true, promisify: true });
      const binh = await connected(U.binh);
      await join(binh, B1);
      const seen = record(binh);
      // A listener error must not surface as an unhandled rejection either (it would crash Node).
      const unhandled: unknown[] = [];
      const onUnhandled = (reason: unknown) => unhandled.push(reason);
      process.on('unhandledRejection', onUnhandled);
      const logError = jest.spyOn(Logger.prototype, 'error');
      try {
        const payload = { ...base(B1, 'e-isolated'), list: listDto(B1) };

        expect(() => events.emit(DOMAIN_EVENTS.LIST_CREATED, payload)).not.toThrow();

        await expect(otherGot).resolves.toBe(payload);
        expect(toBoard).toHaveBeenCalledTimes(1);
        // Caught by the realtime listener itself (event name + eventId), not by the emitter.
        expect(logError).toHaveBeenCalledWith(
          'Realtime broadcast failed event=list.created eventId=e-isolated',
          expect.any(String),
        );
        // The realtime listener keeps working for the next event.
        const delivered = next(binh, 'list:created');
        events.emit(DOMAIN_EVENTS.LIST_CREATED, {
          ...base(B1, 'e-after-failure'),
          list: listDto(B1),
        });
        await expect(delivered).resolves.toMatchObject({ eventId: 'e-after-failure' });
        expect(seen.map((s) => s.envelope)).toEqual([
          expect.objectContaining({ eventId: 'e-after-failure' }),
        ]);
        expect(other).toHaveBeenCalledTimes(2);
        await new Promise((resolve) => setImmediate(resolve));
        expect(unhandled).toEqual([]);
      } finally {
        process.off('unhandledRejection', onUnhandled);
        logError.mockRestore();
        emitter.off(DOMAIN_EVENTS.LIST_CREATED, other);
        toBoard.mockRestore();
      }
    });
  });
});
