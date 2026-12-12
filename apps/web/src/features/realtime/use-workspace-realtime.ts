import type { BoardDetailDto } from '@taskflow/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router';
import { useSocket } from '../../app/SocketProvider';
import { useToast } from '../../components/ui/Toaster';
import { queryKeys } from '../../lib/query-keys';
import {
  type AccessRevokedInfo,
  purgeWorkspaceQueries,
  startWorkspaceSync,
} from './workspace-sync';

/**
 * Live workspace access (US-RT-04): on `workspace:access_revoked` toast, leave the workspace's
 * pages for `/w` and drop its cached queries; on `workspace:membership_changed` refetch the role
 * dependent queries. Mount it ONCE per tab, in AppLayout (so it also works on /w pages).
 */
export function useWorkspaceRealtime(): void {
  const socket = useSocket();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const { pathname } = useLocation();

  const isViewing = (workspaceId: string): boolean => {
    const workspaceMatch = matchPath({ path: '/w/:workspaceId', end: false }, pathname);
    if (workspaceMatch) {
      return workspaceMatch.params.workspaceId === workspaceId;
    }
    const boardMatch = matchPath({ path: '/b/:boardId', end: false }, pathname);
    const boardId = boardMatch?.params.boardId;
    if (!boardId) {
      return false;
    }
    const board = queryClient.getQueryData<BoardDetailDto>(queryKeys.board(boardId));
    return board?.board.workspaceId === workspaceId;
  };

  const onAccessRevoked = useEffectEvent(
    async ({ workspaceId, reason, workspaceName }: AccessRevokedInfo) => {
      if (workspaceName === null) {
        toast.info(`realtime.accessRevokedUnnamed.${reason}`);
      } else {
        toast.info(`realtime.accessRevoked.${reason}`, { name: workspaceName });
      }
      if (isViewing(workspaceId)) {
        // Navigate first: dropping queries of the mounted page would refetch them (404).
        await navigate('/w', { replace: true });
      }
      purgeWorkspaceQueries(queryClient, workspaceId);
    },
  );

  useEffect(
    () =>
      startWorkspaceSync({
        socket,
        queryClient,
        onAccessRevoked: (info) => void onAccessRevoked(info),
      }),
    [socket, queryClient],
  );
}
