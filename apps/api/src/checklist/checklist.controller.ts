import { Controller, Delete, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type CardIdParam,
  cardIdParamSchema,
  type ChecklistItemDto,
  checklistItemDtoSchema,
  type ChecklistItemIdParam,
  checklistItemIdParamSchema,
  type CreateChecklistItemInput,
  createChecklistItemSchema,
  ErrorCode,
  type MoveChecklistItemInput,
  moveChecklistItemSchema,
  type UpdateChecklistItemInput,
  updateChecklistItemSchema,
} from '@taskflow/shared';
import { Mutation, type MutationContext } from '../common/decorators/mutation-context';
import { ZodBody, ZodParam } from '../common/decorators/zod-body';
import { ApiEmpty, ApiErrors, ApiOk, ApiSecured } from '../common/swagger/api-docs';
import { ChecklistService } from './checklist.service';

@ApiTags('checklist')
@ApiSecured()
@Controller()
export class ChecklistController {
  constructor(private readonly checklist: ChecklistService) {}

  @Post('cards/:cardId/checklist')
  @ApiOk(checklistItemDtoSchema, 201)
  @ApiErrors(
    ErrorCode.NOT_FOUND,
    ErrorCode.FORBIDDEN,
    ErrorCode.CHECKLIST_FULL,
    ErrorCode.ID_ALREADY_EXISTS,
  )
  @ApiOperation({ summary: 'Append a checklist item (card:write); `id` may be client-made' })
  create(
    @Mutation() ctx: MutationContext,
    @ZodParam(cardIdParamSchema) { cardId }: CardIdParam,
    @ZodBody(createChecklistItemSchema) input: CreateChecklistItemInput,
  ): Promise<ChecklistItemDto> {
    return this.checklist.create(ctx, cardId, input);
  }

  @Patch('checklist-items/:itemId')
  @ApiOk(checklistItemDtoSchema)
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN)
  @ApiOperation({ summary: 'Rename or tick a checklist item (card:write)' })
  update(
    @Mutation() ctx: MutationContext,
    @ZodParam(checklistItemIdParamSchema) { itemId }: ChecklistItemIdParam,
    @ZodBody(updateChecklistItemSchema) input: UpdateChecklistItemInput,
  ): Promise<ChecklistItemDto> {
    return this.checklist.update(ctx, itemId, input);
  }

  @Post('checklist-items/:itemId/move')
  @HttpCode(200)
  @ApiOk(checklistItemDtoSchema)
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN, ErrorCode.POSITION_CONFLICT)
  @ApiOperation({ summary: 'Move an item after `afterItemId` (null = top) (card:write)' })
  move(
    @Mutation() ctx: MutationContext,
    @ZodParam(checklistItemIdParamSchema) { itemId }: ChecklistItemIdParam,
    @ZodBody(moveChecklistItemSchema) input: MoveChecklistItemInput,
  ): Promise<ChecklistItemDto> {
    return this.checklist.move(ctx, itemId, input);
  }

  @Delete('checklist-items/:itemId')
  @HttpCode(204)
  @ApiEmpty()
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN)
  @ApiOperation({ summary: 'Delete a checklist item (card:write)' })
  remove(
    @Mutation() ctx: MutationContext,
    @ZodParam(checklistItemIdParamSchema) { itemId }: ChecklistItemIdParam,
  ): Promise<void> {
    return this.checklist.remove(ctx, itemId);
  }
}
