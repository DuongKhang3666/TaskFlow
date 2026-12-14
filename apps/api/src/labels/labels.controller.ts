import { Controller, Delete, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ErrorCode,
  type BoardIdParam,
  boardIdParamSchema,
  type CreateLabelInput,
  createLabelSchema,
  type LabelDto,
  type LabelIdParam,
  labelIdParamSchema,
  type UpdateLabelInput,
  updateLabelSchema,
} from '@taskflow/shared';
import { ApiOk, ApiErrors, ApiEmpty, R, ApiSecured } from '../common/swagger/api-docs';
import { Mutation, type MutationContext } from '../common/decorators/mutation-context';
import { ZodBody, ZodParam } from '../common/decorators/zod-body';
import { LabelsService } from './labels.service';

@ApiTags('labels')
@ApiSecured()
@Controller()
export class LabelsController {
  constructor(private readonly labels: LabelsService) {}

  @Post('boards/:boardId/labels')
  @ApiOk(R.label, 201)
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN)
  @ApiOperation({ summary: 'Create a label of the board (label:write)' })
  create(
    @Mutation() ctx: MutationContext,
    @ZodParam(boardIdParamSchema) { boardId }: BoardIdParam,
    @ZodBody(createLabelSchema) input: CreateLabelInput,
  ): Promise<LabelDto> {
    return this.labels.create(ctx, boardId, input);
  }

  @Patch('labels/:labelId')
  @ApiOk(R.label)
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN)
  @ApiOperation({ summary: 'Rename or recolor a label (label:write)' })
  update(
    @Mutation() ctx: MutationContext,
    @ZodParam(labelIdParamSchema) { labelId }: LabelIdParam,
    @ZodBody(updateLabelSchema) input: UpdateLabelInput,
  ): Promise<LabelDto> {
    return this.labels.update(ctx, labelId, input);
  }

  @Delete('labels/:labelId')
  @HttpCode(204)
  @ApiEmpty()
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN)
  @ApiOperation({ summary: 'Delete a label and detach it from every card (label:delete)' })
  remove(
    @Mutation() ctx: MutationContext,
    @ZodParam(labelIdParamSchema) { labelId }: LabelIdParam,
  ): Promise<void> {
    return this.labels.remove(ctx, labelId);
  }
}
