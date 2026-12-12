/** TanStack Query keys (spec 6.4). Always build keys through this factory. */
export const queryKeys = {
  me: () => ['me'] as const,
  appConfig: () => ['app-config'] as const,
  workspaces: () => ['workspaces'] as const,
  workspace: (workspaceId: string) => ['workspace', workspaceId] as const,
  workspaceMembers: (workspaceId: string) => ['workspace', workspaceId, 'members'] as const,
  workspaceInvitations: (workspaceId: string) => ['workspace', workspaceId, 'invitations'] as const,
  workspaceBoards: (workspaceId: string) => ['workspace', workspaceId, 'boards'] as const,
  board: (boardId: string) => ['board', boardId] as const,
  boardActivities: (boardId: string) => ['board', boardId, 'activities'] as const,
  card: (cardId: string) => ['card', cardId] as const,
  cardComments: (cardId: string) => ['card', cardId, 'comments'] as const,
  cardActivities: (cardId: string) => ['card', cardId, 'activities'] as const,
  myInvitations: () => ['invitations', 'mine'] as const,
  invitationByToken: (token: string) => ['invitations', 'by-token', token] as const,
  notifications: (params: { unreadOnly: boolean }) => ['notifications', params] as const,
  notificationsAll: () => ['notifications'] as const,
  unreadCount: () => ['notifications', 'unread-count'] as const,
  search: (workspaceId: string, params: Record<string, string | undefined>) =>
    ['search', workspaceId, params] as const,
};
