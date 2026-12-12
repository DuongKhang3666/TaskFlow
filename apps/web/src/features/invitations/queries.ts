import type { InvitationPreviewDto, MyInvitationDto, WorkspaceDto } from '@taskflow/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api-client';
import { queryKeys } from '../../lib/query-keys';
import { putWorkspace, sortNewestFirst } from '../workspaces/queries';

export function useMyInvitations() {
  return useQuery({
    queryKey: queryKeys.myInvitations(),
    queryFn: async ({ signal }) =>
      sortNewestFirst(await api.get<MyInvitationDto[]>('/invitations', { signal })),
  });
}

export function useInvitationPreview(token: string) {
  return useQuery({
    queryKey: queryKeys.invitationByToken(token),
    queryFn: ({ signal }) =>
      api.get<InvitationPreviewDto>(`/invitations/by-token/${encodeURIComponent(token)}`, {
        signal,
      }),
  });
}

function dropFromMine(list: MyInvitationDto[] | undefined, invitationId: string) {
  return list?.filter((item) => item.id !== invitationId);
}

export function useAcceptInvitation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: string) =>
      api.post<WorkspaceDto>(`/invitations/${invitationId}/accept`),
    onSuccess: (workspace, invitationId) => {
      queryClient.setQueryData<MyInvitationDto[]>(queryKeys.myInvitations(), (list) =>
        dropFromMine(list, invitationId),
      );
      putWorkspace(queryClient, workspace);
      // The list may not be loaded yet; make sure the new workspace shows up next time.
      void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces(), exact: true });
      // Stale, but no refetch now: the page navigates away and would flash "already accepted".
      void queryClient.invalidateQueries({
        queryKey: ['invitations', 'by-token'],
        refetchType: 'none',
      });
    },
    onError: () => {
      // 409 INVITATION_INVALID_STATE / ALREADY_MEMBER: our copy of the invitation is stale.
      void queryClient.invalidateQueries({ queryKey: queryKeys.myInvitations(), exact: true });
      void queryClient.invalidateQueries({ queryKey: ['invitations', 'by-token'] });
    },
  });
}

export function useDeclineInvitation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: string) => api.post(`/invitations/${invitationId}/decline`),
    onSuccess: (_data, invitationId) => {
      queryClient.setQueryData<MyInvitationDto[]>(queryKeys.myInvitations(), (list) =>
        dropFromMine(list, invitationId),
      );
      void queryClient.invalidateQueries({
        queryKey: ['invitations', 'by-token'],
        refetchType: 'none',
      });
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.myInvitations(), exact: true });
      void queryClient.invalidateQueries({ queryKey: ['invitations', 'by-token'] });
    },
  });
}
