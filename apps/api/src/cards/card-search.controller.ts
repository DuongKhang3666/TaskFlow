import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type Paginated,
  type SearchCardResultDto,
  type SearchCardsQuery,
  searchCardsQuerySchema,
  type WorkspaceIdParam,
  workspaceIdParamSchema,
} from '@taskflow/shared';
import { Mutation, type MutationContext } from '../common/decorators/mutation-context';
import { ZodParam, ZodQuery } from '../common/decorators/zod-body';
import { CardSearchService } from './card-search.service';

@ApiTags('search')
@ApiBearerAuth()
@Controller()
export class CardSearchController {
  constructor(private readonly search: CardSearchService) {}

  @Get('workspaces/:workspaceId/search/cards')
  @ApiOperation({
    summary:
      'Search cards of a workspace by title/description and filters, newest update first (workspace:read)',
  })
  searchCards(
    @Mutation() ctx: MutationContext,
    @ZodParam(workspaceIdParamSchema) { workspaceId }: WorkspaceIdParam,
    @ZodQuery(searchCardsQuerySchema) query: SearchCardsQuery,
  ): Promise<Paginated<SearchCardResultDto>> {
    return this.search.search(ctx.actorId, workspaceId, query);
  }
}
