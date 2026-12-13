import { type AttachmentDto, isAllowedAttachment } from '@taskflow/shared';

export type FileProblem = 'empty' | 'tooLarge' | 'unsupported';

/**
 * Client-side pre-check of a file before uploading (US-FILE-01 AC2). The API checks again:
 * this only saves a round trip. MIME type and extension must both be whitelisted.
 */
export function checkFile(
  file: Pick<File, 'name' | 'size' | 'type'>,
  maxBytes: number,
): FileProblem | null {
  if (!isAllowedAttachment(file.name, file.type.toLowerCase())) {
    return 'unsupported';
  }
  if (file.size === 0) {
    return 'empty';
  }
  return file.size > maxBytes ? 'tooLarge' : null;
}

/** Cloudinary delivery URL that forces a download (S12); images keep their plain URL. */
export function downloadUrl(attachment: Pick<AttachmentDto, 'url' | 'resourceType'>): string {
  if (attachment.resourceType === 'image' || !attachment.url.includes('/upload/')) {
    return attachment.url;
  }
  return attachment.url.replace('/upload/', '/upload/fl_attachment/');
}

/** Value of the `accept` attribute of the file input. */
export function acceptAttribute(mimeTypes: readonly string[]): string {
  return mimeTypes.join(',');
}
