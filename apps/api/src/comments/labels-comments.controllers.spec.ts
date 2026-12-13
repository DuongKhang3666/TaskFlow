import { APP_FILTER } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { type ApiErrorBody, ErrorCode, HEADERS } from '@taskflow/shared';
import type { NextFunction, Request, Response } from 'express';
import { CardLinksController } from '../cards/card-links.controller';
import { CardLinksService } from '../cards/card-links.service';
import { AppError } from '../common/errors/app-error';
import { AllExceptionsFilter } from '../common/filters/all-exceptions.filter';
import type { AppRequest } from '../common/http/request-context';
import { requestIdMiddleware } from '../common/interceptors/request-id.middleware';
import { LabelsController } from '../labels/labels.controller';
import { LabelsService } from '../labels/labels.service';
import { CommentsController } from './comments.controller';
import { CommentsService } from './comments.service';

const USER = '11111111-1111-4111-8111-111111111111';
const BOARD = '33333333-3333-4333-8333-333333333333';
const CARD = '55555555-5555-4555-8555-555555555555';
const LABEL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COMMENT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const BOB = '66666666-6666-4666-8666-666666666666';
const MUTATION_ID = '77777777-7777-4777-8777-777777777777';

/** HTTP layer only: routes, status codes, zod validation, error body, MutationContext. */
describe('labels / card links / comments controllers (HTTP)', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  const labels = { create: jest.fn(), update: jest.fn(), remove: jest.fn() };
  const links = {
    addAssignee: jest.fn(),
    removeAssignee: jest.fn(),
    addLabel: jest.fn(),
    removeLabel: jest.fn(),
  };
  const comments = { list: jest.fn(), create: jest.fn(), update: jest.fn(), remove: jest.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [LabelsController, CardLinksController, CommentsController],
      providers: [
        { provide: LabelsService, useValue: labels },
        { provide: CardLinksService, useValue: links },
        { provide: CommentsService, useValue: comments },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.use(requestIdMiddleware);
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
    for (const service of [labels, links, comments]) {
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

  describe('labels', () => {
    it('POST /boards/:id/labels -> 201 with the parsed body', async () => {
      labels.create.mockResolvedValue({ id: LABEL });
      const response = await call('POST', `/boards/${BOARD}/labels`, {
        name: ' Bug ',
        color: 'RED',
      });
      expect(response.status).toBe(201);
      expect(labels.create).toHaveBeenCalledWith(ctx, BOARD, { name: 'Bug', color: 'RED' });
    });

    it('POST rejects an unknown color with 400 VALIDATION_ERROR', async () => {
      const response = await call('POST', `/boards/${BOARD}/labels`, {
        name: 'x',
        color: 'PINKISH',
      });
      expect(response.status).toBe(400);
      expect(response.error?.code).toBe(ErrorCode.VALIDATION_ERROR);
      expect(labels.create).not.toHaveBeenCalled();
    });

    it('PATCH -> 200, DELETE -> 204', async () => {
      labels.update.mockResolvedValue({ id: LABEL });
      expect((await call('PATCH', `/labels/${LABEL}`, { color: 'BLUE' })).status).toBe(200);
      expect(labels.update).toHaveBeenCalledWith(ctx, LABEL, { color: 'BLUE' });
      expect((await call('DELETE', `/labels/${LABEL}`)).status).toBe(204);
      expect(labels.remove).toHaveBeenCalledWith(ctx, LABEL);
    });

    it('maps a service 403 to the standard error body', async () => {
      labels.remove.mockRejectedValue(AppError.forbidden());
      const response = await call('DELETE', `/labels/${LABEL}`);
      expect(response.status).toBe(403);
      expect(response.error?.code).toBe(ErrorCode.FORBIDDEN);
    });
  });

  describe('card assignees and labels', () => {
    it('PUT/DELETE assignee -> 204', async () => {
      expect((await call('PUT', `/cards/${CARD}/assignees/${BOB}`)).status).toBe(204);
      expect(links.addAssignee).toHaveBeenCalledWith(ctx, CARD, BOB);
      expect((await call('DELETE', `/cards/${CARD}/assignees/${BOB}`)).status).toBe(204);
      expect(links.removeAssignee).toHaveBeenCalledWith(ctx, CARD, BOB);
    });

    it('PUT/DELETE label -> 204', async () => {
      expect((await call('PUT', `/cards/${CARD}/labels/${LABEL}`)).status).toBe(204);
      expect(links.addLabel).toHaveBeenCalledWith(ctx, CARD, LABEL);
      expect((await call('DELETE', `/cards/${CARD}/labels/${LABEL}`)).status).toBe(204);
      expect(links.removeLabel).toHaveBeenCalledWith(ctx, CARD, LABEL);
    });

    it('rejects a non-uuid user id with 400 and answers 422 from the service', async () => {
      expect((await call('PUT', `/cards/${CARD}/assignees/not-a-uuid`)).status).toBe(400);
      links.addAssignee.mockRejectedValue(new AppError(ErrorCode.ASSIGNEE_NOT_MEMBER));
      const response = await call('PUT', `/cards/${CARD}/assignees/${BOB}`);
      expect(response.status).toBe(422);
      expect(response.error?.code).toBe(ErrorCode.ASSIGNEE_NOT_MEMBER);
    });

    it('answers 401 without a user', async () => {
      const response = await call('PUT', `/cards/${CARD}/labels/${LABEL}`, undefined, false);
      expect(response.status).toBe(401);
      expect(links.addLabel).not.toHaveBeenCalled();
    });
  });

  describe('comments', () => {
    it('GET /cards/:id/comments passes the parsed query (default limit 20)', async () => {
      comments.list.mockResolvedValue({ items: [], nextCursor: null });
      const response = await call('GET', `/cards/${CARD}/comments`);
      expect(response.status).toBe(200);
      expect(comments.list).toHaveBeenCalledWith(USER, CARD, { limit: 20 });
    });

    it('GET rejects limit above 50 with 400', async () => {
      const response = await call('GET', `/cards/${CARD}/comments?limit=51`);
      expect(response.status).toBe(400);
      expect(response.error?.code).toBe(ErrorCode.VALIDATION_ERROR);
    });

    it('POST -> 201 with a trimmed body, rejects an empty one', async () => {
      comments.create.mockResolvedValue({ id: COMMENT });
      const created = await call('POST', `/cards/${CARD}/comments`, { id: COMMENT, body: ' hi ' });
      expect(created.status).toBe(201);
      expect(comments.create).toHaveBeenCalledWith(ctx, CARD, { id: COMMENT, body: 'hi' });
      expect((await call('POST', `/cards/${CARD}/comments`, { body: '   ' })).status).toBe(400);
    });

    it('PATCH -> 200, DELETE -> 204, 403 passes through', async () => {
      comments.update.mockResolvedValue({ id: COMMENT });
      expect((await call('PATCH', `/comments/${COMMENT}`, { body: 'x' })).status).toBe(200);
      expect((await call('DELETE', `/comments/${COMMENT}`)).status).toBe(204);
      comments.update.mockRejectedValue(AppError.forbidden());
      expect((await call('PATCH', `/comments/${COMMENT}`, { body: 'y' })).status).toBe(403);
    });
  });
});
