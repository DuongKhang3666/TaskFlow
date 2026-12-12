import type {
  AccessRevokedReason,
  BoardDetailDto,
  BoardDto,
  ServerToClientEvents,
  WorkspaceDto,
} from '@taskflow/shared';
import type { QueryClient } from '@tanstack/react-query';
import { isOwnMutation } from '../../lib/mutation-registry';
import { queryKeys } from '../../lib/query-keys';
import type { AppSocket } from '../../lib/socket';
import { requestBoardResync } from '../boards/board-resync';
import { markEventSeen } from './seen-events';

/**
 * `user:{userId}` room events about workspace access (spec 9.4, US-RT-04). React-free.
 *
 * - `workspace:access_revoked`: the server already removed this socket from the workspace's
 *   board rooms. The UI callback toasts and leaves the workspace's pages, then every cached
 *   query of that workspace is dropped (`purgeWorkspaceQueries`).
 * - `workspace:membership_changed`: the role changed (or we were added): refetch the workspace
 *   list/detail/members and the cached boards of that workspace (`myRole`), so permission-based
 *   UI updates live.
 *
 * Safe to start more than once in a tab (board page + app layout): `eventId`s are deduplicated.
 */
export interface AccessRevokedInfo {
  workspaceId: string;
  reason: AccessRevokedReason;
  /** From the cache, read before it is purged (for the toast). */
  workspaceName: string | null;
}

export interface WorkspaceSyncOptions {
  socket: AppSocket;
  queryClient: QueryClient;
  /** Must call `purgeWorkspaceQueries` (after navigating away from the workspace's pages). */
  onAccessRevoked: (info: AccessRevokedInfo) => void;
}

function isBoardDetail(data: unknown): data is BoardDetailDto {
  return typeof data === 'object' && data !== null && 'board' in data && 'lists' in data;
}

/** Ids of the cached boards (detail or workspace board list) that belong to `workspaceId`. */
export function cachedBoardIdsOfWorkspace(
  queryClient: QueryClient,
  workspaceId: string,
): Set<string> {
  const ids = new Set<string>();
  for (const query of queryClient.getQueryCache().findAll({ queryKey: ['board'] })) {
    const { data } = query.state;
    if (
      query.queryKey.length === 2 &&
      isBoardDetail(data) &&
      data.board.workspaceId === workspaceId
    ) {
      ids.add(data.board.id);
    }
  }
  const boards = queryClient.getQueryData<BoardDto[]>(queryKeys.workspaceBoards(workspaceId));
  boards?.forEach((board) => ids.add(board.id));
  return ids;
}

export function workspaceNameFromCache(
  queryClient: QueryClient,
  workspaceId: string,
): string | null {
  return (
    queryClient.getQueryData<WorkspaceDto>(queryKeys.workspace(workspaceId))?.name ??
    queryClient
      .getQueryData<WorkspaceDto[]>(queryKeys.workspaces())
      ?.find((workspace) => workspace.id === workspaceId)?.name ??
    null
  );
}

/** Drops every cached query of a workspace we lost access to (spec 6.4 query keys). */
export function purgeWorkspaceQueries(queryClient: QueryClient, workspaceId: string): void {
  const boardIds = cachedBoardIdsOfWorkspace(queryClient, workspaceId);
  queryClient.removeQueries({
    queryKey: ['card'],
    predicate: (query) => {
      const { data } = query.state;
      return (
        typeof data === 'object' &&
        data !== null &&
        'boardId' in data &&
        typeof data.boardId === 'string' &&
        boardIds.has(data.boardId)
      );
    },
  });
  boardIds.forEach((boardId) => queryClient.removeQueries({ queryKey: queryKeys.board(boardId) }));
  queryClient.removeQueries({ queryKey: queryKeys.workspace(workspaceId) });
  queryClient.removeQueries({ queryKey: ['search', workspaceId] });
  queryClient.setQueryData<WorkspaceDto[]>(queryKeys.workspaces(), (workspaces) =>
    workspaces?.filter((workspace) => workspace.id !== workspaceId),
  );
  void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces(), exact: true });
}

export function startWorkspaceSync(options: WorkspaceSyncOptions): () => void {
  const { socket, queryClient } = options;

  const onAccessRevoked: ServerToClientEvents['workspace:access_revoked'] = (envelope) => {
    // Our own "leave workspace" / "delete workspace" request: its page handles the outcome.
    if (isOwnMutation(envelope.clientMutationId) || !markEventSeen(envelope.eventId)) {
      return;
    }
    const { workspaceId, reason } = envelope.data;
    options.onAccessRevoked({
      workspaceId,
      reason,
      workspaceName: workspaceNameFromCache(queryClient, workspaceId),
    });
  };

  const onMembershipChanged: ServerToClientEvents['workspace:membership_changed'] = (envelope) => {
    if (isOwnMutation(envelope.clientMutationId) || !markEventSeen(envelope.eventId)) {
      return;
    }
    const { workspaceId } = envelope.data;
    void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces(), exact: true });
    void queryClient.invalidateQueries({ queryKey: queryKeys.workspace(workspaceId), exact: true });
    void queryClient.invalidateQueries({ queryKey: queryKeys.workspaceMembers(workspaceId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.workspaceBoards(workspaceId) });
    for (const boardId of cachedBoardIdsOfWorkspace(queryClient, workspaceId)) {
      if (queryClient.getQueryData(queryKeys.board(boardId)) !== undefined) {
        requestBoardResync(queryClient, boardId); // `myRole` -> permission-based UI
      }
    }
  };

  socket.on('workspace:access_revoked', onAccessRevoked);
  socket.on('workspace:membership_changed', onMembershipChanged);
  return () => {
    socket.off('workspace:access_revoked', onAccessRevoked);
    socket.off('workspace:membership_changed', onMembershipChanged);
  };
}
