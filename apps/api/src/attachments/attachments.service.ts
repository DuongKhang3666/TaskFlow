import { randomBytes } from 'node:crypto';
import { extname } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import {
  type AttachmentDto,
  type AttachmentResourceType,
  ErrorCode,
  isAllowedAttachment,
  sanitizeFileName,
} from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import { ATTACHMENT_SELECT, toAttachmentDto } from '../cards/card.mappers';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import { DOMAIN_EVENTS } from '../events/domain-events';
import { baseEvent, DomainEvents } from '../events/domain-events.service';
import { PrismaService } from '../prisma/prisma.service';
import { toAttachmentRef } from '../workspaces/workspace.mappers';
import { CloudinaryService } from './cloudinary.service';

/** The part of a multer memory-storage file this service needs. */
export interface UploadedFileInput {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/** Multer decodes multipart file names as latin1; browsers send UTF-8. */
export function decodeFileName(raw: string): string {
  const decoded = Buffer.from(raw, 'latin1').toString('utf8');
  return decoded.includes('�') ? raw : decoded;
}

@Injectable()
export class AttachmentsService {
  private readonly logger = new Logger(AttachmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: DomainEvents,
    private readonly cloudinary: CloudinaryService,
  ) {}

  /**
   * Order of failures: 503 (not configured) -> 404/403 -> 400 (no file) -> 415 -> 502 (Cloudinary,
   * no DB row) -> 500 (DB failure after a successful upload: the asset is destroyed again).
   */
  async upload(
    ctx: MutationContext,
    cardId: string,
    file: UploadedFileInput | undefined,
  ): Promise<AttachmentDto> {
    if (!this.cloudinary.enabled) {
      throw new AppError(ErrorCode.FEATURE_DISABLED, 'Attachments are not configured');
    }
    const access = await this.access.forCard(ctx.actorId, cardId);
    this.access.assert(access, 'attachment:write');
    if (!file || file.size === 0) {
      throw new AppError(ErrorCode.BAD_REQUEST, 'A non-empty "file" field is required');
    }

    const fileName = decodeFileName(file.originalname);
    if (!isAllowedAttachment(fileName, file.mimetype.toLowerCase())) {
      throw new AppError(ErrorCode.UNSUPPORTED_FILE_TYPE, 'This file type is not allowed');
    }
    const card = await this.prisma.card.findUnique({
      where: { id: cardId },
      select: {
        id: true,
        title: true,
        listId: true,
        createdById: true,
        assignees: { select: { userId: true } },
      },
    });
    if (!card) {
      throw AppError.notFound();
    }

    // Only images get an image asset (thumbnails); everything else is stored raw so that it is
    // delivered unchanged and downloaded with `fl_attachment`.
    const resourceType: AttachmentResourceType = file.mimetype.startsWith('image/')
      ? 'image'
      : 'raw';
    const extension = extname(fileName).toLowerCase();
    const publicId = randomBytes(16).toString('hex') + (resourceType === 'raw' ? extension : '');

    let uploaded;
    try {
      uploaded = await this.cloudinary.upload(file.buffer, {
        folder: `${this.cloudinary.folder}/${access.workspaceId}/${cardId}`,
        publicId,
        resourceType,
      });
    } catch (error) {
      this.logger.error(
        `[${ctx.requestId}] Cloudinary upload for card ${cardId} failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw new AppError(ErrorCode.UPLOAD_FAILED, 'The file could not be uploaded');
    }

    let row;
    try {
      row = await this.prisma.attachment.create({
        data: {
          cardId,
          uploadedById: ctx.actorId,
          publicId: uploaded.publicId,
          resourceType: uploaded.resourceType,
          url: uploaded.secureUrl,
          fileName: sanitizeFileName(fileName),
          mimeType: file.mimetype.toLowerCase(),
          sizeBytes: file.size,
        },
        select: ATTACHMENT_SELECT,
      });
    } catch (error) {
      await this.destroyQuietly(uploaded.publicId, uploaded.resourceType);
      throw error;
    }

    const attachment = toAttachmentDto(row);
    this.events.emit(DOMAIN_EVENTS.ATTACHMENT_CREATED, {
      ...baseEvent(ctx, access),
      attachment,
      card: {
        id: card.id,
        title: card.title,
        listId: card.listId,
        createdById: card.createdById,
        assigneeIds: card.assignees.map((assignee) => assignee.userId),
      },
    });
    return attachment;
  }

  /** OWNER/ADMIN, or the MEMBER who uploaded the file (🟡 `attachment:delete`). */
  async remove(ctx: MutationContext, attachmentId: string): Promise<void> {
    const access = await this.access.forAttachment(ctx.actorId, attachmentId);
    this.access.assertWithOwnership(
      access,
      'attachment:delete',
      access.uploadedById !== null && access.uploadedById === ctx.actorId,
    );

    const row = await this.prisma.attachment.delete({
      where: { id: attachmentId },
      select: { cardId: true, publicId: true, resourceType: true },
    });
    const file = toAttachmentRef(row);
    this.events.emit(DOMAIN_EVENTS.ATTACHMENT_DELETED, {
      ...baseEvent(ctx, access),
      attachmentId,
      cardId: row.cardId,
      file,
    });
    if (this.cloudinary.enabled) {
      await this.destroyQuietly(file.publicId, file.resourceType);
    }
  }

  private async destroyQuietly(
    publicId: string,
    resourceType: AttachmentResourceType,
  ): Promise<void> {
    try {
      await this.cloudinary.destroy(publicId, resourceType);
    } catch (error) {
      this.logger.error(
        `Could not destroy ${resourceType} asset ${publicId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
