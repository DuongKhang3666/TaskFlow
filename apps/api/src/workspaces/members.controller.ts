import { Controller, Delete, Get, HttpCode, Patch } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ErrorCode,
  type MemberDto,
  updateMemberRoleSchema,
  type UpdateMemberRoleInput,
  workspaceIdParamSchema,
  type WorkspaceIdParam,
  workspaceMemberParamSchema,
  type WorkspaceMemberParam,
} from '@taskflow/shared';
import { ApiOk, ApiErrors, ApiEmpty, R, ApiSecured } from '../common/swagger/api-docs';
import { Mutation, type MutationContext } from '../common/decorators/mutation-context';
import { ZodBody, ZodParam } from '../common/decorators/zod-body';
import { MembersService } from './members.service';

@ApiTags('members')
@ApiSecured()
@Controller('workspaces/:workspaceId/members')
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Get()
  @ApiOk(R.members)
  @ApiErrors(ErrorCode.NOT_FOUND)
  @ApiOperation({ summary: 'List members: OWNER, ADMIN, MEMBER, then by name (workspace:read)' })
  list(
    @Mutation() ctx: MutationContext,
    @ZodParam(workspaceIdParamSchema) { workspaceId }: WorkspaceIdParam,
  ): Promise<MemberDto[]> {
    return this.members.list(ctx.actorId, workspaceId);
  }

  @Patch(':userId')
  @ApiOk(R.member)
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN, ErrorCode.CANNOT_MODIFY_OWNER)
  @ApiOperation({ summary: 'Change a member role ADMIN <-> MEMBER (member:change_role)' })
  changeRole(
    @Mutation() ctx: MutationContext,
    @ZodParam(workspaceMemberParamSchema) { workspaceId, userId }: WorkspaceMemberParam,
    @ZodBody(updateMemberRoleSchema) input: UpdateMemberRoleInput,
  ): Promise<MemberDto> {
    return this.members.changeRole(ctx, workspaceId, userId, input);
  }

  @Delete(':userId')
  @HttpCode(204)
  @ApiEmpty()
  @ApiErrors(
    ErrorCode.NOT_FOUND,
    ErrorCode.FORBIDDEN,
    ErrorCode.CANNOT_MODIFY_OWNER,
    ErrorCode.OWNER_CANNOT_LEAVE,
  )
  @ApiOperation({
    summary: 'Remove a member, or leave when userId is yourself (member:remove_* / member:leave)',
  })
  remove(
    @Mutation() ctx: MutationContext,
    @ZodParam(workspaceMemberParamSchema) { workspaceId, userId }: WorkspaceMemberParam,
  ): Promise<void> {
    return this.members.remove(ctx, workspaceId, userId);
  }
}
