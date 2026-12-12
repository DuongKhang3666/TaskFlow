import type { BoardDetailDto, BoardDto } from '@taskflow/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useEffectEvent, useSyncExternalStore } from 'react';
import { useMatch, useNavigate } from 'react-router';
import { useSocket } from '../../app/SocketProvider';
import { useToast } from '../../components/ui/Toaster';
import { queryKeys } from '../../lib/query-keys';
import { type BoardJoinState, getBoardRoomState, subscribeBoardRooms } from './board-rooms';
import { startBoardSync } from './board-sync';
import { useWorkspaceRealtime } from './use-workspace-realtime';

function actorName(board: BoardDetailDto | undefined, actorId: string | null): string | null {
  if (!board || actorId === null) {
    return null;
  }
  return board.members.find((member) => member.userId === actorId)?.name ?? null;
}

/**
 * Real-time sync of the open board (spec 5.6, US-RT-01..04): joins `board:{boardId}` (and
 * re-joins on every reconnect), applies the room events to the TanStack cache, refetches what
 * may have been missed, and handles the UI side of deletions and lost access.
 *
 * Returns the join state: BoardPage waits for the first join before `GET /boards/:boardId`
 * (no event can fall between the GET and the join), shows the 404 page on `not-found` and
 * feeds `ConnectionIndicator`. `boardId = null` (invalid id) does nothing.
 */
export function useBoardRealtime(boardId: string | null): BoardJoinState {
  const socket = useSocket();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const openCardId = useMatch('/b/:boardId/c/:cardId')?.params.cardId ?? null;

  const subscribe = useCallback(
    (onChange: () => void) => subscribeBoardRooms(socket, onChange),
    [socket],
  );
  const joinState = useSyncExternalStore(subscribe, () =>
    boardId === null ? 'unavailable' : getBoardRoomState(socket, boardId),
  );

  const isCardOpen = useEffectEvent((cardId: string) => cardId === openCardId);

  /** US-RT-01 AC2: close the modal of a card someone else deleted, with their name. */
  const onOpenCardDeleted = useEffectEvent(async (cardId: string, actorId: string | null) => {
    if (boardId === null) {
      return;
    }
    const name = actorName(queryClient.getQueryData(queryKeys.board(boardId)), actorId);
    if (name === null) {
      toast.info('realtime.cardDeletedUnknown');
    } else {
      toast.info('realtime.cardDeleted', { name });
    }
    // Close the modal first: dropping the query of a mounted modal would refetch it (404).
    await navigate(`/b/${boardId}`, { replace: true });
    queryClient.removeQueries({ queryKey: queryKeys.card(cardId) });
  });

  const onBoardDeleted = useEffectEvent(
    async (actorId: string | null, board: BoardDetailDto | undefined) => {
      if (boardId === null) {
        return;
      }
      const name = actorName(board, actorId);
      if (name === null) {
        toast.info('realtime.boardDeletedUnknown');
      } else {
        toast.info('realtime.boardDeleted', { name });
      }
      const workspaceId = board?.board.workspaceId;
      await navigate(workspaceId ? `/w/${workspaceId}` : '/w', { replace: true });
      if (workspaceId) {
        queryClient.setQueryData<BoardDto[]>(queryKeys.workspaceBoards(workspaceId), (boards) =>
          boards?.filter((item) => item.id !== boardId),
        );
      }
      const cardIds = new Set(board?.cards.map((card) => card.id));
      queryClient.removeQueries({
        queryKey: ['card'],
        predicate: (query) => cardIds.has(String(query.queryKey[1])),
      });
      queryClient.removeQueries({ queryKey: queryKeys.board(boardId) });
    },
  );

  const warn = useEffectEvent((message: string) => {
    if (import.meta.env.DEV) {
      // eslint-disable-next-line no-console -- dev-only diagnostic of a client bug (bad board:join payload)
      console.warn(message);
    }
  });

  useEffect(() => {
    if (boardId === null) {
      return;
    }
    return startBoardSync({
      socket,
      queryClient,
      boardId,
      isCardOpen: (cardId) => isCardOpen(cardId),
      onOpenCardDeleted: (cardId, actorId) => void onOpenCardDeleted(cardId, actorId),
      onBoardDeleted: (actorId, board) => void onBoardDeleted(actorId, board),
      warn: (message) => warn(message),
    });
  }, [socket, queryClient, boardId]);

  useWorkspaceRealtime();

  return joinState;
}
