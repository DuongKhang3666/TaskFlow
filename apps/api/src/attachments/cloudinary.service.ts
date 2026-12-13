import { Injectable, Logger } from '@nestjs/common';
import type { AttachmentResourceType } from '@taskflow/shared';
import { v2 as cloudinary, type UploadApiResponse } from 'cloudinary';
import { AppConfig } from '../config/app-config';

export interface CloudinaryUploadOptions {
  /** `CLOUDINARY_FOLDER/<workspaceId>/<cardId>` */
  folder: string;
  /** Random, never derived from the original file name. */
  publicId: string;
  resourceType: AttachmentResourceType;
}

export interface CloudinaryUploadResult {
  /** Full public id, including the folder. */
  publicId: string;
  secureUrl: string;
  resourceType: AttachmentResourceType;
  bytes: number;
}

/**
 * Thin wrapper around the Cloudinary SDK. It is the only place that talks to Cloudinary, so tests
 * replace it with an in-memory fake (`overrideProvider(CloudinaryService)`).
 */
@Injectable()
export class CloudinaryService {
  private readonly logger = new Logger(CloudinaryService.name);

  constructor(private readonly config: AppConfig) {
    const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = config.env;
    if (config.features.attachmentsEnabled) {
      cloudinary.config({
        cloud_name: CLOUDINARY_CLOUD_NAME,
        api_key: CLOUDINARY_API_KEY,
        api_secret: CLOUDINARY_API_SECRET,
        secure: true,
      });
    }
  }

  get enabled(): boolean {
    return this.config.features.attachmentsEnabled;
  }

  get folder(): string {
    return this.config.env.CLOUDINARY_FOLDER;
  }

  upload(buffer: Buffer, options: CloudinaryUploadOptions): Promise<CloudinaryUploadResult> {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: options.folder,
          public_id: options.publicId,
          resource_type: options.resourceType,
          overwrite: false,
          use_filename: false,
          unique_filename: false,
        },
        (error, result?: UploadApiResponse) => {
          if (error || !result) {
            reject(error instanceof Error ? error : new Error(error?.message ?? 'Upload failed'));
            return;
          }
          resolve({
            publicId: result.public_id,
            secureUrl: result.secure_url,
            resourceType: options.resourceType,
            bytes: result.bytes,
          });
        },
      );
      stream.end(buffer);
    });
  }

  /** Removes an asset. Callers decide whether a failure matters (cleanup only logs it). */
  async destroy(publicId: string, resourceType: AttachmentResourceType): Promise<void> {
    const response = (await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
      invalidate: true,
    })) as { result?: string };
    if (response.result !== 'ok' && response.result !== 'not found') {
      this.logger.warn(`destroy ${resourceType} asset returned "${String(response.result)}"`);
      throw new Error(`Cloudinary destroy failed: ${String(response.result)}`);
    }
  }
}
