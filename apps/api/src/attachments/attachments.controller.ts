import {
  Controller,
  Delete,
  HttpCode,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ErrorCode,
  ATTACHMENT_FILE_FIELD,
  type AttachmentDto,
  type AttachmentIdParam,
  attachmentIdParamSchema,
  type CardIdParam,
  cardIdParamSchema,
} from '@taskflow/shared';
import { ApiOk, ApiErrors, ApiEmpty, R, ApiSecured } from '../common/swagger/api-docs';
import { Mutation, type MutationContext } from '../common/decorators/mutation-context';
import { ZodParam } from '../common/decorators/zod-body';
import { AttachmentsService, type UploadedFileInput } from './attachments.service';
import { UploadAccessGuard } from './upload-access.guard';
import { UploadRateLimitGuard } from './upload-rate-limit.guard';

@ApiTags('attachments')
@ApiSecured()
@Controller()
export class AttachmentsController {
  constructor(private readonly attachments: AttachmentsService) {}

  @Post('cards/:cardId/attachments')
  @UseGuards(UploadRateLimitGuard, UploadAccessGuard)
  @UseInterceptors(FileInterceptor(ATTACHMENT_FILE_FIELD))
  @ApiOk(R.attachment, 201)
  @ApiErrors(
    ErrorCode.NOT_FOUND,
    ErrorCode.FORBIDDEN,
    ErrorCode.BAD_REQUEST,
    // Method-level 400 replaces the class-level one, so repeat VALIDATION_ERROR here.
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.FILE_TOO_LARGE,
    ErrorCode.UNSUPPORTED_FILE_TYPE,
    ErrorCode.UPLOAD_FAILED,
    ErrorCode.FEATURE_DISABLED,
  )
  @ApiOperation({ summary: 'Upload a file to a card (attachment:write)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: [ATTACHMENT_FILE_FIELD],
      properties: { [ATTACHMENT_FILE_FIELD]: { type: 'string', format: 'binary' } },
    },
  })
  upload(
    @Mutation() ctx: MutationContext,
    @ZodParam(cardIdParamSchema) { cardId }: CardIdParam,
    @UploadedFile() file: UploadedFileInput | undefined,
  ): Promise<AttachmentDto> {
    return this.attachments.upload(ctx, cardId, file);
  }

  @Delete('attachments/:attachmentId')
  @HttpCode(204)
  @ApiEmpty()
  @ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.FORBIDDEN)
  @ApiOperation({ summary: 'Delete an attachment (attachment:delete, MEMBER: own uploads only)' })
  remove(
    @Mutation() ctx: MutationContext,
    @ZodParam(attachmentIdParamSchema) { attachmentId }: AttachmentIdParam,
  ): Promise<void> {
    return this.attachments.remove(ctx, attachmentId);
  }
}
