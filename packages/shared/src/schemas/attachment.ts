import {
  ALLOWED_MIME_TYPES,
  ATTACHMENT_MIME_EXTENSIONS,
  type AllowedMimeType,
} from '../constants.js';

/** Multipart field name of `POST /cards/:cardId/attachments`. */
export const ATTACHMENT_FILE_FIELD = 'file';

export function isAllowedMimeType(mimeType: string): mimeType is AllowedMimeType {
  return (ALLOWED_MIME_TYPES as string[]).includes(mimeType);
}

/** True when both the MIME type and the file extension are whitelisted and match (S12). */
export function isAllowedAttachment(fileName: string, mimeType: string): boolean {
  if (!isAllowedMimeType(mimeType)) {
    return false;
  }
  const dot = fileName.lastIndexOf('.');
  if (dot === -1) {
    return false;
  }
  const extension = fileName.slice(dot).toLowerCase();
  return (ATTACHMENT_MIME_EXTENSIONS[mimeType] as readonly string[]).includes(extension);
}

/** Removes control characters and path separators, trims and cuts to 255 characters (S12). */
export function sanitizeFileName(fileName: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = fileName.replace(/[\u0000-\u001f\u007f/\\]/g, '').trim();
  return (cleaned || 'file').slice(0, 255);
}
