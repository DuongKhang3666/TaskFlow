import { useRef, useState, type DragEvent } from 'react';
import { CloseIcon } from '../../components/ui/icons';
import { translateMessage } from '../../i18n/error-messages';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { acceptAttribute } from './attachment-utils';
import { UploadIcon } from './icons';
import type { UploadItem } from './use-attachment-uploads';

export interface AttachmentDropzoneProps {
  items: UploadItem[];
  maxBytes: number;
  acceptedMimeTypes: readonly string[];
  onFiles: (files: File[]) => void;
  onCancel: (id: number) => void;
}

/** Drop area + file picker + the uploads in flight (progress bars) or failed. */
export function AttachmentDropzone({
  items,
  maxBytes,
  acceptedMimeTypes,
  onFiles,
  onCancel,
}: AttachmentDropzoneProps) {
  const t = useT();
  const format = useFormat();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  // dragenter/leave also fire for children; a counter avoids flicker.
  const depth = useRef(0);

  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

  return (
    <div className="space-y-2">
      <div
        onDragEnter={(event) => {
          if (hasFiles(event)) {
            event.preventDefault();
            depth.current += 1;
            setDragging(true);
          }
        }}
        onDragOver={(event) => {
          if (hasFiles(event)) {
            event.preventDefault();
          }
        }}
        onDragLeave={() => {
          depth.current = Math.max(0, depth.current - 1);
          if (depth.current === 0) {
            setDragging(false);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          depth.current = 0;
          setDragging(false);
          onFiles(Array.from(event.dataTransfer.files));
        }}
        className={cn(
          'flex items-center gap-4 rounded-[10px] border border-dashed px-4 py-3 text-[15px] transition-colors',
          dragging ? 'border-brand bg-brand-soft text-brand-ink' : 'border-line-strong text-ink',
        )}
      >
        <UploadIcon width={22} height={22} className="shrink-0 text-brand-ink" />
        <div className="min-w-0">
          <p>
            {dragging ? (
              t('attachment.dropActive')
            ) : (
              <>
                {t('attachment.dropHint')}{' '}
                <button
                  type="button"
                  className="rounded font-semibold text-brand-ink lowercase underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  onClick={() => inputRef.current?.click()}
                >
                  {t('attachment.choose')}
                </button>
              </>
            )}
          </p>
          <p className="text-sm text-muted">
            {t('attachment.limits', { size: format.fileSize(maxBytes) })}
          </p>
        </div>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          accept={acceptAttribute(acceptedMimeTypes)}
          onChange={(event) => {
            onFiles(Array.from(event.target.files ?? []));
            event.target.value = ''; // allow choosing the same file again
          }}
        />
      </div>

      {items.length > 0 ? (
        <ul className="space-y-2" aria-live="polite">
          {items.map((item) => (
            <li
              key={item.id}
              className={cn(
                'rounded-[10px] px-3.5 py-2.5 text-[15px]',
                item.status === 'failed' ? 'bg-danger-soft text-danger-ink' : 'bg-sunken text-ink',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate">
                  {item.status === 'failed'
                    ? t('attachment.failed', { name: item.name })
                    : t('attachment.uploading', { name: item.name })}
                </span>
                <button
                  type="button"
                  onClick={() => onCancel(item.id)}
                  className="shrink-0 rounded p-1 hover:bg-sunken focus-visible:outline-2 focus-visible:outline-brand"
                  aria-label={
                    item.status === 'failed'
                      ? t('attachment.dismiss')
                      : t('attachment.cancelUpload', { name: item.name })
                  }
                >
                  <CloseIcon />
                </button>
              </div>
              {item.status === 'failed' && item.error ? (
                <p className="mt-1 text-xs">{translateMessage(t, item.error)}</p>
              ) : (
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(item.ratio * 100)}
                  aria-label={t('attachment.uploading', { name: item.name })}
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-line"
                >
                  <div
                    className="h-full bg-brand transition-[width]"
                    style={{ width: `${Math.round(item.ratio * 100)}%` }}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
