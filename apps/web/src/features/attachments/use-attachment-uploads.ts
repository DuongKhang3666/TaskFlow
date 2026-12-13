import type { AttachmentDto } from '@taskflow/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type TranslatableMessage, apiErrorMessage } from '../../i18n/error-messages';
import { isAbortError } from '../../lib/api-client';
import { checkFile, type FileProblem } from './attachment-utils';
import { uploadAttachment } from './use-attachment-mutations';

export interface UploadItem {
  id: number;
  name: string;
  /** 0..1 */
  ratio: number;
  status: 'uploading' | 'failed';
  error: TranslatableMessage | null;
}

export interface RejectedFile {
  name: string;
  problem: FileProblem;
}

interface Options {
  cardId: string;
  maxBytes: number;
  onUploaded: (attachment: AttachmentDto) => void;
  onRejected: (rejected: RejectedFile) => void;
}

/**
 * Upload queue of one card: pre-checks each file (size + MIME/extension), sends the valid ones with
 * XHR progress, and aborts everything that is still running when the component unmounts.
 */
export function useAttachmentUploads({ cardId, maxBytes, onUploaded, onRejected }: Options) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const nextId = useRef(0);
  const controllers = useRef(new Map<number, AbortController>());
  const callbacks = useRef({ onUploaded, onRejected });
  useEffect(() => {
    callbacks.current = { onUploaded, onRejected };
  });
  useEffect(() => {
    const running = controllers.current;
    return () => {
      for (const controller of running.values()) {
        controller.abort();
      }
      running.clear();
    };
  }, []);

  const patch = useCallback((id: number, change: Partial<UploadItem>) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item)));
  }, []);

  const drop = useCallback((id: number) => {
    controllers.current.delete(id);
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const start = useCallback(
    async (file: File) => {
      const id = nextId.current++;
      const controller = new AbortController();
      controllers.current.set(id, controller);
      setItems((current) => [
        ...current,
        { id, name: file.name, ratio: 0, status: 'uploading', error: null },
      ]);
      try {
        const attachment = await uploadAttachment(cardId, file, {
          signal: controller.signal,
          onProgress: ({ ratio }) => patch(id, { ratio }),
        });
        drop(id);
        callbacks.current.onUploaded(attachment);
      } catch (error) {
        if (isAbortError(error)) {
          drop(id);
          return;
        }
        controllers.current.delete(id);
        patch(id, { status: 'failed', error: apiErrorMessage(error) });
      }
    },
    [cardId, drop, patch],
  );

  const addFiles = useCallback(
    (files: Iterable<File>) => {
      for (const file of files) {
        const problem = checkFile(file, maxBytes);
        if (problem) {
          callbacks.current.onRejected({ name: file.name, problem });
        } else {
          void start(file);
        }
      }
    },
    [maxBytes, start],
  );

  const cancel = useCallback((id: number) => {
    const controller = controllers.current.get(id);
    if (controller) {
      controller.abort();
    } else {
      setItems((current) => current.filter((item) => item.id !== id));
    }
  }, []);

  return { items, addFiles, cancel };
}
