import type { AttachmentDto } from '@taskflow/shared';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { downloadUrl } from './attachment-utils';
import { FileIcon, TrashIcon } from './icons';

export interface AttachmentListProps {
  attachments: AttachmentDto[];
  canDelete: (attachment: AttachmentDto) => boolean;
  onDelete: (attachment: AttachmentDto) => void;
}

/** Thumbnails for images, a file icon otherwise; the delete button only where the role allows it. */
export function AttachmentList({ attachments, canDelete, onDelete }: AttachmentListProps) {
  const t = useT();
  const format = useFormat();

  return (
    <ul className="space-y-2">
      {attachments.map((attachment) => {
        const isImage = attachment.resourceType === 'image';
        return (
          <li
            key={attachment.id}
            className="flex items-center gap-3 rounded-md border border-slate-200 bg-white p-2"
          >
            <a
              href={downloadUrl(attachment)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t('attachment.open', { name: attachment.fileName })}
              className="flex h-14 w-24 shrink-0 items-center justify-center overflow-hidden rounded bg-slate-100 text-slate-500 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              {isImage && attachment.thumbnailUrl ? (
                <img
                  src={attachment.thumbnailUrl}
                  alt=""
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              ) : (
                <FileIcon width={24} height={24} />
              )}
            </a>
            <div className="min-w-0 flex-1">
              <a
                href={downloadUrl(attachment)}
                target="_blank"
                rel="noopener noreferrer"
                download={attachment.fileName}
                title={t('attachment.download', { name: attachment.fileName })}
                className="block truncate text-sm font-medium text-slate-900 hover:underline focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                {attachment.fileName}
              </a>
              <p className="truncate text-xs text-slate-500">
                {t('attachment.meta', {
                  size: format.fileSize(attachment.sizeBytes),
                  uploadedBy: t('attachment.uploadedBy', {
                    name: attachment.uploadedBy?.name ?? t('attachment.unknownUploader'),
                    date: format.dateTime(attachment.createdAt),
                  }),
                })}
              </p>
            </div>
            {canDelete(attachment) ? (
              <button
                type="button"
                onClick={() => onDelete(attachment)}
                aria-label={t('attachment.delete', { name: attachment.fileName })}
                className="shrink-0 rounded p-2 text-slate-500 hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-red-600"
              >
                <TrashIcon />
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
