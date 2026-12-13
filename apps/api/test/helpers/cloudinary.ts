import { randomBytes } from 'node:crypto';
import type { AttachmentResourceType } from '@taskflow/shared';
import { CloudinaryService } from '../../src/attachments/cloudinary.service';
import type { TestApp } from './app';

export interface FakeCloudinary {
  /** Public ids handed out by `upload`, with the options they were uploaded with. */
  uploads: { publicId: string; resourceType: AttachmentResourceType; folder: string }[];
  /** `destroy(publicId, resourceType)` calls, in order. */
  destroyed: { publicId: string; resourceType: AttachmentResourceType }[];
  /** The next `upload` rejects once (provider outage). */
  failNextUpload(): void;
  /** Every `destroy` rejects while this is true (cleanup must still not break the request). */
  failDestroy(on: boolean): void;
  restore(): void;
}

/**
 * Replaces the network calls of the real `CloudinaryService` instance of the app with an
 * in-memory fake (jest.spyOn), so no test ever reaches Cloudinary. The service stays the real
 * object, so `enabled` / `folder` still follow the app configuration.
 */
export function fakeCloudinary(t: TestApp): FakeCloudinary {
  const service = t.app.get(CloudinaryService);
  const fake: FakeCloudinary = {
    uploads: [],
    destroyed: [],
    failNextUpload: () => undefined,
    failDestroy: () => undefined,
    restore: () => undefined,
  };
  let failUpload = false;
  let failDestroy = false;

  const upload = jest.spyOn(service, 'upload').mockImplementation((buffer, options) => {
    if (failUpload) {
      failUpload = false;
      return Promise.reject(new Error('fake cloudinary outage'));
    }
    const publicId = `${options.folder}/${options.publicId}`;
    fake.uploads.push({ publicId, resourceType: options.resourceType, folder: options.folder });
    return Promise.resolve({
      publicId,
      secureUrl: `https://res.cloudinary.com/demo/${options.resourceType}/upload/v1/${publicId}`,
      resourceType: options.resourceType,
      bytes: buffer.length,
    });
  });
  const destroy = jest.spyOn(service, 'destroy').mockImplementation((publicId, resourceType) => {
    if (failDestroy) {
      return Promise.reject(new Error('fake cloudinary destroy failure'));
    }
    fake.destroyed.push({ publicId, resourceType });
    return Promise.resolve();
  });

  fake.failNextUpload = () => {
    failUpload = true;
  };
  fake.failDestroy = (on) => {
    failDestroy = on;
  };
  fake.restore = () => {
    upload.mockRestore();
    destroy.mockRestore();
  };
  return fake;
}

/** A tiny valid-looking payload of `bytes` bytes (content is irrelevant to the fake). */
export function fakeFileBytes(bytes: number): Buffer {
  return randomBytes(bytes);
}

/** Cloudinary env that turns the attachments feature on (values are fake; nothing is called). */
export const CLOUDINARY_TEST_ENV = {
  CLOUDINARY_CLOUD_NAME: 'demo-cloud',
  CLOUDINARY_API_KEY: '000000000000000',
  CLOUDINARY_API_SECRET: 'fake-secret-for-tests',
  CLOUDINARY_FOLDER: 'taskflow-test',
} as const;
