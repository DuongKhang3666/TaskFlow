import { Injectable } from '@nestjs/common';
import type { CreateWorkspaceInput, UpdateWorkspaceInput, WorkspaceDto } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import { DOMAIN_EVENTS, type FieldChange } from '../events/domain-events';
import { baseEvent, DomainEvents } from '../events/domain-events.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  toAttachmentRef,
  toWorkspaceDto,
  toWorkspaceSnapshot,
  WORKSPACE_SELECT,
} from './workspace.mappers';

@Injectable()
export class WorkspacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: DomainEvents,
  ) {}

  /** Workspaces of the user with their role and member count, newest first (US-WS-02). */
  async list(userId: string): Promise<WorkspaceDto[]> {
    const memberships = await this.prisma.workspaceMember.findMany({
      where: { userId },
      select: { role: true, workspace: { select: WORKSPACE_SELECT } },
      orderBy: [{ workspace: { createdAt: 'desc' } }, { workspaceId: 'desc' }],
    });
    return memberships.map((membership) => toWorkspaceDto(membership.workspace, membership.role));
  }

  /** The creator becomes the OWNER in the same transaction (US-WS-01). */
  async create(ctx: MutationContext, input: CreateWorkspaceInput): Promise<WorkspaceDto> {
    const workspace = await this.prisma.workspace.create({
      data: {
        name: input.name,
        description: input.description ?? null,
        members: { create: { userId: ctx.actorId, role: 'OWNER' } },
      },
      select: WORKSPACE_SELECT,
    });
    return toWorkspaceDto(workspace, 'OWNER');
  }

  async get(userId: string, workspaceId: string): Promise<WorkspaceDto> {
    const access = await this.access.forWorkspace(userId, workspaceId);
    this.access.assert(access, 'workspace:read');
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: WORKSPACE_SELECT,
    });
    if (!workspace) {
      throw AppError.notFound();
    }
    return toWorkspaceDto(workspace, access.role);
  }

  async update(
    ctx: MutationContext,
    workspaceId: string,
    input: UpdateWorkspaceInput,
  ): Promise<WorkspaceDto> {
    const access = await this.access.forWorkspace(ctx.actorId, workspaceId);
    this.access.assert(access, 'workspace:update');

    const { workspace, changes } = await this.prisma.$transaction(async (tx) => {
      const current = await tx.workspace.findUnique({
        where: { id: workspaceId },
        select: WORKSPACE_SELECT,
      });
      if (!current) {
        throw AppError.notFound();
      }
      const changes: FieldChange[] = [];
      if (input.name !== undefined && input.name !== current.name) {
        changes.push({ field: 'name', from: current.name, to: input.name });
      }
      if (input.description !== undefined && input.description !== current.description) {
        changes.push({ field: 'description', from: current.description, to: input.description });
      }
      if (changes.length === 0) {
        return { workspace: current, changes };
      }
      const updated = await tx.workspace.update({
        where: { id: workspaceId },
        data: {
          ...(input.name !== undefined && { name: input.name }),
          ...(input.description !== undefined && { description: input.description }),
        },
        select: WORKSPACE_SELECT,
      });
      return { workspace: updated, changes };
    });

    if (changes.length > 0) {
      this.events.emit(DOMAIN_EVENTS.WORKSPACE_UPDATED, {
        ...baseEvent(ctx, access),
        workspace: toWorkspaceSnapshot(workspace),
        changes,
      });
    }
    return toWorkspaceDto(workspace, access.role);
  }

  /**
   * Hard delete; the database cascades to boards, lists, cards, comments, attachments and
   * invitations (spec 7.5). Everything listeners need afterwards is collected BEFORE the delete.
   */
  async remove(ctx: MutationContext, workspaceId: string): Promise<void> {
    const access = await this.access.forWorkspace(ctx.actorId, workspaceId);
    this.access.assert(access, 'workspace:delete');

    const snapshot = await this.prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.findUnique({
        where: { id: workspaceId },
        select: {
          id: true,
          name: true,
          members: { select: { userId: true } },
          boards: { select: { id: true } },
        },
      });
      if (!workspace) {
        throw AppError.notFound();
      }
      const attachments = await tx.attachment.findMany({
        where: { card: { board: { workspaceId } } },
        select: { publicId: true, resourceType: true },
      });
      await tx.workspace.delete({ where: { id: workspaceId } });
      return {
        workspace: { id: workspace.id, name: workspace.name },
        memberUserIds: workspace.members.map((member) => member.userId),
        boardIds: workspace.boards.map((board) => board.id),
        attachments: attachments.map(toAttachmentRef),
      };
    });

    this.events.emit(DOMAIN_EVENTS.WORKSPACE_DELETED, { ...baseEvent(ctx, access), ...snapshot });
  }
}
