import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
  type AttachmentRef,
  DOMAIN_EVENTS,
  type DomainEventPayloads,
} from '../events/domain-events';
import { CloudinaryService } from './cloudinary.service';

const BATCH_SIZE = 5;

/**
 * Deletes the Cloudinary files of rows that were removed with their parent (spec 5.8). The services
 * collected the `publicId`s before the delete; this runs after commit, best effort, errors are
 * only logged.
 */
@Injectable()
export class AttachmentsCleanupListener {
  private readonly logger = new Logger(AttachmentsCleanupListener.name);

  constructor(private readonly cloudinary: CloudinaryService) {}

  @OnEvent(DOMAIN_EVENTS.CARD_DELETED, { async: true, promisify: true })
  onCardDeleted(event: DomainEventPayloads['card.deleted']): Promise<void> {
    return this.cleanup('card', event.attachments);
  }

  @OnEvent(DOMAIN_EVENTS.LIST_DELETED, { async: true, promisify: true })
  onListDeleted(event: DomainEventPayloads['list.deleted']): Promise<void> {
    return this.cleanup('list', event.attachments);
  }

  @OnEvent(DOMAIN_EVENTS.BOARD_DELETED, { async: true, promisify: true })
  onBoardDeleted(event: DomainEventPayloads['board.deleted']): Promise<void> {
    return this.cleanup('board', event.attachments);
  }

  @OnEvent(DOMAIN_EVENTS.WORKSPACE_DELETED, { async: true, promisify: true })
  onWorkspaceDeleted(event: DomainEventPayloads['workspace.deleted']): Promise<void> {
    return this.cleanup('workspace', event.attachments);
  }

  private async cleanup(source: string, files: AttachmentRef[]): Promise<void> {
    if (files.length === 0 || !this.cloudinary.enabled) {
      return;
    }
    try {
      let failed = 0;
      for (let index = 0; index < files.length; index += BATCH_SIZE) {
        const batch = files.slice(index, index + BATCH_SIZE);
        const results = await Promise.allSettled(
          batch.map((file) => this.cloudinary.destroy(file.publicId, file.resourceType)),
        );
        for (const [position, result] of results.entries()) {
          if (result.status === 'rejected') {
            failed += 1;
            this.logger.error(
              `Could not destroy ${batch[position]?.publicId ?? '?'}: ${
                result.reason instanceof Error ? result.reason.message : String(result.reason)
              }`,
            );
          }
        }
      }
      this.logger.log(`${source}.deleted: ${files.length - failed}/${files.length} files removed`);
    } catch (error) {
      this.logger.error(
        `Attachment cleanup after ${source}.deleted failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
