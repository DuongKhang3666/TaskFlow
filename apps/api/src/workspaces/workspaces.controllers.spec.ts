import { APP_FILTER } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { type ApiErrorBody, ErrorCode, HEADERS } from '@taskflow/shared';
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../common/errors/app-error';
import { AllExceptionsFilter } from '../common/filters/all-exceptions.filter';
import type { AppRequest } from '../common/http/request-context';
import { requestIdMiddleware } from '../common/interceptors/request-id.middleware';
import { MyInvitationsController, WorkspaceInvitationsController } from './invitations.controller';
import { InvitationsService } from './invitations.service';
import { InviteRateLimitGuard } from './invite-rate-limit.guard';
import { MembersController } from './members.controller';
import { MembersService } from './members.service';
import { WorkspacesController } from './workspaces.controller';
import { WorkspacesService } from './workspaces.service';

const USER = '11111111-1111-4111-8111-111111111111';
const WS = '22222222-2222-4222-8222-222222222222';
const TARGET = '33333333-3333-4333-8333-333333333333';
const INVITATION = '44444444-4444-4444-8444-444444444444';
const MUTATION_ID = '77777777-7777-4777-8777-777777777777';
const TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ';

/**
 * HTTP layer only: routes, status codes, zod validation, error body and MutationContext. The
 * services are mocks; their rules are covered by the *.service.spec.ts files and, against a real
 * database, by the e2e suites.
 */
describe('workspace controllers (HTTP)', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  const workspaces = {
    list: jest.fn(),
    create: jest.fn(),
    get: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const members = {
    list: jest.fn(),
    changeRole: jest.fn(),
    remove: jest.fn(),
    transferOwnership: jest.fn(),
  };
  const invitations = {
    create: jest.fn(),
    listPending: jest.fn(),
    revoke: jest.fn(),
    listMine: jest.fn(),
    previewByToken: jest.fn(),
    accept: jest.fn(),
    decline: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [
        WorkspacesController,
        MembersController,
        WorkspaceInvitationsController,
        MyInvitationsController,
      ],
      providers: [
        { provide: WorkspacesService, useValue: workspaces },
        { provide: MembersService, useValue: members },
        { provide: InvitationsService, useValue: invitations },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    })
      .overrideGuard(InviteRateLimitGuard) // covered by invitations.e2e-spec.ts
      .useValue({ canActivate: () => true })
      .compile();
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
    for (const service of [workspaces, members, invitations]) {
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
      // Only error bodies are inspected field by field; success bodies go through toEqual.
      body: text ? (JSON.parse(text) as { error: ApiErrorBody['error'] }) : null,
    };
  }

  const ctx = { actorId: USER, clientMutationId: MUTATION_ID, requestId: expect.any(String) };

  describe('authentication', () => {
    it.each([
      ['GET', '/workspaces'],
      ['POST', '/workspaces'],
      ['GET', `/workspaces/${WS}/members`],
      ['DELETE', `/workspaces/${WS}/invitations/${INVITATION}`],
      ['GET', '/invitations'],
      ['POST', `/invitations/${INVITATION}/accept`],
    ])('%s %s answers 401 without a user', async (method, path) => {
      const response = await call(method, path, method === 'POST' ? {} : undefined, false);
      expect(response.status).toBe(401);
      expect(response.body?.error.code).toBe(ErrorCode.UNAUTHORIZED);
    });
  });

  describe('workspaces', () => {
    it('GET /workspaces -> 200 with the list', async () => {
      workspaces.list.mockResolvedValue([{ id: WS }]);
      const response = await call('GET', '/workspaces');
      expect(response).toEqual({ status: 200, body: [{ id: WS }] });
      expect(workspaces.list).toHaveBeenCalledWith(USER);
    });

    it('POST /workspaces -> 201 and passes the validated body (trimmed)', async () => {
      workspaces.create.mockResolvedValue({ id: WS });
      const response = await call('POST', '/workspaces', { name: '  Team  ', description: '' });
      expect(response.status).toBe(201);
      expect(workspaces.create).toHaveBeenCalledWith(ctx, { name: 'Team', description: null });
    });

    it.each([
      {},
      { name: '' },
      { name: 'x'.repeat(61) },
      { name: 'ok', description: 'x'.repeat(501) },
    ])('POST /workspaces with %j -> 400 VALIDATION_ERROR', async (body) => {
      const response = await call('POST', '/workspaces', body);
      expect(response.status).toBe(400);
      expect(response.body?.error.code).toBe(ErrorCode.VALIDATION_ERROR);
      expect(Array.isArray(response.body?.error.details)).toBe(true);
      expect(workspaces.create).not.toHaveBeenCalled();
    });

    it('GET /workspaces/:id validates the uuid', async () => {
      expect((await call('GET', '/workspaces/nope')).status).toBe(400);
      workspaces.get.mockResolvedValue({ id: WS });
      expect((await call('GET', `/workspaces/${WS}`)).status).toBe(200);
      expect(workspaces.get).toHaveBeenCalledWith(USER, WS);
    });

    it('PATCH /workspaces/:id -> 200', async () => {
      workspaces.update.mockResolvedValue({ id: WS });
      const response = await call('PATCH', `/workspaces/${WS}`, { name: 'New' });
      expect(response.status).toBe(200);
      expect(workspaces.update).toHaveBeenCalledWith(ctx, WS, { name: 'New' });
    });

    it('DELETE /workspaces/:id -> 204 with an empty body', async () => {
      const response = await call('DELETE', `/workspaces/${WS}`);
      expect(response).toEqual({ status: 204, body: null });
      expect(workspaces.remove).toHaveBeenCalledWith(ctx, WS);
    });

    it('POST /workspaces/:id/transfer-ownership -> 200 MemberDto[]', async () => {
      members.transferOwnership.mockResolvedValue([{ role: 'OWNER' }]);
      const response = await call('POST', `/workspaces/${WS}/transfer-ownership`, {
        userId: TARGET,
      });
      expect(response).toEqual({ status: 200, body: [{ role: 'OWNER' }] });
      expect(members.transferOwnership).toHaveBeenCalledWith(ctx, WS, { userId: TARGET });
      expect(
        (await call('POST', `/workspaces/${WS}/transfer-ownership`, { userId: 'x' })).status,
      ).toBe(400);
    });

    it('maps service errors to the standard error body', async () => {
      workspaces.get.mockRejectedValue(AppError.notFound());
      const notFound = await call('GET', `/workspaces/${WS}`);
      expect(notFound.status).toBe(404);
      expect(notFound.body?.error).toMatchObject({ code: 'NOT_FOUND', details: null });

      workspaces.remove.mockRejectedValue(AppError.forbidden());
      expect((await call('DELETE', `/workspaces/${WS}`)).status).toBe(403);
    });
  });

  describe('members', () => {
    it('GET /workspaces/:id/members -> 200', async () => {
      members.list.mockResolvedValue([]);
      expect((await call('GET', `/workspaces/${WS}/members`)).status).toBe(200);
      expect(members.list).toHaveBeenCalledWith(USER, WS);
    });

    it('PATCH /workspaces/:id/members/:userId -> 200; OWNER is not an accepted role', async () => {
      members.changeRole.mockResolvedValue({ role: 'ADMIN' });
      const ok = await call('PATCH', `/workspaces/${WS}/members/${TARGET}`, { role: 'ADMIN' });
      expect(ok.status).toBe(200);
      expect(members.changeRole).toHaveBeenCalledWith(ctx, WS, TARGET, { role: 'ADMIN' });
      expect(
        (await call('PATCH', `/workspaces/${WS}/members/${TARGET}`, { role: 'OWNER' })).status,
      ).toBe(400);
      expect((await call('PATCH', `/workspaces/${WS}/members/bad`, { role: 'ADMIN' })).status).toBe(
        400,
      );
    });

    it('DELETE /workspaces/:id/members/:userId -> 204', async () => {
      const response = await call('DELETE', `/workspaces/${WS}/members/${TARGET}`);
      expect(response).toEqual({ status: 204, body: null });
      expect(members.remove).toHaveBeenCalledWith(ctx, WS, TARGET);
    });

    it('surfaces CANNOT_MODIFY_OWNER (403) and OWNER_CANNOT_LEAVE (409)', async () => {
      members.remove.mockRejectedValueOnce(new AppError(ErrorCode.CANNOT_MODIFY_OWNER));
      const forbidden = await call('DELETE', `/workspaces/${WS}/members/${TARGET}`);
      expect(forbidden.status).toBe(403);
      expect(forbidden.body?.error.code).toBe('CANNOT_MODIFY_OWNER');

      members.remove.mockRejectedValueOnce(new AppError(ErrorCode.OWNER_CANNOT_LEAVE));
      const conflict = await call('DELETE', `/workspaces/${WS}/members/${USER}`);
      expect(conflict.status).toBe(409);
      expect(conflict.body?.error.code).toBe('OWNER_CANNOT_LEAVE');
    });
  });

  describe('workspace invitations', () => {
    it('POST /workspaces/:id/invitations -> 201 { invitation, inviteUrl }', async () => {
      invitations.create.mockResolvedValue({ invitation: { id: INVITATION }, inviteUrl: 'u' });
      const response = await call('POST', `/workspaces/${WS}/invitations`, {
        email: '  Bob@X.co ',
        role: 'MEMBER',
      });
      expect(response.status).toBe(201);
      expect(response.body).toEqual({ invitation: { id: INVITATION }, inviteUrl: 'u' });
      expect(invitations.create).toHaveBeenCalledWith(ctx, WS, {
        email: 'bob@x.co',
        role: 'MEMBER',
      });
    });

    it.each([
      { email: 'bob@x.co', role: 'OWNER' },
      { email: 'not-an-email', role: 'MEMBER' },
      { role: 'MEMBER' },
    ])('POST /workspaces/:id/invitations with %j -> 400', async (body) => {
      expect((await call('POST', `/workspaces/${WS}/invitations`, body)).status).toBe(400);
      expect(invitations.create).not.toHaveBeenCalled();
    });

    it('GET and DELETE', async () => {
      invitations.listPending.mockResolvedValue([]);
      expect((await call('GET', `/workspaces/${WS}/invitations`)).status).toBe(200);
      expect(invitations.listPending).toHaveBeenCalledWith(USER, WS);

      const revoked = await call('DELETE', `/workspaces/${WS}/invitations/${INVITATION}`);
      expect(revoked).toEqual({ status: 204, body: null });
      expect(invitations.revoke).toHaveBeenCalledWith(ctx, WS, INVITATION);
    });
  });

  describe('my invitations', () => {
    it('GET /invitations -> 200', async () => {
      invitations.listMine.mockResolvedValue([]);
      expect((await call('GET', '/invitations')).status).toBe(200);
      expect(invitations.listMine).toHaveBeenCalledWith(USER);
    });

    it('GET /invitations/by-token/:token validates the token shape', async () => {
      invitations.previewByToken.mockResolvedValue({ id: INVITATION });
      expect((await call('GET', `/invitations/by-token/${TOKEN}`)).status).toBe(200);
      expect(invitations.previewByToken).toHaveBeenCalledWith(USER, TOKEN);
      expect((await call('GET', '/invitations/by-token/short')).status).toBe(400);
      expect((await call('GET', `/invitations/by-token/${TOKEN}!!`)).status).toBe(400);
    });

    it('POST accept -> 200 WorkspaceDto, decline -> 204', async () => {
      invitations.accept.mockResolvedValue({ id: WS });
      const accepted = await call('POST', `/invitations/${INVITATION}/accept`);
      expect(accepted).toEqual({ status: 200, body: { id: WS } });
      expect(invitations.accept).toHaveBeenCalledWith(ctx, INVITATION);

      const declined = await call('POST', `/invitations/${INVITATION}/decline`);
      expect(declined).toEqual({ status: 204, body: null });
      expect(invitations.decline).toHaveBeenCalledWith(ctx, INVITATION);
    });

    it('surfaces INVITATION_EMAIL_MISMATCH (403) and INVITATION_INVALID_STATE (409)', async () => {
      invitations.accept.mockRejectedValueOnce(new AppError(ErrorCode.INVITATION_EMAIL_MISMATCH));
      expect((await call('POST', `/invitations/${INVITATION}/accept`)).status).toBe(403);
      invitations.accept.mockRejectedValueOnce(new AppError(ErrorCode.INVITATION_INVALID_STATE));
      expect((await call('POST', `/invitations/${INVITATION}/accept`)).status).toBe(409);
    });
  });

  it('ignores a malformed X-Client-Mutation-Id instead of failing', async () => {
    workspaces.remove.mockResolvedValue(undefined);
    const response = await fetch(`${baseUrl}/workspaces/${WS}`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer user', [HEADERS.clientMutationId]: 'not-a-uuid' },
    });
    expect(response.status).toBe(204);
    expect(workspaces.remove).toHaveBeenCalledWith(
      { actorId: USER, clientMutationId: null, requestId: expect.any(String) },
      WS,
    );
  });
});
