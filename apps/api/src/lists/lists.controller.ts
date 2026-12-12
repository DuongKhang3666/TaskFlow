import { Controller, Delete, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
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
import { Mutation, type MutationContext } from '../common/decorators/mutation-context';
import { ZodBody, ZodParam } from '../common/decorators/zod-body';
import { ListsService } from './lists.service';

@ApiTags('lists')
@ApiBearerAuth()
@Controller()
export class ListsController {
  constructor(private readonly lists: ListsService) {}

  @Post('boards/:boardId/lists')
  @ApiOperation({ summary: 'Append a list to the board (list:write); `id` may be client-made' })
  create(
    @Mutation() ctx: MutationContext,
    @ZodParam(boardIdParamSchema) { boardId }: BoardIdParam,
    @ZodBody(createListSchema) input: CreateListInput,
  ): Promise<ListDto> {
    return this.lists.create(ctx, boardId, input);
  }

  @Patch('lists/:listId')
  @ApiOperation({ summary: 'Rename a list (list:write)' })
  update(
    @Mutation() ctx: MutationContext,
    @ZodParam(listIdParamSchema) { listId }: ListIdParam,
    @ZodBody(updateListSchema) input: UpdateListInput,
  ): Promise<ListDto> {
    return this.lists.update(ctx, listId, input);
  }

  @Post('lists/:listId/move')
  @HttpCode(200)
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
  @ApiOperation({ summary: 'Delete a list and its cards (list:delete)' })
  remove(
    @Mutation() ctx: MutationContext,
    @ZodParam(listIdParamSchema) { listId }: ListIdParam,
  ): Promise<void> {
    return this.lists.remove(ctx, listId);
  }
}
