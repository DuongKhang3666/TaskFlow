import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ErrorCode, type Role } from '@taskflow/shared';
import request from 'supertest';
import { generateInvitationToken, hashInvitationToken } from '../src/workspaces/invitation-token';
import {
  type Actor,
  addMember,
  CLOUDINARY_TEST_ENV,
  createActor,
  createBoardWithLists,
  createTestApp,
  createWorkspace,
  expectError,
  type FakeCloudinary,
  fakeCloudinary,
  resetDb,
  type TestApp,
} from './helpers';

/**
 * Access matrix (spec 3.2, US-WS-08).
 *
 * Every route is a row in a table; the same rows generate:
 *  - 401 without a token,
 *  - 404 for a non-member, with a body identical to the one for a random workspace id,
 *  - 403 / success for OWNER, ADMIN and MEMBER exactly as the permission matrix says.
 *
 * To cover a new route, append a row to `WORKSPACE_ROUTES` (or `RECIPIENT_ROUTES`); the board,
 * list, card, label, comment and attachment ids are already part of the scenario (`Scenario`),
 * so their rows only need a `path`. The last test of the file reads the controllers' source and
 * fails when a route is neither in a table nor listed in `COVERED_ELSEWHERE`.
 */

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type Actors = 'OWNER' | 'ADMIN' | 'MEMBER';

interface Outcome {
  status: number;
  /** Required for error statuses. */
  code?: ErrorCode;
}

const ok = (status: number): Outcome => ({ status });
const denied: Outcome = { status: 403, code: ErrorCode.FORBIDDEN };

/** Everything a route row may need, rebuilt (cheaply, through Prisma) for every single case. */
interface Scenario {
  workspaceId: string;
  /** The same ids as the actors, for body/path building. */
  ownerId: string;
  adminId: string;
  memberId: string;
  /** Another MEMBER / ADMIN that the actor may try to modify or remove. */
  targetMemberId: string;
  targetAdminId: string;
  /** A MEMBER that can receive the ownership. */
  heirId: string;
  /** A PENDING invitation of this workspace (addressed to `invited.person@example.test`). */
  invitationId: string;
  /** The link token of that invitation. */
  inviteToken: string;
  /** Board tree created by the OWNER (board, its first list, the card in that list). */
  boardId: string;
  listId: string;
  cardId: string;
  /** Board and card created by the MEMBER actor: the 🟡 "own resource" rows (spec 3.2). */
  memberBoardId: string;
  memberCardId: string;
  /** A label of the board; comments and attachments of the card, by the OWNER and by the MEMBER. */
  labelId: string;
  ownerCommentId: string;
  memberCommentId: string;
  ownerAttachmentId: string;
  memberAttachmentId: string;
  /** A checklist item of the card. */
  checklistItemId: string;
}

interface WorkspaceRoute {
  name: string;
  method: Method;
  /** Path with the workspace (or a stand-in id) substituted. `workspaceId` is the one to guard. */
  path: (s: Scenario, workspaceId: string) => string;
  body?: (s: Scenario) => object;
  /** What each role gets. The non-member case is generated (404) and not listed here. */
  expected: Record<Actors, Outcome>;
}

const WORKSPACE_ROUTES: WorkspaceRoute[] = [
  {
    name: 'GET /workspaces/:workspaceId',
    method: 'GET',
    path: (_s, id) => `/workspaces/${id}`,
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  {
    name: 'PATCH /workspaces/:workspaceId',
    method: 'PATCH',
    path: (_s, id) => `/workspaces/${id}`,
    body: () => ({ name: 'Renamed' }),
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: denied },
  },
  {
    name: 'DELETE /workspaces/:workspaceId',
    method: 'DELETE',
    path: (_s, id) => `/workspaces/${id}`,
    expected: { OWNER: ok(204), ADMIN: denied, MEMBER: denied },
  },
  {
    name: 'POST /workspaces/:workspaceId/transfer-ownership',
    method: 'POST',
    path: (_s, id) => `/workspaces/${id}/transfer-ownership`,
    body: (s) => ({ userId: s.heirId }),
    expected: { OWNER: ok(200), ADMIN: denied, MEMBER: denied },
  },
  {
    name: 'GET /workspaces/:workspaceId/members',
    method: 'GET',
    path: (_s, id) => `/workspaces/${id}/members`,
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  {
    name: 'PATCH /workspaces/:workspaceId/members/:userId (change role)',
    method: 'PATCH',
    path: (s, id) => `/workspaces/${id}/members/${s.targetMemberId}`,
    body: () => ({ role: 'ADMIN' }),
    expected: { OWNER: ok(200), ADMIN: denied, MEMBER: denied },
  },
  {
    name: 'PATCH /workspaces/:workspaceId/members/:ownerId (CANNOT_MODIFY_OWNER)',
    method: 'PATCH',
    path: (s, id) => `/workspaces/${id}/members/${s.ownerId}`,
    body: () => ({ role: 'MEMBER' }),
    expected: {
      OWNER: { status: 403, code: ErrorCode.CANNOT_MODIFY_OWNER },
      ADMIN: { status: 403, code: ErrorCode.CANNOT_MODIFY_OWNER },
      MEMBER: { status: 403, code: ErrorCode.CANNOT_MODIFY_OWNER },
    },
  },
  {
    name: 'DELETE /workspaces/:workspaceId/members/:userId (remove a MEMBER)',
    method: 'DELETE',
    path: (s, id) => `/workspaces/${id}/members/${s.targetMemberId}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: denied },
  },
  {
    name: 'DELETE /workspaces/:workspaceId/members/:userId (remove an ADMIN)',
    method: 'DELETE',
    path: (s, id) => `/workspaces/${id}/members/${s.targetAdminId}`,
    expected: { OWNER: ok(204), ADMIN: denied, MEMBER: denied },
  },
  {
    name: 'DELETE /workspaces/:workspaceId/members/:ownerId (CANNOT_MODIFY_OWNER)',
    method: 'DELETE',
    path: (s, id) => `/workspaces/${id}/members/${s.ownerId}`,
    // The OWNER removing themselves is the "leave" case: 409 OWNER_CANNOT_LEAVE (row 12).
    expected: {
      OWNER: { status: 409, code: ErrorCode.OWNER_CANNOT_LEAVE },
      ADMIN: { status: 403, code: ErrorCode.CANNOT_MODIFY_OWNER },
      MEMBER: { status: 403, code: ErrorCode.CANNOT_MODIFY_OWNER },
    },
  },
  {
    name: 'POST /workspaces/:workspaceId/invitations (role MEMBER)',
    method: 'POST',
    path: (_s, id) => `/workspaces/${id}/invitations`,
    body: () => ({ email: 'newcomer@example.test', role: 'MEMBER' }),
    expected: { OWNER: ok(201), ADMIN: ok(201), MEMBER: denied },
  },
  {
    name: 'POST /workspaces/:workspaceId/invitations (role ADMIN)',
    method: 'POST',
    path: (_s, id) => `/workspaces/${id}/invitations`,
    body: () => ({ email: 'newcomer@example.test', role: 'ADMIN' }),
    expected: { OWNER: ok(201), ADMIN: denied, MEMBER: denied },
  },
  {
    name: 'GET /workspaces/:workspaceId/invitations',
    method: 'GET',
    path: (_s, id) => `/workspaces/${id}/invitations`,
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: denied },
  },
  {
    name: 'DELETE /workspaces/:workspaceId/invitations/:invitationId',
    method: 'DELETE',
    path: (s, id) => `/workspaces/${id}/invitations/${s.invitationId}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: denied },
  },
  {
    name: 'GET /workspaces/:workspaceId/boards',
    method: 'GET',
    path: (_s, id) => `/workspaces/${id}/boards`,
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  {
    name: 'POST /workspaces/:workspaceId/boards',
    method: 'POST',
    path: (_s, id) => `/workspaces/${id}/boards`,
    body: () => ({ title: 'New board' }),
    expected: { OWNER: ok(201), ADMIN: ok(201), MEMBER: ok(201) },
  },
  {
    name: 'GET /workspaces/:workspaceId/search/cards',
    method: 'GET',
    path: (_s, id) => `/workspaces/${id}/search/cards?q=card`,
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  // Routes addressed by a board / list / card id are in `CHILD_ID_ROUTES` below.
];

/** Same table shape for routes whose guarded id is a child resource (board, list, card ...). */
interface ChildIdRoute {
  name: string;
  method: Method;
  /** Builds the path from an id of the resource (real for the real case, random otherwise). */
  path: (resourceId: string, scenario: Scenario) => string;
  resource:
    | 'boardId'
    | 'listId'
    | 'cardId'
    | 'memberBoardId'
    | 'memberCardId'
    | 'labelId'
    | 'ownerCommentId'
    | 'memberCommentId'
    | 'ownerAttachmentId'
    | 'memberAttachmentId'
    | 'checklistItemId';
  body?: (s: Scenario) => object;
  expected: Record<Actors, Outcome>;
}

/**
 * Every route addressed by a board / list / card id. Rows added here get the 401, the
 * 404-for-non-members (identical to an unknown id) and the per-role checks automatically.
 * Uploading a file (multipart) has its own describe block below.
 */
const CHILD_ID_ROUTES: ChildIdRoute[] = [
  {
    name: 'GET /boards/:boardId',
    method: 'GET',
    resource: 'boardId',
    path: (id) => `/boards/${id}`,
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  {
    name: 'PATCH /boards/:boardId (board of another user)',
    method: 'PATCH',
    resource: 'boardId',
    path: (id) => `/boards/${id}`,
    body: () => ({ title: 'Renamed' }),
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: denied },
  },
  {
    name: 'PATCH /boards/:boardId (board created by the MEMBER)',
    method: 'PATCH',
    resource: 'memberBoardId',
    path: (id) => `/boards/${id}`,
    body: () => ({ title: 'Renamed' }),
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  {
    name: 'DELETE /boards/:boardId',
    method: 'DELETE',
    resource: 'boardId',
    path: (id) => `/boards/${id}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: denied },
  },
  {
    name: 'DELETE /boards/:boardId (board created by the MEMBER: still 403)',
    method: 'DELETE',
    resource: 'memberBoardId',
    path: (id) => `/boards/${id}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: denied },
  },
  {
    name: 'POST /boards/:boardId/lists',
    method: 'POST',
    resource: 'boardId',
    path: (id) => `/boards/${id}/lists`,
    body: () => ({ title: 'New list' }),
    expected: { OWNER: ok(201), ADMIN: ok(201), MEMBER: ok(201) },
  },
  {
    name: 'PATCH /lists/:listId',
    method: 'PATCH',
    resource: 'listId',
    path: (id) => `/lists/${id}`,
    body: () => ({ title: 'Renamed list' }),
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  {
    name: 'POST /lists/:listId/move',
    method: 'POST',
    resource: 'listId',
    path: (id) => `/lists/${id}/move`,
    body: () => ({ afterListId: null }),
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  {
    name: 'DELETE /lists/:listId',
    method: 'DELETE',
    resource: 'listId',
    path: (id) => `/lists/${id}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: denied },
  },
  {
    name: 'POST /lists/:listId/cards',
    method: 'POST',
    resource: 'listId',
    path: (id) => `/lists/${id}/cards`,
    body: () => ({ title: 'New card' }),
    expected: { OWNER: ok(201), ADMIN: ok(201), MEMBER: ok(201) },
  },
  {
    name: 'GET /cards/:cardId',
    method: 'GET',
    resource: 'cardId',
    path: (id) => `/cards/${id}`,
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  {
    name: 'PATCH /cards/:cardId',
    method: 'PATCH',
    resource: 'cardId',
    path: (id) => `/cards/${id}`,
    body: () => ({ title: 'Renamed card', completed: true }),
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  {
    name: 'POST /cards/:cardId/move',
    method: 'POST',
    resource: 'cardId',
    path: (id) => `/cards/${id}/move`,
    body: (s) => ({ listId: s.listId, afterCardId: null }),
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  {
    name: 'DELETE /cards/:cardId (card of another user)',
    method: 'DELETE',
    resource: 'cardId',
    path: (id) => `/cards/${id}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: denied },
  },
  {
    name: 'DELETE /cards/:cardId (card created by the MEMBER)',
    method: 'DELETE',
    resource: 'memberCardId',
    path: (id) => `/cards/${id}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: ok(204) },
  },
  // ---- assignees and labels of a card (card:write) ----
  {
    name: 'PUT /cards/:cardId/assignees/:userId',
    method: 'PUT',
    resource: 'cardId',
    path: (id, s) => `/cards/${id}/assignees/${s.memberId}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: ok(204) },
  },
  {
    name: 'DELETE /cards/:cardId/assignees/:userId',
    method: 'DELETE',
    resource: 'cardId',
    path: (id, s) => `/cards/${id}/assignees/${s.memberId}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: ok(204) },
  },
  {
    name: 'PUT /cards/:cardId/labels/:labelId',
    method: 'PUT',
    resource: 'cardId',
    path: (id, s) => `/cards/${id}/labels/${s.labelId}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: ok(204) },
  },
  {
    name: 'DELETE /cards/:cardId/labels/:labelId',
    method: 'DELETE',
    resource: 'cardId',
    path: (id, s) => `/cards/${id}/labels/${s.labelId}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: ok(204) },
  },
  // ---- checklist of a card (card:write) ----
  {
    name: 'POST /cards/:cardId/checklist',
    method: 'POST',
    resource: 'cardId',
    path: (id) => `/cards/${id}/checklist`,
    body: () => ({ title: 'New item' }),
    expected: { OWNER: ok(201), ADMIN: ok(201), MEMBER: ok(201) },
  },
  {
    name: 'PATCH /checklist-items/:itemId',
    method: 'PATCH',
    resource: 'checklistItemId',
    path: (id) => `/checklist-items/${id}`,
    body: () => ({ done: true }),
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  {
    name: 'POST /checklist-items/:itemId/move',
    method: 'POST',
    resource: 'checklistItemId',
    path: (id) => `/checklist-items/${id}/move`,
    body: () => ({ afterItemId: null }),
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  {
    name: 'DELETE /checklist-items/:itemId',
    method: 'DELETE',
    resource: 'checklistItemId',
    path: (id) => `/checklist-items/${id}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: ok(204) },
  },
  // ---- labels (label:write open, label:delete OWNER/ADMIN) ----
  {
    name: 'POST /boards/:boardId/labels',
    method: 'POST',
    resource: 'boardId',
    path: (id) => `/boards/${id}/labels`,
    body: () => ({ name: 'New label', color: 'BLUE' }),
    expected: { OWNER: ok(201), ADMIN: ok(201), MEMBER: ok(201) },
  },
  {
    name: 'PATCH /labels/:labelId',
    method: 'PATCH',
    resource: 'labelId',
    path: (id) => `/labels/${id}`,
    body: () => ({ name: 'Renamed label' }),
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  {
    name: 'DELETE /labels/:labelId',
    method: 'DELETE',
    resource: 'labelId',
    path: (id) => `/labels/${id}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: denied },
  },
  // ---- activity log (board:read, spec 8.9) ----
  {
    name: 'GET /boards/:boardId/activities',
    method: 'GET',
    resource: 'boardId',
    path: (id) => `/boards/${id}/activities`,
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  {
    name: 'GET /cards/:cardId/activities',
    method: 'GET',
    resource: 'cardId',
    path: (id) => `/cards/${id}/activities`,
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  // ---- comments (write open; edit author only; delete OWNER/ADMIN or own) ----
  {
    name: 'GET /cards/:cardId/comments',
    method: 'GET',
    resource: 'cardId',
    path: (id) => `/cards/${id}/comments`,
    expected: { OWNER: ok(200), ADMIN: ok(200), MEMBER: ok(200) },
  },
  {
    name: 'POST /cards/:cardId/comments',
    method: 'POST',
    resource: 'cardId',
    path: (id) => `/cards/${id}/comments`,
    body: () => ({ body: 'A comment' }),
    expected: { OWNER: ok(201), ADMIN: ok(201), MEMBER: ok(201) },
  },
  {
    name: 'PATCH /comments/:commentId (comment of the OWNER: author only)',
    method: 'PATCH',
    resource: 'ownerCommentId',
    path: (id) => `/comments/${id}`,
    body: () => ({ body: 'Edited' }),
    expected: { OWNER: ok(200), ADMIN: denied, MEMBER: denied },
  },
  {
    name: 'PATCH /comments/:commentId (comment of the MEMBER: author only)',
    method: 'PATCH',
    resource: 'memberCommentId',
    path: (id) => `/comments/${id}`,
    body: () => ({ body: 'Edited' }),
    expected: { OWNER: denied, ADMIN: denied, MEMBER: ok(200) },
  },
  {
    name: 'DELETE /comments/:commentId (comment of the OWNER)',
    method: 'DELETE',
    resource: 'ownerCommentId',
    path: (id) => `/comments/${id}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: denied },
  },
  {
    name: 'DELETE /comments/:commentId (comment of the MEMBER)',
    method: 'DELETE',
    resource: 'memberCommentId',
    path: (id) => `/comments/${id}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: ok(204) },
  },
  // ---- attachments (delete OWNER/ADMIN or own upload) ----
  {
    name: 'DELETE /attachments/:attachmentId (file of the OWNER)',
    method: 'DELETE',
    resource: 'ownerAttachmentId',
    path: (id) => `/attachments/${id}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: denied },
  },
  {
    name: 'DELETE /attachments/:attachmentId (file of the MEMBER)',
    method: 'DELETE',
    resource: 'memberAttachmentId',
    path: (id) => `/attachments/${id}`,
    expected: { OWNER: ok(204), ADMIN: ok(204), MEMBER: ok(204) },
  },
];

/** Routes whose access rule is "the invited e-mail", not workspace membership (spec 3.2, 8.4). */
interface RecipientRoute {
  name: string;
  method: Method;
  path: (s: Scenario) => string;
  /** `email`: an outsider whose e-mail matches; `other`: an outsider with another e-mail. */
  expected: { email: Outcome; other: Outcome; member: Outcome };
}

const RECIPIENT_ROUTES: RecipientRoute[] = [
  {
    name: 'GET /invitations',
    method: 'GET',
    path: () => '/invitations',
    expected: { email: ok(200), other: ok(200), member: ok(200) },
  },
  {
    name: 'GET /invitations/by-token/:token',
    method: 'GET',
    path: (s) => `/invitations/by-token/${s.inviteToken}`,
    // The preview is allowed to anybody signed in (the page shows only a masked e-mail).
    expected: { email: ok(200), other: ok(200), member: ok(200) },
  },
  {
    name: 'POST /invitations/:invitationId/accept',
    method: 'POST',
    path: (s) => `/invitations/${s.invitationId}/accept`,
    expected: {
      email: ok(200),
      other: { status: 403, code: ErrorCode.INVITATION_EMAIL_MISMATCH },
      member: { status: 403, code: ErrorCode.INVITATION_EMAIL_MISMATCH },
    },
  },
  {
    name: 'POST /invitations/:invitationId/decline',
    method: 'POST',
    path: (s) => `/invitations/${s.invitationId}/decline`,
    expected: {
      email: ok(204),
      other: { status: 403, code: ErrorCode.INVITATION_EMAIL_MISMATCH },
      member: { status: 403, code: ErrorCode.INVITATION_EMAIL_MISMATCH },
    },
  },
];

describe('access control matrix (e2e)', () => {
  let t: TestApp;
  let owner: Actor;
  let admin: Actor;
  let member: Actor;
  let targetMember: Actor;
  let targetAdmin: Actor;
  let heir: Actor;
  let outsider: Actor;
  /** An outsider whose e-mail matches the pending invitation of every scenario. */
  let invitee: Actor;
  let cloud: FakeCloudinary;
  const INVITEE_EMAIL = 'invited.person@example.test';

  const tokens: Record<Actors, () => string> = {
    OWNER: () => owner.token,
    ADMIN: () => admin.token,
    MEMBER: () => member.token,
  };

  beforeAll(async () => {
    // Attachments are enabled (with a fake provider) so that upload / delete routes are reachable.
    t = await createTestApp({ env: CLOUDINARY_TEST_ENV });
    cloud = fakeCloudinary(t);
    await resetDb(t.prisma);
    // Users and tokens are created once; every case gets its own workspace (see `scenario`).
    owner = await createActor(t, { name: 'Owner' });
    admin = await createActor(t, { name: 'Admin' });
    member = await createActor(t, { name: 'Member' });
    targetMember = await createActor(t, { name: 'Target Member' });
    targetAdmin = await createActor(t, { name: 'Target Admin' });
    heir = await createActor(t, { name: 'Heir' });
    outsider = await createActor(t, { name: 'Outsider' });
    invitee = await createActor(t, { name: 'Invitee', email: INVITEE_EMAIL });
  });
  afterAll(async () => {
    cloud.restore();
    await t.close();
  });

  /** A fresh workspace with the standard cast, a pending invitation and a board tree. */
  async function scenario(): Promise<Scenario> {
    const workspace = await createWorkspace(t, owner.token, {
      name: `Matrix ${randomUUID().slice(0, 8)}`,
    });
    // `createWorkspace` made `owner` the OWNER through the API; the rest is inserted directly.
    await addMember(t.prisma, workspace.id, admin.id, 'ADMIN');
    await addMember(t.prisma, workspace.id, member.id, 'MEMBER');
    await addMember(t.prisma, workspace.id, targetMember.id, 'MEMBER');
    await addMember(t.prisma, workspace.id, targetAdmin.id, 'ADMIN');
    await addMember(t.prisma, workspace.id, heir.id, 'MEMBER');
    const inviteToken = generateInvitationToken();
    const invitation = await t.prisma.workspaceInvitation.create({
      data: {
        workspaceId: workspace.id,
        email: INVITEE_EMAIL,
        role: 'MEMBER',
        tokenHash: hashInvitationToken(inviteToken),
        invitedById: owner.id,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const tree = await createBoardWithLists(t.prisma, workspace.id, owner.id, { lists: 1 });
    const memberTree = await createBoardWithLists(t.prisma, workspace.id, member.id, { lists: 1 });
    const cardId = tree.cardIds[0] ?? '';
    const label = await t.prisma.label.create({
      data: { boardId: tree.boardId, name: 'Bug', color: 'RED' },
      select: { id: true },
    });
    const comment = (authorId: string) =>
      t.prisma.comment.create({ data: { cardId, authorId, body: 'seed' }, select: { id: true } });
    const attachment = (uploadedById: string) =>
      t.prisma.attachment.create({
        data: {
          cardId,
          uploadedById,
          publicId: `taskflow-test/${randomUUID()}`,
          resourceType: 'image',
          url: 'https://res.cloudinary.com/demo/image/upload/v1/seed.png',
          fileName: 'seed.png',
          mimeType: 'image/png',
          sizeBytes: 4,
        },
        select: { id: true },
      });
    const [ownerComment, memberComment, ownerAttachment, memberAttachment] = await Promise.all([
      comment(owner.id),
      comment(member.id),
      attachment(owner.id),
      attachment(member.id),
    ]);
    const checklistItem = await t.prisma.checklistItem.create({
      data: { cardId, title: 'Step', position: 'a0' },
      select: { id: true },
    });
    return {
      checklistItemId: checklistItem.id,
      workspaceId: workspace.id,
      ownerId: owner.id,
      adminId: admin.id,
      memberId: member.id,
      targetMemberId: targetMember.id,
      targetAdminId: targetAdmin.id,
      heirId: heir.id,
      invitationId: invitation.id,
      inviteToken,
      boardId: tree.boardId,
      listId: tree.listIds[0] ?? '',
      cardId: tree.cardIds[0] ?? '',
      memberBoardId: memberTree.boardId,
      memberCardId: memberTree.cardIds[0] ?? '',
      labelId: label.id,
      ownerCommentId: ownerComment.id,
      memberCommentId: memberComment.id,
      ownerAttachmentId: ownerAttachment.id,
      memberAttachmentId: memberAttachment.id,
    };
  }

  describe.each(WORKSPACE_ROUTES)('$method $name', (route) => {
    it('answers 401 UNAUTHORIZED without a token', async () => {
      const s = await scenario();
      const res = await t.call(route.method, route.path(s, s.workspaceId), route.body?.(s), {});
      expectError(res, 401, ErrorCode.UNAUTHORIZED);
    });

    it('answers 404 NOT_FOUND to a non-member, byte-identical to a random workspace id', async () => {
      const s = await scenario();
      const real = await t.call(route.method, route.path(s, s.workspaceId), route.body?.(s), {
        token: outsider.token,
      });
      const phantom = await t.call(route.method, route.path(s, randomUUID()), route.body?.(s), {
        token: outsider.token,
      });
      const a = expectError(real, 404, ErrorCode.NOT_FOUND);
      const b = expectError(phantom, 404, ErrorCode.NOT_FOUND);
      expect({ ...a.error, requestId: '' }).toEqual({ ...b.error, requestId: '' });
    });

    it.each(['OWNER', 'ADMIN', 'MEMBER'] as const)(
      '%s gets the documented outcome',
      async (role) => {
        const s = await scenario();
        const expected = route.expected[role];
        const res = await t.call(route.method, route.path(s, s.workspaceId), route.body?.(s), {
          token: tokens[role](),
        });
        if (expected.code) {
          expectError(res, expected.status, expected.code);
        } else {
          expect(res.status).toBe(expected.status);
        }
      },
    );
  });

  describe.each(CHILD_ID_ROUTES)('$method $name', (route) => {
    it('answers 401 without a token and 404 to a non-member (same as a random id)', async () => {
      const s = await scenario();
      expectError(
        await t.call(route.method, route.path(s[route.resource], s), route.body?.(s), {}),
        401,
        ErrorCode.UNAUTHORIZED,
      );
      const real = await t.call(route.method, route.path(s[route.resource], s), route.body?.(s), {
        token: outsider.token,
      });
      const phantom = await t.call(route.method, route.path(randomUUID(), s), route.body?.(s), {
        token: outsider.token,
      });
      const a = expectError(real, 404, ErrorCode.NOT_FOUND);
      const b = expectError(phantom, 404, ErrorCode.NOT_FOUND);
      expect({ ...a.error, requestId: '' }).toEqual({ ...b.error, requestId: '' });
    });

    it.each(['OWNER', 'ADMIN', 'MEMBER'] as const)(
      '%s gets the documented outcome',
      async (role) => {
        const s = await scenario();
        const expected = route.expected[role];
        const res = await t.call(route.method, route.path(s[route.resource], s), route.body?.(s), {
          token: tokens[role](),
        });
        if (expected.code) {
          expectError(res, expected.status, expected.code);
        } else {
          expect(res.status).toBe(expected.status);
        }
      },
    );
  });

  describe('a sub-resource id that is not in the workspace answers 404, never 403, to every role', () => {
    it.each(['OWNER', 'ADMIN', 'MEMBER'] as const)('%s', async (role) => {
      const s = await scenario();
      const unknownTarget = await t.patch(
        `/workspaces/${s.workspaceId}/members/${randomUUID()}`,
        { role: 'ADMIN' },
        { token: tokens[role]() },
      );
      // MEMBER/ADMIN may get 404 (unknown target is resolved before the role check, spec 8.4).
      expectError(unknownTarget, 404, ErrorCode.NOT_FOUND);
      if (role !== 'MEMBER') {
        const unknownInvitation = await t.delete(
          `/workspaces/${s.workspaceId}/invitations/${randomUUID()}`,
          { token: tokens[role]() },
        );
        expectError(unknownInvitation, 404, ErrorCode.NOT_FOUND);
      }
    });
  });

  describe.each(RECIPIENT_ROUTES)(
    '$method $name (recipient-scoped, never 404 for non-members)',
    (route) => {
      it.each([
        ['an outsider with the invited e-mail', 'email'],
        ['an outsider with another e-mail', 'other'],
        ['a workspace MEMBER with another e-mail', 'member'],
      ] as const)('%s', async (_label, who) => {
        const s = await scenario();
        const token =
          who === 'email' ? invitee.token : who === 'other' ? outsider.token : member.token;
        const res = await t.call(route.method, route.path(s), undefined, { token });
        const expected = route.expected[who];
        if (expected.code) {
          expectError(res, expected.status, expected.code);
        } else {
          expect(res.status).toBe(expected.status);
        }
      });

      it('answers 401 without a token', async () => {
        const s = await scenario();
        const res = await t.call(route.method, route.path(s), undefined, {});
        expectError(res, 401, ErrorCode.UNAUTHORIZED);
      });
    },
  );

  describe('workspace-independent routes need only a session', () => {
    it('POST /workspaces and GET /workspaces work for a user who belongs to nothing', async () => {
      const loner = await createActor(t);
      await t.get('/workspaces', { token: loner.token }).expect(200);
      await t.post('/workspaces', { name: 'Mine' }, { token: loner.token }).expect(201);
    });

    it.each([
      ['GET', '/workspaces'],
      ['POST', '/workspaces'],
      ['GET', '/invitations'],
      ['GET', '/users/me'],
      ['PATCH', '/users/me'],
    ] as const)('%s %s answers 401 without a token', async (method, path) => {
      const res = await t.call(method, path, method === 'GET' ? undefined : {}, {});
      expectError(res, 401, ErrorCode.UNAUTHORIZED);
    });
  });

  it('the access matrix rows cover every merged workspace, member and invitation route', () => {
    // Guard against forgetting a row when a route is added: the controllers' route list is the
    // reference (method + path template). Update both tables together.
    const covered = new Set(
      [...WORKSPACE_ROUTES, ...RECIPIENT_ROUTES].map(
        (route) => `${route.method} ${route.name.split(' ')[1]}`,
      ),
    );
    const merged = [
      'GET /workspaces/:workspaceId',
      'PATCH /workspaces/:workspaceId',
      'DELETE /workspaces/:workspaceId',
      'POST /workspaces/:workspaceId/transfer-ownership',
      'GET /workspaces/:workspaceId/members',
      'PATCH /workspaces/:workspaceId/members/:userId',
      'DELETE /workspaces/:workspaceId/members/:userId',
      'POST /workspaces/:workspaceId/invitations',
      'GET /workspaces/:workspaceId/invitations',
      'DELETE /workspaces/:workspaceId/invitations/:invitationId',
      'GET /invitations',
      'GET /invitations/by-token/:token',
      'POST /invitations/:invitationId/accept',
      'POST /invitations/:invitationId/decline',
    ];
    for (const route of merged) {
      expect(covered).toContain(route);
    }
  });

  describe('POST /cards/:cardId/attachments (multipart, attachment:write)', () => {
    const upload = (path: string, token?: string) => {
      const req = request(t.server)
        .post(`/api/v1${path}`)
        .attach('file', Buffer.from('png'), { filename: 'a.png', contentType: 'image/png' });
      return token ? req.set('Authorization', `Bearer ${token}`) : req;
    };

    it('answers 401 without a token', async () => {
      const s = await scenario();
      expectError(await upload(`/cards/${s.cardId}/attachments`), 401, ErrorCode.UNAUTHORIZED);
    });

    it('answers 404 to a non-member, byte-identical to a random card id', async () => {
      const s = await scenario();
      const real = await upload(`/cards/${s.cardId}/attachments`, outsider.token);
      const phantom = await upload(`/cards/${randomUUID()}/attachments`, outsider.token);
      const a = expectError(real, 404, ErrorCode.NOT_FOUND);
      const b = expectError(phantom, 404, ErrorCode.NOT_FOUND);
      expect({ ...a.error, requestId: '' }).toEqual({ ...b.error, requestId: '' });
    });

    it.each(['OWNER', 'ADMIN', 'MEMBER'] as const)('%s may upload', async (role) => {
      const s = await scenario();
      const res = await upload(`/cards/${s.cardId}/attachments`, tokens[role]());
      expect(res.status).toBe(201);
    });
  });

  describe('notification routes are scoped to the caller, never to a workspace', () => {
    it.each([
      ['GET', '/notifications'],
      ['GET', '/notifications/unread-count'],
      ['POST', '/notifications/read-all'],
      ['PATCH', `/notifications/${randomUUID()}/read`],
    ] as const)('%s %s answers 401 without a token', async (method, path) => {
      expectError(await t.call(method, path, undefined, {}), 401, ErrorCode.UNAUTHORIZED);
    });

    it('answers 404 to everybody but the recipient (even workspace OWNER) and never lists foreign rows', async () => {
      const s = await scenario();
      const row = await t.prisma.notification.create({
        data: {
          userId: member.id,
          type: 'CARD_ASSIGNED',
          actorId: owner.id,
          workspaceId: s.workspaceId,
          boardId: s.boardId,
          cardId: s.cardId,
          data: { cardTitle: 'Card 1', boardTitle: 'Roadmap' },
        },
      });
      for (const other of [owner, admin, outsider]) {
        expectError(
          await t.patch(`/notifications/${row.id}/read`, undefined, { token: other.token }),
          404,
          ErrorCode.NOT_FOUND,
        );
        const list = await t.get('/notifications', { token: other.token }).expect(200);
        expect((list.body as { items: { id: string }[] }).items.map((n) => n.id)).not.toContain(
          row.id,
        );
      }
      await t
        .patch(`/notifications/${row.id}/read`, undefined, { token: member.token })
        .expect(200);
    });
  });

  it('every controller route is in a matrix table or explicitly covered elsewhere', () => {
    // Reads the @Controller / @Get... decorators of src/**/*.controller.ts, so a route added later
    // fails this test until it gets a row above (or an entry with the reason in COVERED_ELSEWHERE).
    const normalise = (path: string) => path.replace(/:[A-Za-z]+/g, ':p');
    const inTables = new Set(
      [...WORKSPACE_ROUTES, ...CHILD_ID_ROUTES, ...RECIPIENT_ROUTES].map(
        (route) => `${route.method} ${normalise(route.name.split(' ')[1] ?? '')}`,
      ),
    );
    const COVERED_ELSEWHERE = new Set(
      [
        // Session-only routes (workspace independent): 401 test above and in auth/members specs.
        'GET /workspaces',
        'POST /workspaces',
        'GET /users/me',
        'PATCH /users/me',
        // Public or auth-flow routes: auth.e2e-spec.ts, app-config.e2e-spec.ts, health.e2e-spec.ts.
        'POST /auth/register',
        'POST /auth/login',
        'POST /auth/demo-login',
        'POST /auth/refresh',
        'POST /auth/logout',
        'GET /auth/google',
        'GET /auth/google/callback',
        'GET /config',
        'GET /health',
        // Multipart upload and caller-scoped notifications: dedicated describe blocks above.
        'POST /cards/:cardId/attachments',
        'GET /notifications',
        'GET /notifications/unread-count',
        'PATCH /notifications/:notificationId/read',
        'POST /notifications/read-all',
      ].map(normalise),
    );

    const srcDir = join(__dirname, '..', 'src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          walk(full);
        } else if (entry.endsWith('.controller.ts')) {
          files.push(full);
        }
      }
    };
    walk(srcDir);

    const found: string[] = [];
    for (const file of files) {
      let prefix = '';
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(
        /@(Controller|Get|Post|Put|Patch|Delete)\(\s*(?:'([^']*)')?\s*\)/g,
      )) {
        const [, decorator, argument = ''] = match;
        if (decorator === 'Controller') {
          prefix = argument;
        } else {
          const path = [prefix, argument].filter(Boolean).join('/');
          found.push(`${decorator?.toUpperCase()} /${path}`);
        }
      }
    }
    expect(found.length).toBeGreaterThan(50);

    const uncovered = found
      .map(normalise)
      .filter((route) => !inTables.has(route) && !COVERED_ELSEWHERE.has(route));
    expect(uncovered).toEqual([]);
  });

  it('keeps the matrix aligned with the roles of the shared permission table', () => {
    const roles: Role[] = ['OWNER', 'ADMIN', 'MEMBER'];
    for (const route of WORKSPACE_ROUTES) {
      expect(Object.keys(route.expected).sort()).toEqual([...roles].sort());
    }
  });
});
