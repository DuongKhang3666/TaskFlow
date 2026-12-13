import type { AttachmentDto, BoardDetailDto, CardDetailDto } from '@taskflow/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { api, type UploadProgress, upload } from '../../lib/api-client';
import { queryKeys } from '../../lib/query-keys';

/**
 * Keeps `['card', cardId]` (list shown in the modal) and the `attachmentCount` of the card in
 * `['board', boardId]` in step with this user's own uploads/deletes. Other users' changes arrive
 * through the realtime handlers; the server answer is the source of truth, so no optimistic guess.
 */
export function useAttachmentCache(cardId: string, boardId: string) {
  const queryClient = useQueryClient();

  const setCount = useCallback(
    (count: number) => {
      queryClient.setQueryData<BoardDetailDto>(queryKeys.board(boardId), (board) =>
        board
          ? {
              ...board,
              cards: board.cards.map((card) =>
                card.id === cardId ? { ...card, attachmentCount: count } : card,
              ),
            }
          : board,
      );
    },
    [queryClient, boardId, cardId],
  );

  const write = useCallback(
    (change: (current: AttachmentDto[]) => AttachmentDto[]) => {
      const card = queryClient.getQueryData<CardDetailDto>(queryKeys.card(cardId));
      if (!card) {
        return;
      }
      const attachments = change(card.attachments);
      if (attachments === card.attachments) {
        return;
      }
      queryClient.setQueryData<CardDetailDto>(queryKeys.card(cardId), {
        ...card,
        attachments,
        attachmentCount: attachments.length,
      });
      setCount(attachments.length);
    },
    [queryClient, cardId, setCount],
  );

  const add = useCallback(
    (attachment: AttachmentDto) =>
      write((current) =>
        current.some((item) => item.id === attachment.id) ? current : [...current, attachment],
      ),
    [write],
  );

  const remove = useCallback(
    (attachmentId: string) =>
      write((current) =>
        current.some((item) => item.id === attachmentId)
          ? current.filter((item) => item.id !== attachmentId)
          : current,
      ),
    [write],
  );

  return { add, remove };
}

/** `POST /cards/:cardId/attachments` (multipart, XHR for progress). */
export function uploadAttachment(
  cardId: string,
  file: File,
  options: { signal?: AbortSignal; onProgress?: (progress: UploadProgress) => void },
): Promise<AttachmentDto> {
  const body = new FormData();
  body.append('file', file);
  return upload<AttachmentDto>(`/cards/${cardId}/attachments`, body, options).then(
    (response) => response.data,
  );
}

/** `DELETE /attachments/:attachmentId` */
export function deleteAttachment(attachmentId: string): Promise<void> {
  return api.delete(`/attachments/${attachmentId}`);
}
