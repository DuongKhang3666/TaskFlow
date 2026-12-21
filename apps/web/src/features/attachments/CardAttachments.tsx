import { type AttachmentDto, can, canWithOwnership, type Role } from '@taskflow/shared';
import { useState } from 'react';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { useToast } from '../../components/ui/Toaster';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { useAppConfig } from '../../lib/app-config';
import { AttachmentDropzone } from './AttachmentDropzone';
import { AttachmentList } from './AttachmentList';
import { deleteAttachment, useAttachmentCache } from './use-attachment-mutations';
import { type RejectedFile, useAttachmentUploads } from './use-attachment-uploads';

export interface CardAttachmentsProps {
  cardId: string;
  boardId: string;
  /** `CardDetailDto.attachments` of the open card. */
  attachments: AttachmentDto[];
  /** The current user's role in the card's workspace (drives what is shown; the API re-checks). */
  role: Role;
  currentUserId: string;
}

/**
 * Attachments section of the card modal: list + dropzone (US-FILE-01/02). Renders nothing when the
 * server has no Cloudinary configured (`attachmentsEnabled=false` in `GET /config`). The dropzone
 * is hidden for roles without `attachment:write`; delete follows the `attachment:delete` matrix.
 */
export function CardAttachments(props: CardAttachmentsProps) {
  const { config } = useAppConfig();
  if (!config?.attachmentsEnabled) {
    return null;
  }
  return (
    <AttachmentsSection
      {...props}
      maxBytes={config.uploadMaxBytes}
      acceptedMimeTypes={config.allowedMimeTypes}
    />
  );
}

function AttachmentsSection({
  cardId,
  boardId,
  attachments,
  role,
  currentUserId,
  maxBytes,
  acceptedMimeTypes,
}: CardAttachmentsProps & { maxBytes: number; acceptedMimeTypes: readonly string[] }) {
  const t = useT();
  const format = useFormat();
  const toast = useToast();
  const cache = useAttachmentCache(cardId, boardId);
  const [deleting, setDeleting] = useState<AttachmentDto | null>(null);

  const reject = ({ name, problem }: RejectedFile) => {
    toast.error(`attachment.errors.${problem}`, { name, size: format.fileSize(maxBytes) });
  };

  const uploads = useAttachmentUploads({
    cardId,
    maxBytes,
    onUploaded: (attachment) => {
      cache.add(attachment);
      toast.success('attachment.uploaded', { name: attachment.fileName });
    },
    onRejected: reject,
  });

  const canWrite = can(role, 'attachment:write');
  const canDelete = (attachment: AttachmentDto) =>
    canWithOwnership(role, 'attachment:delete', attachment.uploadedBy?.id === currentUserId);

  const confirmDelete = async () => {
    if (!deleting) {
      return;
    }
    try {
      await deleteAttachment(deleting.id);
    } catch (error) {
      toast.apiError(error);
      throw error; // keeps the dialog open
    }
    cache.remove(deleting.id);
    toast.success('attachment.deleted', { name: deleting.fileName });
    setDeleting(null);
  };

  return (
    <section aria-labelledby={`attachments-${cardId}`} className="flex flex-col gap-2.5">
      <h3 id={`attachments-${cardId}`} className="text-[17px] font-semibold text-ink">
        {t('attachment.title')}
        {attachments.length > 0 ? ` (${attachments.length})` : ''}
      </h3>
      {attachments.length === 0 && !canWrite ? (
        <p className="text-[15px] text-muted">{t('attachment.empty')}</p>
      ) : null}
      <AttachmentList attachments={attachments} canDelete={canDelete} onDelete={setDeleting} />
      {canWrite ? (
        <AttachmentDropzone
          items={uploads.items}
          maxBytes={maxBytes}
          acceptedMimeTypes={acceptedMimeTypes}
          onFiles={uploads.addFiles}
          onCancel={uploads.cancel}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={confirmDelete}
        title={t('attachment.deleteTitle', { name: deleting?.fileName ?? '' })}
        message={t('attachment.deleteMessage')}
        confirmLabel={t('attachment.deleteConfirm')}
      />
    </section>
  );
}
