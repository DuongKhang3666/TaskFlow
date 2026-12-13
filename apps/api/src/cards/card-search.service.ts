import { Injectable } from '@nestjs/common';
import type { Paginated, SearchCardResultDto, SearchCardsQuery } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import { decodeCursor, toPage } from '../common/pagination/cursor';
import { PrismaService } from '../prisma/prisma.service';
import { findCardSearchRows } from './card-search.queries';
import { toCardSummaryDto } from './card.mappers';
import { toSummaryParts } from './card.queries';

@Injectable()
export class CardSearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  /**
   * Cards of every board of the workspace (all members see all boards), newest `updatedAt` first
   * (US-SEARCH-02). A non-member gets `404` from `forWorkspace`; a `boardId` of another workspace
   * simply matches nothing, so nothing leaks about it.
   */
  async search(
    userId: string,
    workspaceId: string,
    query: SearchCardsQuery,
  ): Promise<Paginated<SearchCardResultDto>> {
    const access = await this.access.forWorkspace(userId, workspaceId);
    this.access.assert(access, 'workspace:read');

    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    const rows = await findCardSearchRows(this.prisma, {
      workspaceId: access.workspaceId,
      q: query.q,
      boardId: query.boardId,
      assigneeId: query.assigneeId === 'me' ? userId : query.assigneeId,
      labelId: query.labelId,
      due: query.due,
      completed: query.completed,
      cursor,
      take: query.limit + 1,
      now: new Date(),
    });
    return toPage(
      rows,
      query.limit,
      (row) => ({ date: row.updatedAt, id: row.id }),
      (row) => ({
        card: toCardSummaryDto(toSummaryParts(row)),
        board: { id: row.boardId, title: row.boardTitle },
        list: { id: row.listId, title: row.listTitle },
      }),
    );
  }
}
