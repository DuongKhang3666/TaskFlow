import { Injectable } from '@nestjs/common';
import {
  type BoardDetailDto,
  type BoardDto,
  type CreateBoardInput,
  ROLE_RANK,
  type UpdateBoardInput,
} from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import { BoardCache } from '../cache/board-cache';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import { findBoardCardSummaries } from '../cards/card.queries';
import { toCardSummaryDto } from '../cards/card.mappers';
import { DOMAIN_EVENTS, type FieldChange } from '../events/domain-events';
import { baseEvent, DomainEvents } from '../events/domain-events.service';
import { toListDto, LIST_SELECT } from '../lists/list.mappers';
import { PrismaService } from '../prisma/prisma.service';
import { toAttachmentRef, USER_SUMMARY_SELECT } from '../workspaces/workspace.mappers';
import {
  BOARD_SELECT,
  toBoardDto,
  toBoardMemberDto,
  toBoardRef,
  toLabelDto,
} from './board.mappers';

@Injectable()
export class BoardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: DomainEvents,
    private readonly cache: BoardCache,
  ) {}

  /** Boards of a workspace, newest first (`workspace:read`). */
  async listByWorkspace(userId: string, workspaceId: string): Promise<BoardDto[]> {
    const access = await this.access.forWorkspace(userId, workspaceId);
    this.access.assert(access, 'workspace:read');
    const boards = await this.prisma.board.findMany({
      where: { workspaceId },
      select: BOARD_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return boards.map(toBoardDto);
  }

  /** A new board has no lists (US-BOARD-01 AC1). The creator is stored for the MEMBER rename rule. */
  async create(
    ctx: MutationContext,
    workspaceId: string,
    input: CreateBoardInput,
  ): Promise<BoardDto> {
    const access = await this.access.forWorkspace(ctx.actorId, workspaceId);
    this.access.assert(access, 'board:create');

    const row = await this.prisma.board.create({
      data: {
        workspaceId,
        title: input.title,
        color: input.color,
        createdById: ctx.actorId,
      },
      select: BOARD_SELECT,
    });

    const board = toBoardDto(row);
    this.events.emit(DOMAIN_EVENTS.BOARD_CREATED, {
      ...baseEvent(ctx, { workspaceId, boardId: board.id }),
      board,
    });
    return board;
  }

  /**
   * Access and `myRole` always come from the database; the rest is the same for every member and
   * may come from the optional Redis cache (ADR-31).
   */
  async get(userId: string, boardId: string): Promise<BoardDetailDto> {
    const access = await this.access.forBoard(userId, boardId);
    this.access.assert(access, 'board:read');
    const shared = await this.cache.getBoard({ boardId, workspaceId: access.workspaceId }, () =>
      this.loadShared(boardId, access.workspaceId),
    );
    return { ...shared, myRole: access.role };
  }

  /**
   * Board detail with a fixed number of Prisma calls (spec 10.2): after the access query, in
   * parallel board + lists + labels (one nested read), cards (one raw statement with
   * aggregated ids and counters) and workspace members. No per-list or per-card queries.
   */
  private async loadShared(
    boardId: string,
    workspaceId: string,
  ): Promise<Omit<BoardDetailDto, 'myRole'>> {
    const [board, cards, members] = await Promise.all([
      this.prisma.board.findUnique({
        where: { id: boardId },
        select: {
          ...BOARD_SELECT,
          lists: { select: LIST_SELECT, orderBy: [{ position: 'asc' }, { id: 'asc' }] },
          labels: {
            select: { id: true, boardId: true, name: true, color: true },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          },
        },
      }),
      findBoardCardSummaries(this.prisma, boardId),
      this.prisma.workspaceMember.findMany({
        where: { workspaceId },
        select: { role: true, user: { select: USER_SUMMARY_SELECT } },
      }),
    ]);
    if (!board) {
      throw AppError.notFound();
    }

    return {
      board: toBoardDto(board),
      lists: board.lists.map(toListDto),
      cards: cards.map(toCardSummaryDto),
      labels: board.labels.map(toLabelDto),
      members: members
        .map(toBoardMemberDto)
        .sort(
          (a, b) =>
            ROLE_RANK[a.role] - ROLE_RANK[b.role] ||
            a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) ||
            (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0),
        ),
    };
  }

  /** MEMBER may rename only boards they created (🟡 `board:update`). */
  async update(ctx: MutationContext, boardId: string, input: UpdateBoardInput): Promise<BoardDto> {
    const access = await this.access.forBoard(ctx.actorId, boardId);
    this.access.assertWithOwnership(
      access,
      'board:update',
      access.createdById !== null && access.createdById === ctx.actorId,
    );

    const { row, changes } = await this.prisma.$transaction(async (tx) => {
      const current = await tx.board.findUnique({ where: { id: boardId }, select: BOARD_SELECT });
      if (!current) {
        throw AppError.notFound();
      }
      const changes: FieldChange[] = [];
      if (input.title !== undefined && input.title !== current.title) {
        changes.push({ field: 'title', from: current.title, to: input.title });
      }
      if (input.color !== undefined && input.color !== current.color) {
        changes.push({ field: 'color', from: current.color, to: input.color });
      }
      if (changes.length === 0) {
        return { row: current, changes };
      }
      const updated = await tx.board.update({
        where: { id: boardId },
        data: {
          ...(input.title !== undefined && { title: input.title }),
          ...(input.color !== undefined && { color: input.color }),
        },
        select: BOARD_SELECT,
      });
      return { row: updated, changes };
    });

    const board = toBoardDto(row);
    if (changes.length > 0) {
      this.events.emit(DOMAIN_EVENTS.BOARD_UPDATED, { ...baseEvent(ctx, access), board, changes });
    }
    return board;
  }

  /**
   * Hard delete; lists, cards, labels, comments and attachments go with it (spec 7.5). The
   * Cloudinary references are read BEFORE the delete and travel in the event.
   */
  async remove(ctx: MutationContext, boardId: string): Promise<void> {
    const access = await this.access.forBoard(ctx.actorId, boardId);
    this.access.assert(access, 'board:delete');

    const snapshot = await this.prisma.$transaction(async (tx) => {
      const board = await tx.board.findUnique({
        where: { id: boardId },
        select: { id: true, title: true },
      });
      if (!board) {
        throw AppError.notFound();
      }
      const attachments = await tx.attachment.findMany({
        where: { card: { boardId } },
        select: { publicId: true, resourceType: true },
      });
      await tx.board.delete({ where: { id: boardId } });
      return { board: toBoardRef(board), attachments: attachments.map(toAttachmentRef) };
    });

    this.events.emit(DOMAIN_EVENTS.BOARD_DELETED, { ...baseEvent(ctx, access), ...snapshot });
  }
}
