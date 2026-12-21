import { Injectable } from '@nestjs/common';
import {
  type CreateInvitationInput,
  type CreateInvitationResponse,
  ErrorCode,
  INVITATION_TTL_DAYS,
  type InvitationDto,
  type InvitationPreviewDto,
  type MyInvitationDto,
  type WorkspaceDto,
} from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import { AppConfig } from '../config/app-config';
import { DOMAIN_EVENTS } from '../events/domain-events';
import { baseEvent, DomainEvents } from '../events/domain-events.service';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService, type PrismaTx } from '../prisma/prisma.service';
import {
  buildInviteUrl,
  emailsMatch,
  generateInvitationToken,
  hashInvitationToken,
  maskEmail,
} from './invitation-token';
import { isUniqueViolation } from './prisma-errors';
import {
  INVITATION_SELECT,
  MEMBER_SELECT,
  toInvitableRole,
  toInvitationDto,
  toMemberDto,
  toUserSummary,
  toWorkspaceDto,
  WORKSPACE_SELECT,
} from './workspace.mappers';

const DAY_MS = 24 * 60 * 60 * 1000;

const WORKSPACE_REF_SELECT = { select: { id: true, name: true } } as const;

type InvitationClient = Pick<PrismaTx, 'workspaceInvitation'>;

/** Workspace-scoped (create / list / revoke) and recipient-scoped (mine / preview / accept / decline). */
@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: DomainEvents,
    private readonly config: AppConfig,
  ) {}

  // --- workspace-scoped ------------------------------------------------------------------------

  /** US-WS-04. The ADMIN-invites-ADMIN rule is the `invitation:create_admin` cell of the matrix. */
  async create(
    ctx: MutationContext,
    workspaceId: string,
    input: CreateInvitationInput,
  ): Promise<CreateInvitationResponse> {
    const access = await this.access.forWorkspace(ctx.actorId, workspaceId);
    this.access.assert(
      access,
      input.role === 'ADMIN' ? 'invitation:create_admin' : 'invitation:create_member',
    );

    // An expired PENDING row would still hold the partial unique index, so settle it first.
    await this.expireStale(this.prisma, { workspaceId, email: input.email });

    const token = generateInvitationToken();
    let created;
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const alreadyMember = await tx.workspaceMember.findFirst({
          where: { workspaceId, user: { email: input.email } },
          select: { userId: true },
        });
        if (alreadyMember) {
          throw new AppError(ErrorCode.ALREADY_MEMBER, 'This user is already a member');
        }
        const pending = await tx.workspaceInvitation.findFirst({
          where: { workspaceId, email: input.email, status: 'PENDING' },
          select: { id: true },
        });
        if (pending) {
          throw pendingExists();
        }
        return tx.workspaceInvitation.create({
          data: {
            workspaceId,
            email: input.email,
            role: input.role,
            tokenHash: hashInvitationToken(token),
            invitedById: ctx.actorId,
            expiresAt: new Date(Date.now() + INVITATION_TTL_DAYS * DAY_MS),
          },
          select: { ...INVITATION_SELECT, workspace: { select: { name: true } } },
        });
      });
    } catch (error) {
      // Lost a race with a concurrent invite for the same e-mail (partial unique index).
      throw isUniqueViolation(error) ? pendingExists() : error;
    }

    const invitation = toInvitationDto(created);
    const inviteUrl = buildInviteUrl(this.config.env.WEB_URL, token);
    this.events.emit(DOMAIN_EVENTS.INVITATION_CREATED, {
      ...baseEvent(ctx, access),
      invitation,
      workspaceName: created.workspace.name,
      inviterName: created.invitedBy?.name ?? null,
      role: invitation.role,
      inviteUrl,
    });
    return { invitation, inviteUrl };
  }

  /** Pending invitations of the workspace, newest first (US-WS-04 management view). */
  async listPending(userId: string, workspaceId: string): Promise<InvitationDto[]> {
    const access = await this.access.forWorkspace(userId, workspaceId);
    this.access.assert(access, 'invitation:manage');
    await this.expireStale(this.prisma, { workspaceId });
    const rows = await this.prisma.workspaceInvitation.findMany({
      where: { workspaceId, status: 'PENDING' },
      select: INVITATION_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(toInvitationDto);
  }

  async revoke(ctx: MutationContext, workspaceId: string, invitationId: string): Promise<void> {
    const access = await this.access.forWorkspace(ctx.actorId, workspaceId);
    this.access.assert(access, 'invitation:manage');
    await this.expireStale(this.prisma, { id: invitationId, workspaceId });

    const invitation = await this.prisma.workspaceInvitation.findFirst({
      where: { id: invitationId, workspaceId },
      select: { id: true },
    });
    if (!invitation) {
      throw AppError.notFound();
    }
    const revoked = await this.prisma.workspaceInvitation.updateMany({
      where: { id: invitationId, workspaceId, status: 'PENDING' },
      data: { status: 'REVOKED', respondedAt: new Date() },
    });
    if (revoked.count === 0) {
      throw invalidState();
    }
  }

  // --- recipient-scoped ------------------------------------------------------------------------

  /** Pending invitations addressed to the e-mail of the current user (US-WS-02 AC2). */
  async listMine(userId: string): Promise<MyInvitationDto[]> {
    const { email } = await this.currentUser(userId);
    await this.expireStale(this.prisma, { email });
    const rows = await this.prisma.workspaceInvitation.findMany({
      where: { email, status: 'PENDING' },
      select: { ...INVITATION_SELECT, workspace: WORKSPACE_REF_SELECT },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map((row) => ({ ...toInvitationDto(row), workspace: row.workspace }));
  }

  /** `/invite/:token` page: any signed-in user may look, only the masked e-mail is shown. */
  async previewByToken(userId: string, token: string): Promise<InvitationPreviewDto> {
    const { email } = await this.currentUser(userId);
    const row = await this.prisma.workspaceInvitation.findUnique({
      where: { tokenHash: hashInvitationToken(token) },
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        expiresAt: true,
        workspace: WORKSPACE_REF_SELECT,
        invitedBy: { select: { id: true, name: true, avatarUrl: true } },
      },
    });
    if (!row) {
      throw AppError.notFound();
    }
    const now = new Date();
    const expired = row.status === 'PENDING' && row.expiresAt < now;
    if (expired) {
      await this.expireStale(this.prisma, { id: row.id });
    }
    return {
      id: row.id,
      workspace: row.workspace,
      invitedBy: row.invitedBy ? toUserSummary(row.invitedBy) : null,
      emailMasked: maskEmail(row.email),
      emailMatches: emailsMatch(email, row.email),
      role: toInvitableRole(row.role),
      status: expired ? 'EXPIRED' : row.status,
      expiresAt: row.expiresAt.toISOString(),
    };
  }

  /** US-WS-05 AC2-AC4. Returns the workspace the user just joined. */
  async accept(ctx: MutationContext, invitationId: string): Promise<WorkspaceDto> {
    const invitation = await this.loadForRecipient(ctx.actorId, invitationId);
    const now = new Date();

    let joined;
    try {
      joined = await this.prisma.$transaction(async (tx) => {
        const existing = await tx.workspaceMember.findUnique({
          where: {
            workspaceId_userId: { workspaceId: invitation.workspaceId, userId: ctx.actorId },
          },
          select: { userId: true },
        });
        if (existing) {
          throw alreadyMember();
        }
        // Compare-and-set: only one concurrent accept/revoke/decline can win the PENDING row.
        const claimed = await tx.workspaceInvitation.updateMany({
          where: { id: invitationId, status: 'PENDING', expiresAt: { gt: now } },
          data: { status: 'ACCEPTED', respondedAt: now },
        });
        if (claimed.count === 0) {
          throw invalidState();
        }
        const member = await tx.workspaceMember.create({
          data: {
            workspaceId: invitation.workspaceId,
            userId: ctx.actorId,
            role: invitation.role,
          },
          select: MEMBER_SELECT,
        });
        const workspace = await tx.workspace.findUniqueOrThrow({
          where: { id: invitation.workspaceId },
          select: WORKSPACE_SELECT,
        });
        return { member, workspace };
      });
    } catch (error) {
      throw isUniqueViolation(error) ? alreadyMember() : error;
    }

    this.events.emit(DOMAIN_EVENTS.WORKSPACE_MEMBER_ADDED, {
      ...baseEvent(ctx, { workspaceId: invitation.workspaceId, boardId: null }),
      member: toMemberDto(joined.member),
    });
    return toWorkspaceDto(joined.workspace, joined.member.role);
  }

  /** US-WS-05 AC5. */
  async decline(ctx: MutationContext, invitationId: string): Promise<void> {
    await this.loadForRecipient(ctx.actorId, invitationId);
    const now = new Date();
    const declined = await this.prisma.workspaceInvitation.updateMany({
      where: { id: invitationId, status: 'PENDING', expiresAt: { gt: now } },
      data: { status: 'DECLINED', respondedAt: now },
    });
    if (declined.count === 0) {
      throw invalidState();
    }
  }

  // --- helpers ---------------------------------------------------------------------------------

  /**
   * Shared guard of accept/decline: 404 unknown id -> 403 e-mail mismatch -> 409 not PENDING or
   * expired (an expired PENDING row is settled to EXPIRED on the way).
   */
  private async loadForRecipient(userId: string, invitationId: string) {
    const { email } = await this.currentUser(userId);
    const invitation = await this.prisma.workspaceInvitation.findUnique({
      where: { id: invitationId },
      select: {
        id: true,
        workspaceId: true,
        email: true,
        role: true,
        status: true,
        expiresAt: true,
      },
    });
    if (!invitation) {
      throw AppError.notFound();
    }
    if (!emailsMatch(email, invitation.email)) {
      throw new AppError(
        ErrorCode.INVITATION_EMAIL_MISMATCH,
        'This invitation was sent to a different e-mail address',
      );
    }
    if (invitation.status === 'PENDING' && invitation.expiresAt < new Date()) {
      await this.expireStale(this.prisma, { id: invitationId });
      throw invalidState();
    }
    if (invitation.status !== 'PENDING') {
      throw invalidState();
    }
    return invitation;
  }

  /** Lazy expiry (spec 7.2): PENDING rows past `expires_at` become EXPIRED before they are read. */
  private async expireStale(
    client: InvitationClient,
    where: Prisma.WorkspaceInvitationWhereInput,
  ): Promise<void> {
    await client.workspaceInvitation.updateMany({
      where: { ...where, status: 'PENDING', expiresAt: { lt: new Date() } },
      data: { status: 'EXPIRED' },
    });
  }

  private async currentUser(userId: string): Promise<{ email: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    if (!user) {
      throw AppError.unauthorized();
    }
    return { email: user.email.toLowerCase() };
  }
}

function invalidState(): AppError {
  return new AppError(
    ErrorCode.INVITATION_INVALID_STATE,
    'The invitation is no longer pending or has expired',
  );
}

function pendingExists(): AppError {
  return new AppError(
    ErrorCode.INVITATION_PENDING_EXISTS,
    'A pending invitation for this e-mail already exists',
  );
}

function alreadyMember(): AppError {
  return new AppError(ErrorCode.ALREADY_MEMBER, 'You are already a member of this workspace');
}
