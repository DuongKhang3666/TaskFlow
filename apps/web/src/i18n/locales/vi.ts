/**
 * Source of truth for translation keys (ADR-21). `en.ts` must have exactly the same keys:
 * a missing or extra key is a TypeScript error. Namespaces per feature; each agent edits only its own.
 */
export const vi = {
  common: {
    appName: 'TaskFlow',
    loading: 'Đang tải…',
    retry: 'Thử lại',
    backHome: 'Về trang chủ',
    language: 'Ngôn ngữ',
    languages: { vi: 'Tiếng Việt', en: 'English' },
  },
  placeholder: {
    comingSoon: 'Trang này đang được xây dựng.',
    pages: {
      login: 'Đăng nhập',
      register: 'Đăng ký',
      oauthCallback: 'Đang hoàn tất đăng nhập',
      workspaces: 'Workspace của bạn',
      workspaceBoards: 'Board trong workspace',
      workspaceSettings: 'Cài đặt workspace',
      workspaceSearch: 'Tìm kiếm card',
      board: 'Board',
      card: 'Chi tiết card',
      inviteAccept: 'Lời mời tham gia workspace',
      myInvitations: 'Lời mời của tôi',
    },
  },
  notFound: {
    title: 'Không tìm thấy trang',
    description: 'Trang không tồn tại hoặc bạn không có quyền truy cập.',
  },
} as const;
