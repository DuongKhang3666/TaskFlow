import { Controller, Delete, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ErrorCode,
  type BoardIdParam,
  boardIdParamSchema,
  type CreateListInput,
  createListSchema,
  type ListDto,
  type ListIdParam,
  listIdParamSchema,
  type MoveListInput,
  moveListSchema,
  type UpdateListInput,
  updateListSchema,
} from '@taskflow/shared';
import { ApiOk, ApiErrors, ApiEmpty, R, ApiSecured } from '../common/swagger/api-docs';
import { Mutation, type MutationContext } from '../common/decorators/mutation-context';
import { ZodBody, ZodParam } from '../common/decorators/zod-body';
import { ListsService } from './lists.service';

@ApiTags('lists')
@ApiSecured()
@Controller()
export class ListsController {
  constructor(private readonly lists: ListsService) {}

  @Post('boards/:boardId/lists')
  @ApiOk(R.list, 201)
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN, ErrorCode.ID_ALREADY_EXISTS)
  @ApiOperation({ summary: 'Append a list to the board (list:write); `id` may be client-made' })
  create(
    @Mutation() ctx: MutationContext,
    @ZodParam(boardIdParamSchema) { boardId }: BoardIdParam,
    @ZodBody(createListSchema) input: CreateListInput,
  ): Promise<ListDto> {
    return this.lists.create(ctx, boardId, input);
  }

  @Patch('lists/:listId')
  @ApiOk(R.list)
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN)
  @ApiOperation({ summary: 'Rename or recolor a list (list:write)' })
  update(
    @Mutation() ctx: MutationContext,
    @ZodParam(listIdParamSchema) { listId }: ListIdParam,
    @ZodBody(updateListSchema) input: UpdateListInput,
  ): Promise<ListDto> {
    return this.lists.update(ctx, listId, input);
  }

  @Post('lists/:listId/move')
  @HttpCode(200)
  @ApiOk(R.list)
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN, ErrorCode.POSITION_CONFLICT)
  @ApiOperation({ summary: 'Move a list after `afterListId` (null = first) (list:write)' })
  move(
    @Mutation() ctx: MutationContext,
    @ZodParam(listIdParamSchema) { listId }: ListIdParam,
    @ZodBody(moveListSchema) input: MoveListInput,
  ): Promise<ListDto> {
    return this.lists.move(ctx, listId, input);
  }

  @Delete('lists/:listId')
  @HttpCode(204)
  @ApiEmpty()
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN)
  @ApiOperation({ summary: 'Delete a list and its cards (list:delete)' })
  remove(
    @Mutation() ctx: MutationContext,
    @ZodParam(listIdParamSchema) { listId }: ListIdParam,
  ): Promise<void> {
    return this.lists.remove(ctx, listId);
  }
}
