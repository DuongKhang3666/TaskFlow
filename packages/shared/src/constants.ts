/**
 * Enums and limits shared by api and web (spec 7.1, 10.5, US-FILE-01).
 * Enum values are tuples so they can feed `z.enum()` and Prisma-compatible string unions.
 */

export const ROLES = ['OWNER', 'ADMIN', 'MEMBER'] as const;
export type Role = (typeof ROLES)[number];

/** Roles an invitation may grant (never OWNER). */
export const INVITABLE_ROLES = ['ADMIN', 'MEMBER'] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

/** Sort order for member lists: OWNER -> ADMIN -> MEMBER. */
export const ROLE_RANK: Record<Role, number> = { OWNER: 0, ADMIN: 1, MEMBER: 2 };

export const INVITATION_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'DECLINED',
  'REVOKED',
  'EXPIRED',
] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

export const OAUTH_PROVIDERS = ['GOOGLE'] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export const BOARD_COLORS = [
  'BLUE',
  'GREEN',
  'ORANGE',
  'RED',
  'PURPLE',
  'PINK',
  'TEAL',
  'GRAY',
] as const;
export type BoardColor = (typeof BOARD_COLORS)[number];
export const DEFAULT_BOARD_COLOR: BoardColor = 'BLUE';

/** One color per list (v1.1). RED is left out on purpose: red means urgent / overdue / delete. */
export const LIST_COLORS = ['BLUE', 'PURPLE', 'ORANGE', 'PINK', 'GREEN', 'TEAL', 'GRAY'] as const;
export type ListColor = (typeof LIST_COLORS)[number];

/** Colors handed out in turn to new lists; the others are only picked by hand. */
export const LIST_COLOR_CYCLE = [
  'BLUE',
  'PURPLE',
  'ORANGE',
  'PINK',
  'GREEN',
] as const satisfies readonly ListColor[];

/** Default color of a list appended after a list colored `previous` (`null` = first list). */
export function nextListColor(previous: ListColor | null): ListColor {
  const index = (LIST_COLOR_CYCLE as readonly ListColor[]).indexOf(previous ?? 'GREEN');
  return LIST_COLOR_CYCLE[(index + 1) % LIST_COLOR_CYCLE.length] ?? LIST_COLOR_CYCLE[0];
}

export const LABEL_COLORS = [
  'GREEN',
  'YELLOW',
  'ORANGE',
  'RED',
  'PURPLE',
  'BLUE',
  'SKY',
  'GRAY',
] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];

export const NOTIFICATION_TYPES = [
  'CARD_ASSIGNED',
  'COMMENT_ADDED',
  'WORKSPACE_INVITED',
  'CARD_DUE_SOON',
  'MENTIONED',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Bonus (phase 3): activity log types. */
export const ACTIVITY_TYPES = [
  'CARD_CREATED',
  'CARD_RENAMED',
  'CARD_MOVED',
  'CARD_DELETED',
  'CARD_DUE_CHANGED',
  'CARD_COMPLETED',
  'CARD_REOPENED',
  'CARD_ASSIGNEE_ADDED',
  'CARD_ASSIGNEE_REMOVED',
  'CARD_LABEL_ADDED',
  'CARD_LABEL_REMOVED',
  'COMMENT_ADDED',
  'ATTACHMENT_ADDED',
  'LIST_CREATED',
  'LIST_RENAMED',
  'LIST_DELETED',
  'BOARD_RENAMED',
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const LOCALES = ['vi', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'vi';

export const ATTACHMENT_RESOURCE_TYPES = ['image', 'video', 'raw'] as const;
export type AttachmentResourceType = (typeof ATTACHMENT_RESOURCE_TYPES)[number];

/** Due-date filter shared by the search API and the client-side board filter (spec 8.8). */
export const DUE_FILTERS = ['overdue', 'next24h', 'next7d', 'none'] as const;
export type DueFilter = (typeof DUE_FILTERS)[number];

/** String length limits used by zod schemas and by `maxLength` on inputs. */
export const LIMITS = {
  userName: 50,
  email: 254,
  passwordMin: 8,
  passwordMax: 128,
  workspaceName: 60,
  workspaceDescription: 500,
  boardTitle: 80,
  listTitle: 60,
  cardTitle: 200,
  cardDescription: 10_000,
  labelName: 30,
  commentBody: 5_000,
  commentExcerpt: 140,
  /** Distinct members one comment may mention. */
  commentMentions: 20,
  checklistItemTitle: 200,
  checklistItems: 100,
  searchQueryMin: 2,
  searchQueryMax: 100,
  fileName: 255,
  cursorMax: 512,
  invitationTokenMax: 128,
} as const;

export const PAGINATION = {
  defaultLimit: 20,
  maxLimit: 50,
} as const;

export const DEFAULT_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

/** Upload whitelist (US-FILE-01): MIME type -> accepted file extensions (lowercase, with dot). */
export const ATTACHMENT_MIME_EXTENSIONS = {
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/gif': ['.gif'],
  'image/webp': ['.webp'],
  'application/pdf': ['.pdf'],
  'text/plain': ['.txt'],
  'application/zip': ['.zip'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
} as const satisfies Record<string, readonly string[]>;
export type AllowedMimeType = keyof typeof ATTACHMENT_MIME_EXTENSIONS;
export const ALLOWED_MIME_TYPES = Object.keys(ATTACHMENT_MIME_EXTENSIONS) as AllowedMimeType[];

/** Invitation validity (spec 7.2 workspace_invitations). */
export const INVITATION_TTL_DAYS = 7;

/** Custom HTTP headers (spec 0). */
export const HEADERS = {
  clientMutationId: 'X-Client-Mutation-Id',
  requestId: 'X-Request-Id',
  retryAfter: 'Retry-After',
} as const;

/** Client-side TTL of a pending mutation id used to ignore socket echoes (spec 5.5). */
export const MUTATION_ECHO_TTL_MS = 30_000;

/** Prefix of every REST route. */
export const API_PREFIX = '/api/v1';
