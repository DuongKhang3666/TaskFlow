import {
  ATTACHMENT_RESOURCE_TYPES,
  type InvitableRole,
  INVITABLE_ROLES,
  type InvitationDto,
  type MemberDto,
  ROLE_RANK,
  type Role,
  type UserSummary,
  type WorkspaceDto,
} from '@taskflow/shared';
import type { AttachmentRef, WorkspaceSnapshot } from '../events/domain-events';
import type { Prisma } from '../generated/prisma/client';

/** Prisma `select` fragments shared by the workspace services (only the fields the DTOs need). */
export const USER_SUMMARY_SELECT = {
  id: true,
  name: true,
  avatarUrl: true,
} satisfies Prisma.UserSelect;

export const MEMBER_SELECT = {
  role: true,
  joinedAt: true,
  user: { select: { id: true, name: true, avatarUrl: true, email: true } },
} satisfies Prisma.WorkspaceMemberSelect;

export const WORKSPACE_SELECT = {
  id: true,
  name: true,
  description: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { members: true } },
} satisfies Prisma.WorkspaceSelect;

export const INVITATION_SELECT = {
  id: true,
  workspaceId: true,
  email: true,
  role: true,
  status: true,
  expiresAt: true,
  createdAt: true,
  invitedBy: { select: USER_SUMMARY_SELECT },
} satisfies Prisma.WorkspaceInvitationSelect;

export type MemberRow = Prisma.WorkspaceMemberGetPayload<{ select: typeof MEMBER_SELECT }>;
export type WorkspaceRow = Prisma.WorkspaceGetPayload<{ select: typeof WORKSPACE_SELECT }>;
export type InvitationRow = Prisma.WorkspaceInvitationGetPayload<{
  select: typeof INVITATION_SELECT;
}>;

export function toWorkspaceDto(row: WorkspaceRow, myRole: Role): WorkspaceDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    myRole,
    memberCount: row._count.members,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toWorkspaceSnapshot(
  row: Pick<WorkspaceRow, 'id' | 'name' | 'description' | 'createdAt' | 'updatedAt'>,
): WorkspaceSnapshot {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toMemberDto(row: MemberRow): MemberDto {
  return {
    user: {
      id: row.user.id,
      name: row.user.name,
      avatarUrl: row.user.avatarUrl,
      email: row.user.email,
    },
    role: row.role,
    joinedAt: row.joinedAt.toISOString(),
  };
}

/** OWNER first, then ADMIN, then MEMBER; inside a role by name (case-insensitive), then user id. */
export function sortMembers(members: MemberDto[]): MemberDto[] {
  return [...members].sort(
    (a, b) =>
      ROLE_RANK[a.role] - ROLE_RANK[b.role] ||
      a.user.name.localeCompare(b.user.name, undefined, { sensitivity: 'base' }) ||
      (a.user.id < b.user.id ? -1 : a.user.id > b.user.id ? 1 : 0),
  );
}

/** An invitation can never grant OWNER (zod blocks it); anything else is corrupted data. */
export function toInvitableRole(role: Role): InvitableRole {
  const invitable = INVITABLE_ROLES.find((candidate) => candidate === role);
  if (!invitable) {
    throw new Error(`Invitation with non-invitable role "${role}"`);
  }
  return invitable;
}

export function toUserSummary(user: {
  id: string;
  name: string;
  avatarUrl: string | null;
}): UserSummary {
  return { id: user.id, name: user.name, avatarUrl: user.avatarUrl };
}

export function toInvitationDto(row: InvitationRow): InvitationDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    email: row.email,
    role: toInvitableRole(row.role),
    status: row.status,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    invitedBy: row.invitedBy ? toUserSummary(row.invitedBy) : null,
  };
}

/** Narrows the free-form `attachments.resource_type` column to what Cloudinary accepts. */
export function toAttachmentRef(row: { publicId: string; resourceType: string }): AttachmentRef {
  const resourceType = ATTACHMENT_RESOURCE_TYPES.find(
    (candidate) => candidate === row.resourceType,
  );
  return { publicId: row.publicId, resourceType: resourceType ?? 'raw' };
}
