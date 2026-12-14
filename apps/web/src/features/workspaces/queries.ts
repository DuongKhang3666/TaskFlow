import type {
  BoardDetailDto,
  BoardDto,
  CreateBoardInput,
  CreateInvitationInput,
  CreateInvitationResponse,
  CreateWorkspaceInput,
  InvitableRole,
  InvitationDto,
  MemberDto,
  Role,
  UpdateWorkspaceInput,
  WorkspaceDto,
} from '@taskflow/shared';
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api-client';
import { queryKeys } from '../../lib/query-keys';

const ROLE_ORDER: Record<Role, number> = { OWNER: 0, ADMIN: 1, MEMBER: 2 };

/** Spec 8.4: OWNER -> ADMIN -> MEMBER, then by name. */
export function sortMembers(members: readonly MemberDto[]): MemberDto[] {
  return [...members].sort(
    (a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.user.name.localeCompare(b.user.name),
  );
}

/** Newest first; ties broken by id so the order is stable. */
export function sortNewestFirst<T extends { createdAt: string; id: string }>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) =>
    a.createdAt === b.createdAt ? (a.id < b.id ? -1 : 1) : a.createdAt < b.createdAt ? 1 : -1,
  );
}

// --- queries ---------------------------------------------------------------------------------

export function useWorkspaces() {
  return useQuery({
    queryKey: queryKeys.workspaces(),
    queryFn: async ({ signal }) =>
      sortNewestFirst(await api.get<WorkspaceDto[]>('/workspaces', { signal })),
  });
}

export function useWorkspace(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.workspace(workspaceId),
    queryFn: ({ signal }) => api.get<WorkspaceDto>(`/workspaces/${workspaceId}`, { signal }),
  });
}

export function useWorkspaceMembers(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.workspaceMembers(workspaceId),
    queryFn: async ({ signal }) =>
      sortMembers(await api.get<MemberDto[]>(`/workspaces/${workspaceId}/members`, { signal })),
  });
}

/** Only OWNER/ADMIN may list invitations (`invitation:manage`): render this below that check. */
export function useWorkspaceInvitations(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.workspaceInvitations(workspaceId),
    queryFn: ({ signal }) =>
      api.get<InvitationDto[]>(`/workspaces/${workspaceId}/invitations`, { signal }),
  });
}

export function useWorkspaceBoards(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.workspaceBoards(workspaceId),
    queryFn: async ({ signal }) =>
      sortNewestFirst(await api.get<BoardDto[]>(`/workspaces/${workspaceId}/boards`, { signal })),
  });
}

// --- cache helpers -----------------------------------------------------------------------------

/** Writes a server `WorkspaceDto` into the detail and list caches. */
export function putWorkspace(queryClient: QueryClient, workspace: WorkspaceDto): void {
  queryClient.setQueryData(queryKeys.workspace(workspace.id), workspace);
  queryClient.setQueryData<WorkspaceDto[]>(queryKeys.workspaces(), (list) => {
    if (!list) {
      return list;
    }
    return list.some((item) => item.id === workspace.id)
      ? list.map((item) => (item.id === workspace.id ? workspace : item))
      : sortNewestFirst([...list, workspace]);
  });
}

/** After this user left / the workspace was deleted: forget everything cached for it. */
export function forgetWorkspace(queryClient: QueryClient, workspaceId: string): void {
  queryClient.setQueryData<WorkspaceDto[]>(queryKeys.workspaces(), (list) =>
    list?.filter((item) => item.id !== workspaceId),
  );
  queryClient.removeQueries({ queryKey: queryKeys.workspace(workspaceId) });
}

function invalidateMembers(queryClient: QueryClient, workspaceId: string): void {
  void queryClient.invalidateQueries({
    queryKey: queryKeys.workspaceMembers(workspaceId),
    exact: true,
  });
}

/**
 * Roles changed under the boards of this workspace (ownership transfer): refetch the board list and
 * every cached board detail of it, so `myRole` and the permission-based UI are not stale.
 */
function resyncWorkspaceBoards(queryClient: QueryClient, workspaceId: string): void {
  void queryClient.invalidateQueries({
    queryKey: queryKeys.workspaceBoards(workspaceId),
    exact: true,
  });
  void queryClient.invalidateQueries({
    predicate: ({ queryKey, state }) =>
      queryKey[0] === 'board' &&
      queryKey.length === 2 &&
      (state.data as BoardDetailDto | undefined)?.board.workspaceId === workspaceId,
  });
}

// --- mutations ---------------------------------------------------------------------------------

export function useCreateWorkspace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateWorkspaceInput) => api.post<WorkspaceDto>('/workspaces', input),
    onSuccess: (workspace) => putWorkspace(queryClient, workspace),
  });
}

export function useUpdateWorkspace(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateWorkspaceInput) =>
      api.patch<WorkspaceDto>(`/workspaces/${workspaceId}`, input),
    onSuccess: (workspace) => putWorkspace(queryClient, workspace),
  });
}

export function useDeleteWorkspace(workspaceId: string) {
  return useMutation({
    mutationFn: () => api.delete(`/workspaces/${workspaceId}`),
  });
}

export function useCreateBoard(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateBoardInput) =>
      api.post<BoardDto>(`/workspaces/${workspaceId}/boards`, input),
    onSuccess: (board) => {
      queryClient.setQueryData<BoardDto[]>(queryKeys.workspaceBoards(workspaceId), (list) =>
        list ? sortNewestFirst([...list.filter((item) => item.id !== board.id), board]) : list,
      );
    },
  });
}

export function useChangeMemberRole(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: InvitableRole }) =>
      api.patch<MemberDto>(`/workspaces/${workspaceId}/members/${userId}`, { role }),
    onSuccess: (member) => {
      queryClient.setQueryData<MemberDto[]>(queryKeys.workspaceMembers(workspaceId), (list) =>
        list
          ? sortMembers(list.map((item) => (item.user.id === member.user.id ? member : item)))
          : list,
      );
    },
    // 403 / 404 / 409: the member list we acted on is stale (someone else changed it first).
    onError: () => invalidateMembers(queryClient, workspaceId),
  });
}

/** Removes another member, or leaves the workspace when `userId` is the current user. */
export function useRemoveMember(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId }: { userId: string; self: boolean }) =>
      api.delete(`/workspaces/${workspaceId}/members/${userId}`),
    onError: () => invalidateMembers(queryClient, workspaceId),
    onSuccess: (_data, { userId, self }) => {
      if (self) {
        return; // the caller navigates away first, then calls `forgetWorkspace`
      }
      queryClient.setQueryData<MemberDto[]>(queryKeys.workspaceMembers(workspaceId), (list) =>
        list?.filter((item) => item.user.id !== userId),
      );
      // memberCount lives in WorkspaceDto: refetch it (cheap) instead of patching two caches.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.workspace(workspaceId),
        exact: true,
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces(), exact: true });
    },
  });
}

/** OWNER only. The response is the full member list; the caller (old owner) becomes ADMIN. */
export function useTransferOwnership(workspaceId: string, myUserId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) =>
      api.post<MemberDto[]>(`/workspaces/${workspaceId}/transfer-ownership`, { userId }),
    onSuccess: (members) => {
      queryClient.setQueryData(queryKeys.workspaceMembers(workspaceId), sortMembers(members));
      const mine = members.find((item) => item.user.id === myUserId);
      const workspace = queryClient.getQueryData<WorkspaceDto>(queryKeys.workspace(workspaceId));
      if (mine && workspace) {
        putWorkspace(queryClient, { ...workspace, myRole: mine.role });
      }
      resyncWorkspaceBoards(queryClient, workspaceId);
    },
    // 403 (ownership moved meanwhile) / 404: the cached members and role are stale.
    onError: () => {
      invalidateMembers(queryClient, workspaceId);
      void queryClient.invalidateQueries({
        queryKey: queryKeys.workspace(workspaceId),
        exact: true,
      });
    },
  });
}

export function useCreateInvitation(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateInvitationInput) =>
      api.post<CreateInvitationResponse>(`/workspaces/${workspaceId}/invitations`, input),
    onSuccess: ({ invitation }) => {
      queryClient.setQueryData<InvitationDto[]>(
        queryKeys.workspaceInvitations(workspaceId),
        (list) => (list ? sortNewestFirst([...list, invitation]) : list),
      );
    },
  });
}

export function useRevokeInvitation(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: string) =>
      api.delete(`/workspaces/${workspaceId}/invitations/${invitationId}`),
    onSuccess: (_data, invitationId) => {
      queryClient.setQueryData<InvitationDto[]>(
        queryKeys.workspaceInvitations(workspaceId),
        (list) => list?.filter((item) => item.id !== invitationId),
      );
    },
    onError: () => {
      // 409 INVITATION_INVALID_STATE etc.: the list is stale, reload it.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.workspaceInvitations(workspaceId),
        exact: true,
      });
    },
  });
}
