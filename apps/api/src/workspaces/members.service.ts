import { Injectable } from '@nestjs/common';
import {
  type Action,
  ErrorCode,
  type MemberDto,
  type Role,
  type TransferOwnershipInput,
  type UpdateMemberRoleInput,
} from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import { DOMAIN_EVENTS } from '../events/domain-events';
import { baseEvent, DomainEvents } from '../events/domain-events.service';
import { PrismaService, type PrismaTx } from '../prisma/prisma.service';
import { MEMBER_SELECT, sortMembers, toMemberDto } from './workspace.mappers';

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: DomainEvents,
  ) {}

  /** OWNER -> ADMIN -> MEMBER, then by name (spec 8.4). */
  async list(userId: string, workspaceId: string): Promise<MemberDto[]> {
    const access = await this.access.forWorkspace(userId, workspaceId);
    this.access.assert(access, 'workspace:read');
    return this.listMembers(this.prisma, workspaceId);
  }

  /**
   * MEMBER <-> ADMIN only (OWNER changes through transfer-ownership). Order of checks:
   * non-member 404 -> unknown target 404 -> OWNER target 403 CANNOT_MODIFY_OWNER -> role 403.
   */
  async changeRole(
    ctx: MutationContext,
    workspaceId: string,
    targetUserId: string,
    input: UpdateMemberRoleInput,
  ): Promise<MemberDto> {
    const access = await this.access.forWorkspace(ctx.actorId, workspaceId);
    const target = await this.findTarget(this.prisma, workspaceId, targetUserId);
    this.assertNotOwner(target.role);
    this.access.assert(access, 'member:change_role');

    const result = await this.prisma.$transaction(async (tx) => {
      const current = await this.findTarget(tx, workspaceId, targetUserId);
      this.assertNotOwner(current.role);
      if (current.role === input.role) {
        return { member: current, previousRole: current.role, changed: false };
      }
      // `role: { not: 'OWNER' }` keeps a concurrent transfer-ownership from leaving the workspace
      // without an owner: the row no longer matches, Prisma raises P2025 and the filter answers 404.
      const member = await tx.workspaceMember.update({
        where: {
          workspaceId_userId: { workspaceId, userId: targetUserId },
          role: { not: 'OWNER' },
        },
        data: { role: input.role },
        select: MEMBER_SELECT,
      });
      return { member, previousRole: current.role, changed: true };
    });

    const member = toMemberDto(result.member);
    if (result.changed) {
      this.events.emit(DOMAIN_EVENTS.WORKSPACE_MEMBER_ROLE_CHANGED, {
        ...baseEvent(ctx, access),
        member,
        previousRole: result.previousRole,
      });
    }
    return member;
  }

  /**
   * Removes a member, or lets the actor leave when `targetUserId` is themselves (US-WS-06).
   * Their card assignments in this workspace go away in the same transaction (spec 7.2).
   */
  async remove(ctx: MutationContext, workspaceId: string, targetUserId: string): Promise<void> {
    const access = await this.access.forWorkspace(ctx.actorId, workspaceId);
    const isSelf = targetUserId === ctx.actorId;
    // The role the permission check below was based on; the delete is filtered on it.
    let checkedRole: Role = access.role;

    if (isSelf) {
      if (access.role === 'OWNER') {
        throw new AppError(ErrorCode.OWNER_CANNOT_LEAVE, 'The owner cannot leave the workspace');
      }
      this.access.assert(access, 'member:leave');
    } else {
      const target = await this.findTarget(this.prisma, workspaceId, targetUserId);
      this.assertNotOwner(target.role);
      this.access.assert(access, removeAction(target.role));
      checkedRole = target.role;
    }

    const boardIds = await this.prisma.$transaction(async (tx) => {
      let removed = await tx.workspaceMember.deleteMany({
        where: { workspaceId, userId: targetUserId, role: checkedRole },
      });
      if (removed.count === 0) {
        // The membership changed after the checks above (removed, promoted, demoted). Re-read it
        // and answer from the CURRENT state: 404 when gone, otherwise re-run the same rules.
        const current = await tx.workspaceMember.findUnique({
          where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
          select: { role: true },
        });
        if (!current) {
          throw AppError.notFound();
        }
        if (current.role === 'OWNER') {
          throw isSelf
            ? new AppError(ErrorCode.OWNER_CANNOT_LEAVE, 'The owner cannot leave the workspace')
            : new AppError(ErrorCode.CANNOT_MODIFY_OWNER, 'The workspace owner cannot be modified');
        }
        if (!isSelf) {
          this.access.assert(access, removeAction(current.role));
        }
        removed = await tx.workspaceMember.deleteMany({
          where: { workspaceId, userId: targetUserId, role: current.role },
        });
        if (removed.count === 0) {
          throw AppError.notFound();
        }
      }
      await tx.cardAssignee.deleteMany({
        where: { userId: targetUserId, card: { board: { workspaceId } } },
      });
      const boards = await tx.board.findMany({ where: { workspaceId }, select: { id: true } });
      return boards.map((board) => board.id);
    });

    this.events.emit(DOMAIN_EVENTS.WORKSPACE_MEMBER_REMOVED, {
      ...baseEvent(ctx, access),
      userId: targetUserId,
      reason: isSelf ? 'LEFT' : 'REMOVED',
      boardIds,
    });
  }

  /**
   * One transaction: the old owner is demoted to ADMIN FIRST, then the target is promoted, so the
   * partial unique index `workspace_members_one_owner` is never violated (spec 7.2, US-WS-07).
   */
  async transferOwnership(
    ctx: MutationContext,
    workspaceId: string,
    input: TransferOwnershipInput,
  ): Promise<MemberDto[]> {
    const access = await this.access.forWorkspace(ctx.actorId, workspaceId);
    this.access.assert(access, 'workspace:transfer');
    if (input.userId === ctx.actorId) {
      throw AppError.validation([
        { path: 'userId', message: 'Ownership cannot be transferred to yourself' },
      ]);
    }

    const members = await this.prisma.$transaction(async (tx) => {
      const target = await tx.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: input.userId } },
        select: { role: true },
      });
      if (!target) {
        throw new AppError(
          ErrorCode.TARGET_NOT_MEMBER,
          'The target user is not a workspace member',
        );
      }
      const demoted = await tx.workspaceMember.updateMany({
        where: { workspaceId, userId: ctx.actorId, role: 'OWNER' },
        data: { role: 'ADMIN' },
      });
      if (demoted.count !== 1) {
        // The ownership moved to somebody else between the permission check and now.
        throw AppError.forbidden();
      }
      const promoted = await tx.workspaceMember.updateMany({
        where: { workspaceId, userId: input.userId },
        data: { role: 'OWNER' },
      });
      if (promoted.count !== 1) {
        // The target left the workspace after the read above; the demotion rolls back with the tx.
        throw new AppError(
          ErrorCode.TARGET_NOT_MEMBER,
          'The target user is not a workspace member',
        );
      }
      return this.listMembers(tx, workspaceId);
    });

    this.events.emit(DOMAIN_EVENTS.WORKSPACE_OWNERSHIP_TRANSFERRED, {
      ...baseEvent(ctx, access),
      previousOwnerId: ctx.actorId,
      newOwnerId: input.userId,
      members,
    });
    return members;
  }

  private async listMembers(
    client: Pick<PrismaTx, 'workspaceMember'>,
    workspaceId: string,
  ): Promise<MemberDto[]> {
    const rows = await client.workspaceMember.findMany({
      where: { workspaceId },
      select: MEMBER_SELECT,
    });
    return sortMembers(rows.map(toMemberDto));
  }

  /** The target must be a member of the same workspace, otherwise `404 NOT_FOUND`. */
  private async findTarget(
    client: Pick<PrismaTx, 'workspaceMember'>,
    workspaceId: string,
    userId: string,
  ) {
    const target = await client.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: MEMBER_SELECT,
    });
    if (!target) {
      throw AppError.notFound();
    }
    return target;
  }

  private assertNotOwner(role: Role): void {
    if (role === 'OWNER') {
      throw new AppError(ErrorCode.CANNOT_MODIFY_OWNER, 'The workspace owner cannot be modified');
    }
  }
}

function removeAction(targetRole: Role): Action {
  return targetRole === 'ADMIN' ? 'member:remove_admin' : 'member:remove_member';
}
