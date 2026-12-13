import { Controller, Delete, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type CardIdParam,
  cardIdParamSchema,
  type CommentDto,
  type CommentIdParam,
  commentIdParamSchema,
  type CreateCommentInput,
  createCommentSchema,
  type Paginated,
  type PaginationQuery,
  paginationQuerySchema,
  type UpdateCommentInput,
  updateCommentSchema,
} from '@taskflow/shared';
import { Mutation, type MutationContext } from '../common/decorators/mutation-context';
import { ZodBody, ZodParam, ZodQuery } from '../common/decorators/zod-body';
import { CommentsService } from './comments.service';

@ApiTags('comments')
@ApiBearerAuth()
@Controller()
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Get('cards/:cardId/comments')
  @ApiOperation({ summary: 'Comments of a card, newest first, cursor-paginated (board:read)' })
  list(
    @Mutation() ctx: MutationContext,
    @ZodParam(cardIdParamSchema) { cardId }: CardIdParam,
    @ZodQuery(paginationQuerySchema) query: PaginationQuery,
  ): Promise<Paginated<CommentDto>> {
    return this.comments.list(ctx.actorId, cardId, query);
  }

  @Post('cards/:cardId/comments')
  @ApiOperation({ summary: 'Add a comment (comment:write); `id` may be client-made' })
  create(
    @Mutation() ctx: MutationContext,
    @ZodParam(cardIdParamSchema) { cardId }: CardIdParam,
    @ZodBody(createCommentSchema) input: CreateCommentInput,
  ): Promise<CommentDto> {
    return this.comments.create(ctx, cardId, input);
  }

  @Patch('comments/:commentId')
  @ApiOperation({ summary: 'Edit a comment (author only)' })
  update(
    @Mutation() ctx: MutationContext,
    @ZodParam(commentIdParamSchema) { commentId }: CommentIdParam,
    @ZodBody(updateCommentSchema) input: UpdateCommentInput,
  ): Promise<CommentDto> {
    return this.comments.update(ctx, commentId, input);
  }

  @Delete('comments/:commentId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a comment (comment:delete, MEMBER: own comments only)' })
  remove(
    @Mutation() ctx: MutationContext,
    @ZodParam(commentIdParamSchema) { commentId }: CommentIdParam,
  ): Promise<void> {
    return this.comments.remove(ctx, commentId);
  }
}
