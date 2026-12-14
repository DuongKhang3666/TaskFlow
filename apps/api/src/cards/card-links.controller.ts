import { Controller, Delete, HttpCode, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ErrorCode,
  type CardAssigneeParam,
  cardAssigneeParamSchema,
  type CardLabelParam,
  cardLabelParamSchema,
} from '@taskflow/shared';
import { ApiEmpty, ApiErrors, ApiSecured } from '../common/swagger/api-docs';
import { Mutation, type MutationContext } from '../common/decorators/mutation-context';
import { ZodParam } from '../common/decorators/zod-body';
import { CardLinksService } from './card-links.service';

@ApiTags('cards')
@ApiSecured()
@Controller()
export class CardLinksController {
  constructor(private readonly links: CardLinksService) {}

  @Put('cards/:cardId/assignees/:userId')
  @HttpCode(204)
  @ApiEmpty()
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN, ErrorCode.ASSIGNEE_NOT_MEMBER)
  @ApiOperation({ summary: 'Assign a workspace member to the card, idempotent (card:write)' })
  addAssignee(
    @Mutation() ctx: MutationContext,
    @ZodParam(cardAssigneeParamSchema) { cardId, userId }: CardAssigneeParam,
  ): Promise<void> {
    return this.links.addAssignee(ctx, cardId, userId);
  }

  @Delete('cards/:cardId/assignees/:userId')
  @HttpCode(204)
  @ApiEmpty()
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN)
  @ApiOperation({ summary: 'Unassign a user from the card, idempotent (card:write)' })
  removeAssignee(
    @Mutation() ctx: MutationContext,
    @ZodParam(cardAssigneeParamSchema) { cardId, userId }: CardAssigneeParam,
  ): Promise<void> {
    return this.links.removeAssignee(ctx, cardId, userId);
  }

  @Put('cards/:cardId/labels/:labelId')
  @HttpCode(204)
  @ApiEmpty()
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN, ErrorCode.LABEL_BOARD_MISMATCH)
  @ApiOperation({
    summary: 'Attach a label of the same board to the card, idempotent (card:write)',
  })
  addLabel(
    @Mutation() ctx: MutationContext,
    @ZodParam(cardLabelParamSchema) { cardId, labelId }: CardLabelParam,
  ): Promise<void> {
    return this.links.addLabel(ctx, cardId, labelId);
  }

  @Delete('cards/:cardId/labels/:labelId')
  @HttpCode(204)
  @ApiEmpty()
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN)
  @ApiOperation({ summary: 'Detach a label from the card, idempotent (card:write)' })
  removeLabel(
    @Mutation() ctx: MutationContext,
    @ZodParam(cardLabelParamSchema) { cardId, labelId }: CardLabelParam,
  ): Promise<void> {
    return this.links.removeLabel(ctx, cardId, labelId);
  }
}
