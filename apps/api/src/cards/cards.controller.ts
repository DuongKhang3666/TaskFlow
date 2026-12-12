import { Controller, Delete, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type CardDetailDto,
  type CardIdParam,
  cardIdParamSchema,
  type CardSummaryDto,
  type CreateCardInput,
  createCardSchema,
  type ListIdParam,
  listIdParamSchema,
  type MoveCardInput,
  moveCardSchema,
  type UpdateCardInput,
  updateCardSchema,
} from '@taskflow/shared';
import { Mutation, type MutationContext } from '../common/decorators/mutation-context';
import { ZodBody, ZodParam } from '../common/decorators/zod-body';
import { CardsService } from './cards.service';

@ApiTags('cards')
@ApiBearerAuth()
@Controller()
export class CardsController {
  constructor(private readonly cards: CardsService) {}

  @Post('lists/:listId/cards')
  @ApiOperation({ summary: 'Append a card to the list (card:write); `id` may be client-made' })
  create(
    @Mutation() ctx: MutationContext,
    @ZodParam(listIdParamSchema) { listId }: ListIdParam,
    @ZodBody(createCardSchema) input: CreateCardInput,
  ): Promise<CardSummaryDto> {
    return this.cards.create(ctx, listId, input);
  }

  @Get('cards/:cardId')
  @ApiOperation({ summary: 'Card detail (board:read)' })
  get(
    @Mutation() ctx: MutationContext,
    @ZodParam(cardIdParamSchema) { cardId }: CardIdParam,
  ): Promise<CardDetailDto> {
    return this.cards.get(ctx.actorId, cardId);
  }

  @Patch('cards/:cardId')
  @ApiOperation({ summary: 'Update title, description, due date or completion (card:write)' })
  update(
    @Mutation() ctx: MutationContext,
    @ZodParam(cardIdParamSchema) { cardId }: CardIdParam,
    @ZodBody(updateCardSchema) input: UpdateCardInput,
  ): Promise<CardDetailDto> {
    return this.cards.update(ctx, cardId, input);
  }

  @Post('cards/:cardId/move')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Move a card to `listId` after `afterCardId` (null = top) (card:write)',
  })
  move(
    @Mutation() ctx: MutationContext,
    @ZodParam(cardIdParamSchema) { cardId }: CardIdParam,
    @ZodBody(moveCardSchema) input: MoveCardInput,
  ): Promise<CardSummaryDto> {
    return this.cards.move(ctx, cardId, input);
  }

  @Delete('cards/:cardId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a card (card:delete, MEMBER: own cards only)' })
  remove(
    @Mutation() ctx: MutationContext,
    @ZodParam(cardIdParamSchema) { cardId }: CardIdParam,
  ): Promise<void> {
    return this.cards.remove(ctx, cardId);
  }
}
