import type { Messages } from '../messages';

export const en: Messages = {
  common: {
    appName: 'TaskFlow',
    loading: 'Loading…',
    retry: 'Retry',
    backHome: 'Back to home',
    language: 'Language',
    languages: { vi: 'Tiếng Việt', en: 'English' },
  },
  placeholder: {
    comingSoon: 'This page is under construction.',
    pages: {
      login: 'Sign in',
      register: 'Create account',
      oauthCallback: 'Finishing sign-in',
      workspaces: 'Your workspaces',
      workspaceBoards: 'Workspace boards',
      workspaceSettings: 'Workspace settings',
      workspaceSearch: 'Search cards',
      board: 'Board',
      card: 'Card details',
      inviteAccept: 'Workspace invitation',
      myInvitations: 'My invitations',
    },
  },
  notFound: {
    title: 'Page not found',
    description: 'The page does not exist or you do not have access to it.',
  },
};
