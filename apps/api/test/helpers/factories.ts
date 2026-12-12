import { randomUUID } from 'node:crypto';
import {
  type AuthResponse,
  authResponseSchema,
  generateKeyAfter,
  type Role,
  type UserDto,
  type WorkspaceDto,
  workspaceDtoSchema,
} from '@taskflow/shared';
import { AccessTokenService } from '../../src/auth/access-token.service';
import { PasswordService } from '../../src/auth/password.service';
import type { PrismaService } from '../../src/prisma/prisma.service';
import { TEST_PASSWORD } from '../constants';
import type { TestApp } from './app';
import { refreshCookieHeader, refreshSetCookie, type TestClient } from './http';

const passwords = new PasswordService();
const hashCache = new Map<string, string>();

/** scrypt is slow on purpose; hashing the same test password once keeps the suite fast. */
async function hashPassword(password: string): Promise<string> {
  let hash = hashCache.get(password);
  if (!hash) {
    hash = await passwords.hash(password);
    hashCache.set(password, hash);
  }
  return hash;
}

/** Unique, lower-case address on a reserved TLD (no real mailbox is ever used). */
export function uniqueEmail(label = 'user'): string {
  return `${label}-${randomUUID().slice(0, 8)}@example.test`;
}

export interface TestUser {
  id: string;
  email: string;
  name: string;
  password: string;
}

export interface CreateUserInput {
  email?: string;
  name?: string;
  password?: string;
  locale?: 'vi' | 'en';
  emailVerified?: boolean;
}

/** Inserts a user straight into the database with a real scrypt hash, so `/auth/login` works. */
export async function createUser(
  prisma: PrismaService,
  input: CreateUserInput = {},
): Promise<TestUser> {
  const password = input.password ?? TEST_PASSWORD;
  const user = await prisma.user.create({
    data: {
      email: (input.email ?? uniqueEmail()).toLowerCase(),
      name: input.name ?? 'Test User',
      passwordHash: await hashPassword(password),
      locale: input.locale ?? 'vi',
      emailVerifiedAt: input.emailVerified ? new Date() : null,
    },
    select: { id: true, email: true, name: true },
  });
  return { ...user, password };
}

export interface Session {
  user: UserDto;
  accessToken: string;
  /** Raw refresh token (value of the `tf_refresh` cookie). */
  refreshToken: string;
  /** `tf_refresh=<token>`: ready for `RequestOptions.cookie`. */
  refreshCookie: string;
}

function toSession(body: AuthResponse, setCookie: string | undefined): Session {
  if (!setCookie) {
    throw new Error('Response carried no tf_refresh cookie');
  }
  return {
    user: body.user,
    accessToken: body.accessToken,
    refreshToken: setCookie,
    refreshCookie: refreshCookieHeader(setCookie),
  };
}

export interface RegisterInput {
  name?: string;
  email?: string;
  password?: string;
  locale?: 'vi' | 'en';
}

/** `POST /auth/register` through the API; returns the session. */
export async function registerAndLogin(
  t: TestClient,
  input: RegisterInput = {},
): Promise<Session & { email: string; password: string }> {
  const email = (input.email ?? uniqueEmail()).toLowerCase();
  const password = input.password ?? TEST_PASSWORD;
  const res = await t
    .post('/auth/register', {
      name: input.name ?? 'Test User',
      email,
      password,
      ...(input.locale ? { locale: input.locale } : {}),
    })
    .expect(201);
  const body = authResponseSchema.parse(res.body);
  return { ...toSession(body, refreshSetCookie(res)?.value), email, password };
}

/** `POST /auth/login` through the API for a user made with `createUser`. */
export async function loginAs(
  t: TestClient,
  user: Pick<TestUser, 'email' | 'password'>,
): Promise<Session> {
  const res = await t
    .post('/auth/login', { email: user.email, password: user.password })
    .expect(200);
  return toSession(authResponseSchema.parse(res.body), refreshSetCookie(res)?.value);
}

/** A database user together with a valid access token (see `createActor`). */
export interface Actor extends TestUser {
  token: string;
}

export async function createActor(t: TestApp, input: CreateUserInput = {}): Promise<Actor> {
  const user = await createUser(t.prisma, input);
  // Signing directly skips the scrypt check of /auth/login (login has its own specs); the token
  // is the same kind the API issues.
  const token = await t.app.get(AccessTokenService).sign({ id: user.id, email: user.email });
  return { ...user, token };
}

/** `POST /workspaces` through the API: the caller becomes OWNER. */
export async function createWorkspace(
  t: TestClient,
  ownerToken: string,
  input: { name?: string; description?: string } = {},
): Promise<WorkspaceDto> {
  const res = await t
    .post('/workspaces', { name: input.name ?? 'Acme', ...input }, { token: ownerToken })
    .expect(201);
  return workspaceDtoSchema.parse(res.body);
}

/**
 * Adds a member directly in the database (the invitation flow has its own spec). OWNER cannot be
 * granted here: a workspace has exactly one, created by `createWorkspace`.
 */
export async function addMember(
  prisma: PrismaService,
  workspaceId: string,
  userId: string,
  role: Exclude<Role, 'OWNER'>,
): Promise<void> {
  await prisma.workspaceMember.create({ data: { workspaceId, userId, role } });
}

export interface WorkspaceFixture {
  workspace: WorkspaceDto;
  owner: Actor;
  admins: Actor[];
  members: Actor[];
  /** A registered user who belongs to no workspace. */
  outsider: Actor;
}

/**
 * One workspace with an OWNER, `admins` ADMINs and `members` MEMBERs (all with tokens) plus an
 * outsider. The default of one of each covers every row of the permission matrix.
 */
export async function createWorkspaceWithMembers(
  t: TestApp,
  counts: { admins?: number; members?: number } = {},
): Promise<WorkspaceFixture> {
  const owner = await createActor(t, { name: 'Owner' });
  const workspace = await createWorkspace(t, owner.token);
  const admins: Actor[] = [];
  const members: Actor[] = [];
  for (let i = 0; i < (counts.admins ?? 1); i += 1) {
    const actor = await createActor(t, { name: `Admin ${i + 1}` });
    await addMember(t.prisma, workspace.id, actor.id, 'ADMIN');
    admins.push(actor);
  }
  for (let i = 0; i < (counts.members ?? 1); i += 1) {
    const actor = await createActor(t, { name: `Member ${i + 1}` });
    await addMember(t.prisma, workspace.id, actor.id, 'MEMBER');
    members.push(actor);
  }
  const outsider = await createActor(t, { name: 'Outsider' });
  return { workspace, owner, admins, members, outsider };
}

export interface BoardFixture {
  boardId: string;
  listIds: string[];
  /** One card per list, in list order. */
  cardIds: string[];
}

/**
 * Boards, lists and cards have no REST API yet in this base, so the rows are inserted with
 * Prisma (positions from the shared `generateKeyAfter`). Replace with API calls once available.
 */
export async function createBoardWithLists(
  prisma: PrismaService,
  workspaceId: string,
  createdById: string,
  options: { lists?: number } = {},
): Promise<BoardFixture> {
  const board = await prisma.board.create({
    data: { workspaceId, title: 'Roadmap', createdById },
    select: { id: true },
  });
  const listIds: string[] = [];
  const cardIds: string[] = [];
  let previous: string | null = null;
  for (let i = 0; i < (options.lists ?? 2); i += 1) {
    previous = generateKeyAfter(previous);
    const list = await prisma.list.create({
      data: { boardId: board.id, title: `List ${i + 1}`, position: previous },
      select: { id: true },
    });
    listIds.push(list.id);
    const card = await prisma.card.create({
      data: {
        boardId: board.id,
        listId: list.id,
        title: `Card ${i + 1}`,
        position: generateKeyAfter(null),
        createdById,
      },
      select: { id: true },
    });
    cardIds.push(card.id);
  }
  return { boardId: board.id, listIds, cardIds };
}
