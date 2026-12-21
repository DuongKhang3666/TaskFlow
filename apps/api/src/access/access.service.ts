import { Injectable } from '@nestjs/common';
import { type Action, can, canWithOwnership, ROLES, type Role } from '@taskflow/shared';
import { AppError } from '../common/errors/app-error';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type {
  AccessContext,
  AttachmentAccess,
  BoardAccess,
  CardAccess,
  ChecklistItemAccess,
  CommentAccess,
  LabelAccess,
  ListAccess,
} from './access.types';

/** Loose shape check: only protects the `::uuid` cast from garbage (e.g. socket payloads). */
const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface MembershipRow {
  workspaceId: string;
  boardId: string;
  role: string;
}

function toRole(value: string): Role {
  const role = ROLES.find((candidate) => candidate === value);
  if (!role) {
    throw new Error(`Unexpected workspace role "${value}"`);
  }
  return role;
}

/**
 * Resolves "who may do what on which resource" (spec 3, 6.3, S9).
 *
 * Every `forX` is ONE query that joins the resource up to `workspace_members` filtered by the
 * acting user. A missing resource and a non-member produce the same `404 NOT_FOUND`, so the
 * existence of a resource is never revealed to outsiders. `assert*` then answers `403 FORBIDDEN`
 * from the shared permission matrix.
 */
@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  async forWorkspace(userId: string, workspaceId: string): Promise<AccessContext> {
    if (!UUID_SHAPE.test(workspaceId) || !UUID_SHAPE.test(userId)) {
      throw AppError.notFound();
    }
    const member = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { role: true },
    });
    if (!member) {
      throw AppError.notFound();
    }
    return { userId, workspaceId, role: toRole(member.role), boardId: null };
  }

  async forBoard(userId: string, boardId: string): Promise<BoardAccess> {
    const row = await this.queryOne<MembershipRow & { createdById: string | null }>(
      userId,
      boardId,
      Prisma.sql`
        SELECT b.workspace_id AS "workspaceId", b.id AS "boardId", b.created_by_id AS "createdById",
               wm.role::text AS "role"
        FROM boards b
        JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = ${userId}::uuid
        WHERE b.id = ${boardId}::uuid`,
    );
    return {
      userId,
      workspaceId: row.workspaceId,
      role: toRole(row.role),
      boardId: row.boardId,
      createdById: row.createdById,
    };
  }

  async forList(userId: string, listId: string): Promise<ListAccess> {
    const row = await this.queryOne<MembershipRow>(
      userId,
      listId,
      Prisma.sql`
        SELECT b.workspace_id AS "workspaceId", b.id AS "boardId", wm.role::text AS "role"
        FROM lists l
        JOIN boards b ON b.id = l.board_id
        JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = ${userId}::uuid
        WHERE l.id = ${listId}::uuid`,
    );
    return {
      userId,
      workspaceId: row.workspaceId,
      role: toRole(row.role),
      boardId: row.boardId,
      listId,
    };
  }

  async forCard(userId: string, cardId: string): Promise<CardAccess> {
    const row = await this.queryOne<MembershipRow & { listId: string; createdById: string | null }>(
      userId,
      cardId,
      Prisma.sql`
        SELECT b.workspace_id AS "workspaceId", b.id AS "boardId", c.list_id AS "listId",
               c.created_by_id AS "createdById", wm.role::text AS "role"
        FROM cards c
        JOIN boards b ON b.id = c.board_id
        JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = ${userId}::uuid
        WHERE c.id = ${cardId}::uuid`,
    );
    return {
      userId,
      workspaceId: row.workspaceId,
      role: toRole(row.role),
      boardId: row.boardId,
      cardId,
      listId: row.listId,
      createdById: row.createdById,
    };
  }

  async forChecklistItem(userId: string, itemId: string): Promise<ChecklistItemAccess> {
    const row = await this.queryOne<MembershipRow & { itemId: string; cardId: string }>(
      userId,
      itemId,
      Prisma.sql`
        SELECT b.workspace_id AS "workspaceId", b.id AS "boardId", ci.id AS "itemId",
               ci.card_id AS "cardId", wm.role::text AS "role"
        FROM checklist_items ci
        JOIN cards c ON c.id = ci.card_id
        JOIN boards b ON b.id = c.board_id
        JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = ${userId}::uuid
        WHERE ci.id = ${itemId}::uuid`,
    );
    return {
      userId,
      workspaceId: row.workspaceId,
      role: toRole(row.role),
      boardId: row.boardId,
      itemId: row.itemId,
      cardId: row.cardId,
    };
  }

  async forLabel(userId: string, labelId: string): Promise<LabelAccess> {
    const row = await this.queryOne<MembershipRow>(
      userId,
      labelId,
      Prisma.sql`
        SELECT b.workspace_id AS "workspaceId", b.id AS "boardId", wm.role::text AS "role"
        FROM labels lb
        JOIN boards b ON b.id = lb.board_id
        JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = ${userId}::uuid
        WHERE lb.id = ${labelId}::uuid`,
    );
    return {
      userId,
      workspaceId: row.workspaceId,
      role: toRole(row.role),
      boardId: row.boardId,
      labelId,
    };
  }

  async forComment(userId: string, commentId: string): Promise<CommentAccess> {
    const row = await this.queryOne<MembershipRow & { cardId: string; authorId: string }>(
      userId,
      commentId,
      Prisma.sql`
        SELECT b.workspace_id AS "workspaceId", b.id AS "boardId", cm.card_id AS "cardId",
               cm.author_id AS "authorId", wm.role::text AS "role"
        FROM comments cm
        JOIN cards c ON c.id = cm.card_id
        JOIN boards b ON b.id = c.board_id
        JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = ${userId}::uuid
        WHERE cm.id = ${commentId}::uuid`,
    );
    return {
      userId,
      workspaceId: row.workspaceId,
      role: toRole(row.role),
      boardId: row.boardId,
      commentId,
      cardId: row.cardId,
      authorId: row.authorId,
    };
  }

  async forAttachment(userId: string, attachmentId: string): Promise<AttachmentAccess> {
    const row = await this.queryOne<
      MembershipRow & { cardId: string; uploadedById: string | null }
    >(
      userId,
      attachmentId,
      Prisma.sql`
        SELECT b.workspace_id AS "workspaceId", b.id AS "boardId", a.card_id AS "cardId",
               a.uploaded_by_id AS "uploadedById", wm.role::text AS "role"
        FROM attachments a
        JOIN cards c ON c.id = a.card_id
        JOIN boards b ON b.id = c.board_id
        JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = ${userId}::uuid
        WHERE a.id = ${attachmentId}::uuid`,
    );
    return {
      userId,
      workspaceId: row.workspaceId,
      role: toRole(row.role),
      boardId: row.boardId,
      attachmentId,
      cardId: row.cardId,
      uploadedById: row.uploadedById,
    };
  }

  /** `403 FORBIDDEN` unless the role may perform `action` without any ownership condition. */
  assert(ctx: Pick<AccessContext, 'role'>, action: Action): void {
    if (!can(ctx.role, action)) {
      throw AppError.forbidden();
    }
  }

  /** Like `assert`, for the 🟡 cells: allowed when the role has the grant or `isOwner` is true. */
  assertWithOwnership(ctx: Pick<AccessContext, 'role'>, action: Action, isOwner: boolean): void {
    if (!canWithOwnership(ctx.role, action, isOwner)) {
      throw AppError.forbidden();
    }
  }

  /** Runs the join query; no row means the resource does not exist or the user is not a member. */
  private async queryOne<Row>(userId: string, resourceId: string, query: Prisma.Sql): Promise<Row> {
    // An id that is not a uuid can never match a row; answering 404 (not a 500 from the `::uuid` cast).
    if (!UUID_SHAPE.test(resourceId) || !UUID_SHAPE.test(userId)) {
      throw AppError.notFound();
    }
    const rows = await this.prisma.$queryRaw<Row[]>(query);
    const row = rows[0];
    if (!row) {
      throw AppError.notFound();
    }
    return row;
  }
}
