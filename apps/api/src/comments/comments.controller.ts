import { Controller, Delete, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ErrorCode,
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
import { ApiOk, ApiErrors, ApiEmpty, R, ApiSecured } from '../common/swagger/api-docs';
import { Mutation, type MutationContext } from '../common/decorators/mutation-context';
import { ZodBody, ZodParam, ZodQuery } from '../common/decorators/zod-body';
import { CommentsService } from './comments.service';

@ApiTags('comments')
@ApiSecured()
@Controller()
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Get('cards/:cardId/comments')
  @ApiOk(R.comments)
  @ApiErrors(ErrorCode.NOT_FOUND)
  @ApiOperation({ summary: 'Comments of a card, newest first, cursor-paginated (board:read)' })
  list(
    @Mutation() ctx: MutationContext,
    @ZodParam(cardIdParamSchema) { cardId }: CardIdParam,
    @ZodQuery(paginationQuerySchema) query: PaginationQuery,
  ): Promise<Paginated<CommentDto>> {
    return this.comments.list(ctx.actorId, cardId, query);
  }

  @Post('cards/:cardId/comments')
  @ApiOk(R.comment, 201)
  @ApiErrors(
    ErrorCode.NOT_FOUND,
    ErrorCode.FORBIDDEN,
    ErrorCode.ID_ALREADY_EXISTS,
    ErrorCode.TARGET_NOT_MEMBER,
  )
  @ApiOperation({ summary: 'Add a comment (comment:write); `id` may be client-made' })
  create(
    @Mutation() ctx: MutationContext,
    @ZodParam(cardIdParamSchema) { cardId }: CardIdParam,
    @ZodBody(createCommentSchema) input: CreateCommentInput,
  ): Promise<CommentDto> {
    return this.comments.create(ctx, cardId, input);
  }

  @Patch('comments/:commentId')
  @ApiOk(R.comment)
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN, ErrorCode.TARGET_NOT_MEMBER)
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
  @ApiEmpty()
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN)
  @ApiOperation({ summary: 'Delete a comment (comment:delete, MEMBER: own comments only)' })
  remove(
    @Mutation() ctx: MutationContext,
    @ZodParam(commentIdParamSchema) { commentId }: CommentIdParam,
  ): Promise<void> {
    return this.comments.remove(ctx, commentId);
  }
}
