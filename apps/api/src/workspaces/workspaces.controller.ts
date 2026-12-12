import { Controller, Delete, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createWorkspaceSchema,
  type CreateWorkspaceInput,
  type MemberDto,
  transferOwnershipSchema,
  type TransferOwnershipInput,
  updateWorkspaceSchema,
  type UpdateWorkspaceInput,
  type WorkspaceDto,
  workspaceIdParamSchema,
  type WorkspaceIdParam,
} from '@taskflow/shared';
import { Mutation, type MutationContext } from '../common/decorators/mutation-context';
import { ZodBody, ZodParam } from '../common/decorators/zod-body';
import { MembersService } from './members.service';
import { WorkspacesService } from './workspaces.service';

@ApiTags('workspaces')
@ApiBearerAuth()
@Controller('workspaces')
export class WorkspacesController {
  constructor(
    private readonly workspaces: WorkspacesService,
    private readonly members: MembersService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Workspaces I belong to (role + member count), newest first' })
  list(@Mutation() ctx: MutationContext): Promise<WorkspaceDto[]> {
    return this.workspaces.list(ctx.actorId);
  }

  @Post()
  @ApiOperation({ summary: 'Create a workspace; the caller becomes its OWNER' })
  create(
    @Mutation() ctx: MutationContext,
    @ZodBody(createWorkspaceSchema) input: CreateWorkspaceInput,
  ): Promise<WorkspaceDto> {
    return this.workspaces.create(ctx, input);
  }

  @Get(':workspaceId')
  @ApiOperation({ summary: 'Get a workspace (workspace:read)' })
  get(
    @Mutation() ctx: MutationContext,
    @ZodParam(workspaceIdParamSchema) { workspaceId }: WorkspaceIdParam,
  ): Promise<WorkspaceDto> {
    return this.workspaces.get(ctx.actorId, workspaceId);
  }

  @Patch(':workspaceId')
  @ApiOperation({ summary: 'Rename / describe a workspace (workspace:update)' })
  update(
    @Mutation() ctx: MutationContext,
    @ZodParam(workspaceIdParamSchema) { workspaceId }: WorkspaceIdParam,
    @ZodBody(updateWorkspaceSchema) input: UpdateWorkspaceInput,
  ): Promise<WorkspaceDto> {
    return this.workspaces.update(ctx, workspaceId, input);
  }

  @Delete(':workspaceId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a workspace and everything in it (workspace:delete)' })
  remove(
    @Mutation() ctx: MutationContext,
    @ZodParam(workspaceIdParamSchema) { workspaceId }: WorkspaceIdParam,
  ): Promise<void> {
    return this.workspaces.remove(ctx, workspaceId);
  }

  @Post(':workspaceId/transfer-ownership')
  @HttpCode(200)
  @ApiOperation({ summary: 'Hand the OWNER role to another member (workspace:transfer)' })
  transferOwnership(
    @Mutation() ctx: MutationContext,
    @ZodParam(workspaceIdParamSchema) { workspaceId }: WorkspaceIdParam,
    @ZodBody(transferOwnershipSchema) input: TransferOwnershipInput,
  ): Promise<MemberDto[]> {
    return this.members.transferOwnership(ctx, workspaceId, input);
  }
}
