import { Controller, Delete, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type BoardDetailDto,
  type BoardDto,
  type BoardIdParam,
  boardIdParamSchema,
  type CreateBoardInput,
  createBoardSchema,
  type UpdateBoardInput,
  updateBoardSchema,
  type WorkspaceIdParam,
  workspaceIdParamSchema,
} from '@taskflow/shared';
import { Mutation, type MutationContext } from '../common/decorators/mutation-context';
import { ZodBody, ZodParam } from '../common/decorators/zod-body';
import { BoardsService } from './boards.service';

@ApiTags('boards')
@ApiBearerAuth()
@Controller('workspaces/:workspaceId/boards')
export class WorkspaceBoardsController {
  constructor(private readonly boards: BoardsService) {}

  @Get()
  @ApiOperation({ summary: 'Boards of a workspace, newest first (workspace:read)' })
  list(
    @Mutation() ctx: MutationContext,
    @ZodParam(workspaceIdParamSchema) { workspaceId }: WorkspaceIdParam,
  ): Promise<BoardDto[]> {
    return this.boards.listByWorkspace(ctx.actorId, workspaceId);
  }

  @Post()
  @ApiOperation({ summary: 'Create a board without lists (board:create)' })
  create(
    @Mutation() ctx: MutationContext,
    @ZodParam(workspaceIdParamSchema) { workspaceId }: WorkspaceIdParam,
    @ZodBody(createBoardSchema) input: CreateBoardInput,
  ): Promise<BoardDto> {
    return this.boards.create(ctx, workspaceId, input);
  }
}

@ApiTags('boards')
@ApiBearerAuth()
@Controller('boards')
export class BoardsController {
  constructor(private readonly boards: BoardsService) {}

  @Get(':boardId')
  @ApiOperation({ summary: 'Board detail: lists, cards, labels and members (board:read)' })
  get(
    @Mutation() ctx: MutationContext,
    @ZodParam(boardIdParamSchema) { boardId }: BoardIdParam,
  ): Promise<BoardDetailDto> {
    return this.boards.get(ctx.actorId, boardId);
  }

  @Patch(':boardId')
  @ApiOperation({ summary: 'Rename / recolor a board (board:update, MEMBER: own boards only)' })
  update(
    @Mutation() ctx: MutationContext,
    @ZodParam(boardIdParamSchema) { boardId }: BoardIdParam,
    @ZodBody(updateBoardSchema) input: UpdateBoardInput,
  ): Promise<BoardDto> {
    return this.boards.update(ctx, boardId, input);
  }

  @Delete(':boardId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a board and everything in it (board:delete)' })
  remove(
    @Mutation() ctx: MutationContext,
    @ZodParam(boardIdParamSchema) { boardId }: BoardIdParam,
  ): Promise<void> {
    return this.boards.remove(ctx, boardId);
  }
}
