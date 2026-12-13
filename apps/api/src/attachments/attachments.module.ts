import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { AppConfig } from '../config/app-config';
import { AttachmentsCleanupListener } from './attachments-cleanup.listener';
import { AttachmentsController } from './attachments.controller';
import { AttachmentsService } from './attachments.service';
import { CloudinaryService } from './cloudinary.service';
import { UploadAccessGuard } from './upload-access.guard';
import { UploadRateLimitGuard } from './upload-rate-limit.guard';

/** Prisma, AppConfig, DomainEvents and AccessService come from their @Global modules. */
@Module({
  imports: [
    MulterModule.registerAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        storage: memoryStorage(),
        // A bigger file ends in 413 FILE_TOO_LARGE (Nest maps LIMIT_FILE_SIZE).
        limits: { fileSize: config.env.UPLOAD_MAX_BYTES, files: 1, fields: 0 },
      }),
    }),
  ],
  controllers: [AttachmentsController],
  providers: [
    AttachmentsService,
    CloudinaryService,
    AttachmentsCleanupListener,
    UploadAccessGuard,
    UploadRateLimitGuard,
  ],
})
export class AttachmentsModule {}
