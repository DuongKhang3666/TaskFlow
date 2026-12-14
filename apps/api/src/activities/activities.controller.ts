import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type ActivityDto,
  type BoardIdParam,
  boardIdParamSchema,
  type CardIdParam,
  cardIdParamSchema,
  type Paginated,
  type PaginationQuery,
  paginationQuerySchema,
} from '@taskflow/shared';
import { CurrentUser } from '../common/decorators/current-user';
import { ZodParam, ZodQuery } from '../common/decorators/zod-body';
import type { AuthUser } from '../common/http/request-context';
import { ActivitiesService } from './activities.service';

/** Read-only activity log (spec 8.9). Rows are written by ActivitiesListener only. */
@ApiTags('activities')
@ApiBearerAuth()
@Controller()
export class ActivitiesController {
  constructor(private readonly activities: ActivitiesService) {}

  @Get('boards/:boardId/activities')
  @ApiOperation({ summary: 'Activity log of a board, newest first, cursor-paginated (board:read)' })
  listForBoard(
    @CurrentUser() user: AuthUser,
    @ZodParam(boardIdParamSchema) { boardId }: BoardIdParam,
    @ZodQuery(paginationQuerySchema) query: PaginationQuery,
  ): Promise<Paginated<ActivityDto>> {
    return this.activities.listForBoard(user.id, boardId, query);
  }

  @Get('cards/:cardId/activities')
  @ApiOperation({ summary: 'Activity log of a card, newest first, cursor-paginated (board:read)' })
  listForCard(
    @CurrentUser() user: AuthUser,
    @ZodParam(cardIdParamSchema) { cardId }: CardIdParam,
    @ZodQuery(paginationQuerySchema) query: PaginationQuery,
  ): Promise<Paginated<ActivityDto>> {
    return this.activities.listForCard(user.id, cardId, query);
  }
}
