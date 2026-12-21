import { useRef, useState } from 'react';
import { useT } from '../../i18n/I18nProvider';
import { Button } from './Button';
import { Input } from './Input';
import { Modal } from './Modal';

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  /**
   * Runs when the user confirms. May be async: the dialog shows a busy state until it settles.
   * The caller reports failures (toast) and closes the dialog itself on success.
   */
  onConfirm: () => void | Promise<void>;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  /** When set, the user must type exactly this text (e.g. the workspace name) to enable confirm. */
  confirmText?: string;
}

/** Confirmation for destructive actions; with `confirmText` it asks to type the name first. */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  confirmText,
}: ConfirmDialogProps) {
  const t = useT();
  const [typed, setTyped] = useState('');
  const [pending, setPending] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const cancelRef = useRef<HTMLButtonElement>(null);
  if (open !== wasOpen) {
    // Every opening starts clean; while closing the last content stays for the exit animation.
    setWasOpen(open);
    if (open) {
      setTyped('');
      setPending(false);
    }
  }

  const matches =
    confirmText === undefined || typed.normalize('NFC') === confirmText.normalize('NFC');

  const handleConfirm = async () => {
    setPending(true);
    try {
      await onConfirm();
    } catch {
      // The caller already reported the failure; keep the dialog open so the user can retry.
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={pending ? () => undefined : onClose}
      title={title}
      description={message}
      size="sm"
      initialFocusRef={confirmText === undefined ? cancelRef : undefined}
      footer={
        <>
          <Button ref={cancelRef} variant="secondary" onClick={onClose} disabled={pending}>
            {cancelLabel ?? t('common.cancel')}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={() => void handleConfirm()}
            disabled={!matches}
            loading={pending}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {confirmText !== undefined ? (
        <Input
          label={t('ui.typeToConfirm', { name: confirmText })}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && matches && !pending) {
              event.preventDefault();
              void handleConfirm();
            }
          }}
          autoComplete="off"
          spellCheck={false}
        />
      ) : null}
    </Modal>
  );
}
