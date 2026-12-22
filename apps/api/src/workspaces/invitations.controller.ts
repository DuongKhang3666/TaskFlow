import { Controller, Delete, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ErrorCode,
  createInvitationSchema,
  type CreateInvitationInput,
  type CreateInvitationResponse,
  type InvitationDto,
  type InvitationPreviewDto,
  invitationIdParamSchema,
  type InvitationIdParam,
  invitationTokenParamSchema,
  type InvitationTokenParam,
  type MyInvitationDto,
  type WorkspaceDto,
  workspaceIdParamSchema,
  type WorkspaceIdParam,
  workspaceInvitationParamSchema,
  type WorkspaceInvitationParam,
} from '@taskflow/shared';
import { ApiOk, ApiErrors, ApiEmpty, R, ApiSecured } from '../common/swagger/api-docs';
import { Mutation, type MutationContext } from '../common/decorators/mutation-context';
import { ZodBody, ZodParam } from '../common/decorators/zod-body';
import { InvitationsService } from './invitations.service';
import { InviteRateLimitGuard } from './invite-rate-limit.guard';

/** Invitations managed by OWNER / ADMIN inside one workspace. */
@ApiTags('invitations')
@ApiSecured()
@Controller('workspaces/:workspaceId/invitations')
export class WorkspaceInvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Post()
  @UseGuards(InviteRateLimitGuard)
  @ApiOk(R.createdInvitation, 201)
  @ApiErrors(
    ErrorCode.NOT_FOUND,
    ErrorCode.FORBIDDEN,
    ErrorCode.ALREADY_MEMBER,
    ErrorCode.INVITATION_PENDING_EXISTS,
    ErrorCode.RATE_LIMITED,
  )
  @ApiOperation({
    summary: 'Invite by e-mail; returns the invite link (invitation:create_member / create_admin)',
  })
  create(
    @Mutation() ctx: MutationContext,
    @ZodParam(workspaceIdParamSchema) { workspaceId }: WorkspaceIdParam,
    @ZodBody(createInvitationSchema) input: CreateInvitationInput,
  ): Promise<CreateInvitationResponse> {
    return this.invitations.create(ctx, workspaceId, input);
  }

  @Get()
  @ApiOk(R.invitations)
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN)
  @ApiOperation({ summary: 'Pending invitations of the workspace (invitation:manage)' })
  list(
    @Mutation() ctx: MutationContext,
    @ZodParam(workspaceIdParamSchema) { workspaceId }: WorkspaceIdParam,
  ): Promise<InvitationDto[]> {
    return this.invitations.listPending(ctx.actorId, workspaceId);
  }

  @Delete(':invitationId')
  @HttpCode(204)
  @ApiEmpty()
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN, ErrorCode.INVITATION_INVALID_STATE)
  @ApiOperation({ summary: 'Revoke a pending invitation (invitation:manage)' })
  revoke(
    @Mutation() ctx: MutationContext,
    @ZodParam(workspaceInvitationParamSchema)
    { workspaceId, invitationId }: WorkspaceInvitationParam,
  ): Promise<void> {
    return this.invitations.revoke(ctx, workspaceId, invitationId);
  }
}

/** Invitations seen by their recipient (any signed-in user whose e-mail matches). */
@ApiTags('invitations')
@ApiSecured()
@Controller('invitations')
export class MyInvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Get()
  @ApiOk(R.myInvitations)
  @ApiOperation({ summary: 'Pending invitations addressed to my e-mail' })
  listMine(@Mutation() ctx: MutationContext): Promise<MyInvitationDto[]> {
    return this.invitations.listMine(ctx.actorId);
  }

  @Get('by-token/:token')
  @ApiOk(R.invitationPreview)
  @ApiErrors(ErrorCode.NOT_FOUND)
  @ApiOperation({ summary: 'Preview an invitation from its link token (masked e-mail)' })
  preview(
    @Mutation() ctx: MutationContext,
    @ZodParam(invitationTokenParamSchema) { token }: InvitationTokenParam,
  ): Promise<InvitationPreviewDto> {
    return this.invitations.previewByToken(ctx.actorId, token);
  }

  @Post(':invitationId/accept')
  @HttpCode(200)
  @ApiOk(R.workspace)
  @ApiErrors(
    ErrorCode.NOT_FOUND,
    ErrorCode.INVITATION_EMAIL_MISMATCH,
    ErrorCode.INVITATION_INVALID_STATE,
    ErrorCode.ALREADY_MEMBER,
  )
  @ApiOperation({ summary: 'Accept an invitation addressed to my e-mail; returns the workspace' })
  accept(
    @Mutation() ctx: MutationContext,
    @ZodParam(invitationIdParamSchema) { invitationId }: InvitationIdParam,
  ): Promise<WorkspaceDto> {
    return this.invitations.accept(ctx, invitationId);
  }

  @Post(':invitationId/decline')
  @HttpCode(204)
  @ApiEmpty()
  @ApiErrors(
    ErrorCode.NOT_FOUND,
    ErrorCode.INVITATION_EMAIL_MISMATCH,
    ErrorCode.INVITATION_INVALID_STATE,
  )
  @ApiOperation({ summary: 'Decline an invitation addressed to my e-mail' })
  decline(
    @Mutation() ctx: MutationContext,
    @ZodParam(invitationIdParamSchema) { invitationId }: InvitationIdParam,
  ): Promise<void> {
    return this.invitations.decline(ctx, invitationId);
  }
}
