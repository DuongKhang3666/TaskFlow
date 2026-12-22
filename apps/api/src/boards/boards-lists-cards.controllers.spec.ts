import { APP_FILTER } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { type ApiErrorBody, ErrorCode, HEADERS } from '@taskflow/shared';
import type { NextFunction, Request, Response } from 'express';
import { CardsController } from '../cards/cards.controller';
import { CardsService } from '../cards/cards.service';
import { AppError } from '../common/errors/app-error';
import { AllExceptionsFilter } from '../common/filters/all-exceptions.filter';
import type { AppRequest } from '../common/http/request-context';
import { requestIdMiddleware } from '../common/interceptors/request-id.middleware';
import { ListsController } from '../lists/lists.controller';
import { ListsService } from '../lists/lists.service';
import { BoardsController, WorkspaceBoardsController } from './boards.controller';
import { BoardsService } from './boards.service';

const USER = '11111111-1111-4111-8111-111111111111';
const WS = '22222222-2222-4222-8222-222222222222';
const BOARD = '33333333-3333-4333-8333-333333333333';
const LIST = '44444444-4444-4444-8444-444444444444';
const CARD = '55555555-5555-4555-8555-555555555555';
const MUTATION_ID = '77777777-7777-4777-8777-777777777777';

/**
 * HTTP layer only: routes, status codes, zod validation, error body and the MutationContext that
 * reaches the service. Rules are covered by the *.service.spec.ts files and, against a real
 * database, by the e2e suites.
 */
describe('boards / lists / cards controllers (HTTP)', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  const boards = {
    listByWorkspace: jest.fn(),
    create: jest.fn(),
    get: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const lists = { create: jest.fn(), update: jest.fn(), move: jest.fn(), remove: jest.fn() };
  const cards = {
    create: jest.fn(),
    get: jest.fn(),
    update: jest.fn(),
    move: jest.fn(),
    remove: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [WorkspaceBoardsController, BoardsController, ListsController, CardsController],
      providers: [
        { provide: BoardsService, useValue: boards },
        { provide: ListsService, useValue: lists },
        { provide: CardsService, useValue: cards },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.use(requestIdMiddleware);
    // Stand-in for the JWT guard (owned by backend-auth): "Authorization: Bearer user" signs in.
    app.use((req: Request, _res: Response, next: NextFunction) => {
      if (req.header('authorization') === 'Bearer user') {
        (req as AppRequest).user = { id: USER, email: 'user@x.co' };
      }
      next();
    });
    app.setGlobalPrefix('api/v1');
    await app.listen(0);
    baseUrl = `${(await app.getUrl()).replace('[::1]', 'localhost')}/api/v1`;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    for (const service of [boards, lists, cards]) {
      for (const fn of Object.values(service)) {
        fn.mockReset();
        fn.mockResolvedValue(undefined);
      }
    }
  });

  async function call(method: string, path: string, body?: unknown, signedIn = true) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        [HEADERS.clientMutationId]: MUTATION_ID,
        ...(signedIn ? { authorization: 'Bearer user' } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return {
      status: response.status,
      json: (text ? JSON.parse(text) : null) as unknown,
      error: (text ? (JSON.parse(text) as ApiErrorBody).error : undefined) as
        ApiErrorBody['error'] | undefined,
    };
  }

  const ctx = { actorId: USER, clientMutationId: MUTATION_ID, requestId: expect.any(String) };

  describe('boards', () => {
    it('GET /workspaces/:id/boards -> 200', async () => {
      boards.listByWorkspace.mockResolvedValue([{ id: BOARD }]);
      const response = await call('GET', `/workspaces/${WS}/boards`);
      expect(response.status).toBe(200);
      expect(response.json).toEqual([{ id: BOARD }]);
      expect(boards.listByWorkspace).toHaveBeenCalledWith(USER, WS);
    });

    it('POST /workspaces/:id/boards -> 201 and passes the mutation context', async () => {
      boards.create.mockResolvedValue({ id: BOARD });
      const response = await call('POST', `/workspaces/${WS}/boards`, {
        title: 'Roadmap',
        color: 'GREEN',
      });
      expect(response.status).toBe(201);
      expect(boards.create).toHaveBeenCalledWith(ctx, WS, { title: 'Roadmap', color: 'GREEN' });
    });

    it.each([
      ['empty title', { title: '' }],
      ['unknown color', { title: 'x', color: 'MAGENTA' }],
      ['title over 80 characters', { title: 'x'.repeat(81) }],
    ])('POST boards rejects %s with 400 VALIDATION_ERROR', async (_label, body) => {
      const response = await call('POST', `/workspaces/${WS}/boards`, body);
      expect(response.status).toBe(400);
      expect(response.error?.code).toBe(ErrorCode.VALIDATION_ERROR);
      expect(boards.create).not.toHaveBeenCalled();
    });

    it('rejects a non-uuid id with 400 before reaching the service', async () => {
      const response = await call('GET', '/boards/not-a-uuid');
      expect(response.status).toBe(400);
      expect(boards.get).not.toHaveBeenCalled();
    });

    it('GET /boards/:id -> 200 with the detail', async () => {
      boards.get.mockResolvedValue({ board: { id: BOARD } });
      const response = await call('GET', `/boards/${BOARD}`);
      expect(response.status).toBe(200);
      expect(boards.get).toHaveBeenCalledWith(USER, BOARD);
    });

    it('PATCH /boards/:id -> 200; DELETE -> 204 without a body', async () => {
      boards.update.mockResolvedValue({ id: BOARD });
      expect((await call('PATCH', `/boards/${BOARD}`, { title: 'New' })).status).toBe(200);
      expect(boards.update).toHaveBeenCalledWith(ctx, BOARD, { title: 'New' });
      const removed = await call('DELETE', `/boards/${BOARD}`);
      expect(removed.status).toBe(204);
      expect(removed.json).toBeNull();
      expect(boards.remove).toHaveBeenCalledWith(ctx, BOARD);
    });

    it('renders AppError as the standard error body (403 / 404)', async () => {
      boards.update.mockRejectedValue(AppError.forbidden());
      const forbidden = await call('PATCH', `/boards/${BOARD}`, { title: 'New' });
      expect(forbidden.status).toBe(403);
      expect(forbidden.error?.code).toBe(ErrorCode.FORBIDDEN);
      boards.get.mockRejectedValue(AppError.notFound());
      const missing = await call('GET', `/boards/${BOARD}`);
      expect(missing.status).toBe(404);
      expect(missing.error?.code).toBe(ErrorCode.NOT_FOUND);
    });

    it('answers 401 without a signed-in user', async () => {
      const response = await call('GET', `/boards/${BOARD}`, undefined, false);
      expect(response.status).toBe(401);
      expect(boards.get).not.toHaveBeenCalled();
    });
  });

  describe('lists', () => {
    it('POST /boards/:id/lists -> 201, with an optional client id', async () => {
      lists.create.mockResolvedValue({ id: LIST });
      const response = await call('POST', `/boards/${BOARD}/lists`, { id: LIST, title: 'To do' });
      expect(response.status).toBe(201);
      expect(lists.create).toHaveBeenCalledWith(ctx, BOARD, { id: LIST, title: 'To do' });
    });

    it('rejects a non-uuid client id and a title over 60 characters (400)', async () => {
      expect((await call('POST', `/boards/${BOARD}/lists`, { id: 'x', title: 'a' })).status).toBe(
        400,
      );
      expect((await call('POST', `/boards/${BOARD}/lists`, { title: 'x'.repeat(61) })).status).toBe(
        400,
      );
      expect(lists.create).not.toHaveBeenCalled();
    });

    it('maps ID_ALREADY_EXISTS to 409', async () => {
      lists.create.mockRejectedValue(new AppError(ErrorCode.ID_ALREADY_EXISTS));
      const response = await call('POST', `/boards/${BOARD}/lists`, { id: LIST, title: 'a' });
      expect(response.status).toBe(409);
      expect(response.error?.code).toBe(ErrorCode.ID_ALREADY_EXISTS);
    });

    it('PATCH /lists/:id -> 200; title and color are both optional', async () => {
      lists.update.mockResolvedValue({ id: LIST });
      expect((await call('PATCH', `/lists/${LIST}`, { title: 'Doing' })).status).toBe(200);
      expect(lists.update).toHaveBeenCalledWith(ctx, LIST, { title: 'Doing' });
      expect((await call('PATCH', `/lists/${LIST}`, { color: 'TEAL' })).status).toBe(200);
      expect(lists.update).toHaveBeenCalledWith(ctx, LIST, { color: 'TEAL' });
      expect((await call('PATCH', `/lists/${LIST}`, {})).status).toBe(200);
      expect(lists.update).toHaveBeenCalledWith(ctx, LIST, {});
    });

    it('rejects an empty title and a color outside the palette (400)', async () => {
      expect((await call('PATCH', `/lists/${LIST}`, { title: '' })).status).toBe(400);
      expect((await call('PATCH', `/lists/${LIST}`, { color: 'RED' })).status).toBe(400);
      expect(
        (await call('POST', `/boards/${BOARD}/lists`, { title: 'a', color: 'RED' })).status,
      ).toBe(400);
      expect(lists.update).not.toHaveBeenCalled();
      expect(lists.create).not.toHaveBeenCalled();
    });

    it('POST /lists/:id/move -> 200; afterListId must be present (uuid or null)', async () => {
      lists.move.mockResolvedValue({ id: LIST });
      expect((await call('POST', `/lists/${LIST}/move`, { afterListId: null })).status).toBe(200);
      expect(lists.move).toHaveBeenCalledWith(ctx, LIST, { afterListId: null });
      expect((await call('POST', `/lists/${LIST}/move`, {})).status).toBe(400);
      expect((await call('POST', `/lists/${LIST}/move`, { afterListId: 'nope' })).status).toBe(400);
    });

    it('maps POSITION_CONFLICT to 409 and DELETE to 204', async () => {
      lists.move.mockRejectedValue(new AppError(ErrorCode.POSITION_CONFLICT));
      const conflict = await call('POST', `/lists/${LIST}/move`, { afterListId: null });
      expect(conflict.status).toBe(409);
      expect(conflict.error?.code).toBe(ErrorCode.POSITION_CONFLICT);
      expect((await call('DELETE', `/lists/${LIST}`)).status).toBe(204);
      expect(lists.remove).toHaveBeenCalledWith(ctx, LIST);
    });
  });

  describe('cards', () => {
    it('POST /lists/:id/cards -> 201 with an optional client id', async () => {
      cards.create.mockResolvedValue({ id: CARD });
      const response = await call('POST', `/lists/${LIST}/cards`, { id: CARD, title: 'Task' });
      expect(response.status).toBe(201);
      expect(cards.create).toHaveBeenCalledWith(ctx, LIST, { id: CARD, title: 'Task' });
    });

    it('trims the title and rejects blank or over-long titles (400)', async () => {
      cards.create.mockResolvedValue({ id: CARD });
      await call('POST', `/lists/${LIST}/cards`, { title: '  Task  ' });
      expect(cards.create).toHaveBeenCalledWith(ctx, LIST, { title: 'Task' });
      expect((await call('POST', `/lists/${LIST}/cards`, { title: '   ' })).status).toBe(400);
      expect((await call('POST', `/lists/${LIST}/cards`, { title: 'x'.repeat(201) })).status).toBe(
        400,
      );
    });

    it('GET /cards/:id -> 200; PATCH -> 200 and validates the body', async () => {
      cards.get.mockResolvedValue({ id: CARD });
      expect((await call('GET', `/cards/${CARD}`)).status).toBe(200);
      expect(cards.get).toHaveBeenCalledWith(USER, CARD);

      cards.update.mockResolvedValue({ id: CARD });
      const patch = await call('PATCH', `/cards/${CARD}`, {
        title: 'New',
        description: '',
        dueAt: '2026-12-20T10:00:00Z',
        completed: true,
      });
      expect(patch.status).toBe(200);
      // An empty description is normalised to null by the shared schema.
      expect(cards.update).toHaveBeenCalledWith(ctx, CARD, {
        title: 'New',
        description: null,
        dueAt: '2026-12-20T10:00:00Z',
        completed: true,
      });
      expect((await call('PATCH', `/cards/${CARD}`, { dueAt: 'tomorrow' })).status).toBe(400);
    });

    it('POST /cards/:id/move -> 200 with listId + afterCardId', async () => {
      cards.move.mockResolvedValue({ id: CARD });
      const response = await call('POST', `/cards/${CARD}/move`, {
        listId: LIST,
        afterCardId: null,
      });
      expect(response.status).toBe(200);
      expect(cards.move).toHaveBeenCalledWith(ctx, CARD, { listId: LIST, afterCardId: null });
      expect((await call('POST', `/cards/${CARD}/move`, { afterCardId: null })).status).toBe(400);
      expect((await call('POST', `/cards/${CARD}/move`, { listId: LIST })).status).toBe(400);
    });

    it('maps POSITION_CONFLICT to 409 and LIST_BOARD_MISMATCH to 422', async () => {
      cards.move.mockRejectedValueOnce(new AppError(ErrorCode.POSITION_CONFLICT));
      const conflict = await call('POST', `/cards/${CARD}/move`, {
        listId: LIST,
        afterCardId: CARD,
      });
      expect(conflict.status).toBe(409);
      expect(conflict.error?.code).toBe(ErrorCode.POSITION_CONFLICT);

      cards.move.mockRejectedValueOnce(new AppError(ErrorCode.LIST_BOARD_MISMATCH));
      const mismatch = await call('POST', `/cards/${CARD}/move`, {
        listId: LIST,
        afterCardId: null,
      });
      expect(mismatch.status).toBe(422);
      expect(mismatch.error?.code).toBe(ErrorCode.LIST_BOARD_MISMATCH);
    });

    it('DELETE /cards/:id -> 204; 403 for a forbidden MEMBER', async () => {
      expect((await call('DELETE', `/cards/${CARD}`)).status).toBe(204);
      expect(cards.remove).toHaveBeenCalledWith(ctx, CARD);
      cards.remove.mockRejectedValue(AppError.forbidden());
      const forbidden = await call('DELETE', `/cards/${CARD}`);
      expect(forbidden.status).toBe(403);
      expect(forbidden.error?.code).toBe(ErrorCode.FORBIDDEN);
    });
  });
});
