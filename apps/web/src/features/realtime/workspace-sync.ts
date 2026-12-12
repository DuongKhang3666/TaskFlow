import type {
  AccessRevokedReason,
  BoardDto,
  ServerToClientEvents,
  WorkspaceDto,
} from '@taskflow/shared';
import type { QueryClient } from '@tanstack/react-query';
import { isOwnMutation } from '../../lib/mutation-registry';
import { queryKeys } from '../../lib/query-keys';
import type { AppSocket } from '../../lib/socket';
import { requestBoardResync } from '../boards/board-resync';
import { cachedBoardIdsOfWorkspace, removeBoardQueries } from './cache-cleanup';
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
 * Started once per tab by `useWorkspaceRealtime` (app layout); `eventId`s are deduplicated anyway.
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

/** Ids of the cached boards (detail or workspace board list) that belong to `workspaceId`. */
function boardIdsOfWorkspace(queryClient: QueryClient, workspaceId: string): Set<string> {
  const ids = cachedBoardIdsOfWorkspace(queryClient, workspaceId);
  queryClient
    .getQueryData<BoardDto[]>(queryKeys.workspaceBoards(workspaceId))
    ?.forEach((board) => ids.add(board.id));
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
  // Cards by prefix too: their comments / activities sub-keys go with them.
  removeBoardQueries(queryClient, boardIdsOfWorkspace(queryClient, workspaceId));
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
    for (const boardId of boardIdsOfWorkspace(queryClient, workspaceId)) {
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
