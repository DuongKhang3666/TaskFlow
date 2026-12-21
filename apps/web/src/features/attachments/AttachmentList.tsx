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
    <ul className="flex flex-col empty:hidden">
      {attachments.map((attachment) => {
        const isImage = attachment.resourceType === 'image';
        return (
          <li
            key={attachment.id}
            className="-mx-2 flex items-center gap-3 rounded-[10px] p-2 hover:bg-sunken"
          >
            <a
              href={downloadUrl(attachment)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t('attachment.open', { name: attachment.fileName })}
              className="flex h-14 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-sunken text-muted focus-visible:outline-2 focus-visible:outline-brand"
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
                className="block truncate text-[15px] font-semibold text-ink hover:underline focus-visible:outline-2 focus-visible:outline-brand"
              >
                {attachment.fileName}
              </a>
              <p className="truncate text-sm text-muted">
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
                className="shrink-0 rounded p-2 text-muted hover:bg-danger-soft hover:text-danger-ink focus-visible:outline-2 focus-visible:outline-danger"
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
