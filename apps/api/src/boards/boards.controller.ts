import { Controller, Delete, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ErrorCode,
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
import { ApiOk, ApiErrors, ApiEmpty, R, ApiSecured } from '../common/swagger/api-docs';
import { Mutation, type MutationContext } from '../common/decorators/mutation-context';
import { ZodBody, ZodParam } from '../common/decorators/zod-body';
import { BoardsService } from './boards.service';

@ApiTags('boards')
@ApiSecured()
@Controller('workspaces/:workspaceId/boards')
export class WorkspaceBoardsController {
  constructor(private readonly boards: BoardsService) {}

  @Get()
  @ApiOk(R.boards)
  @ApiErrors(ErrorCode.NOT_FOUND)
  @ApiOperation({ summary: 'Boards of a workspace, newest first (workspace:read)' })
  list(
    @Mutation() ctx: MutationContext,
    @ZodParam(workspaceIdParamSchema) { workspaceId }: WorkspaceIdParam,
  ): Promise<BoardDto[]> {
    return this.boards.listByWorkspace(ctx.actorId, workspaceId);
  }

  @Post()
  @ApiOk(R.board, 201)
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN)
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
@ApiSecured()
@Controller('boards')
export class BoardsController {
  constructor(private readonly boards: BoardsService) {}

  @Get(':boardId')
  @ApiOk(R.boardDetail)
  @ApiErrors(ErrorCode.NOT_FOUND)
  @ApiOperation({ summary: 'Board detail: lists, cards, labels and members (board:read)' })
  get(
    @Mutation() ctx: MutationContext,
    @ZodParam(boardIdParamSchema) { boardId }: BoardIdParam,
  ): Promise<BoardDetailDto> {
    return this.boards.get(ctx.actorId, boardId);
  }

  @Patch(':boardId')
  @ApiOk(R.board)
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN)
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
  @ApiEmpty()
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN)
  @ApiOperation({ summary: 'Delete a board and everything in it (board:delete)' })
  remove(
    @Mutation() ctx: MutationContext,
    @ZodParam(boardIdParamSchema) { boardId }: BoardIdParam,
  ): Promise<void> {
    return this.boards.remove(ctx, boardId);
  }
}
