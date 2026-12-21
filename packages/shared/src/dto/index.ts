/**
 * Response DTOs (spec 8.2). Each DTO is a zod schema (used for Swagger docs and tests) and the
 * TypeScript type is inferred from it. Dates are ISO 8601 strings with `Z`.
 */
import { z } from 'zod';
import {
  ACTIVITY_TYPES,
  ATTACHMENT_RESOURCE_TYPES,
  BOARD_COLORS,
  INVITABLE_ROLES,
  INVITATION_STATUSES,
  LABEL_COLORS,
  LIST_COLORS,
  LOCALES,
  NOTIFICATION_TYPES,
  ROLES,
  type LabelColor,
} from '../constants.js';
import { ERROR_CODES } from '../errors.js';

const isoDate = z.iso.datetime();
const id = z.uuid();
const role = z.enum(ROLES);
const invitableRole = z.enum(INVITABLE_ROLES);

export const userSummarySchema = z.object({
  id,
  name: z.string(),
  avatarUrl: z.string().nullable(),
});
export type UserSummary = z.infer<typeof userSummarySchema>;

export const userDtoSchema = z.object({
  id,
  email: z.string(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
  locale: z.enum(LOCALES),
  hasPassword: z.boolean(),
  googleLinked: z.boolean(),
  /** Opt-out of notification e-mails (invitations are always sent). */
  emailNotifications: z.boolean(),
  createdAt: isoDate,
});
export type UserDto = z.infer<typeof userDtoSchema>;

export const authResponseSchema = z.object({ accessToken: z.string(), user: userDtoSchema });
export type AuthResponse = z.infer<typeof authResponseSchema>;

export const workspaceDtoSchema = z.object({
  id,
  name: z.string(),
  description: z.string().nullable(),
  myRole: role,
  memberCount: z.number().int(),
  createdAt: isoDate,
  updatedAt: isoDate,
});
export type WorkspaceDto = z.infer<typeof workspaceDtoSchema>;

export const memberDtoSchema = z.object({
  user: userSummarySchema.extend({ email: z.string() }),
  role,
  joinedAt: isoDate,
});
export type MemberDto = z.infer<typeof memberDtoSchema>;

export const invitationDtoSchema = z.object({
  id,
  workspaceId: id,
  email: z.string(),
  role: invitableRole,
  status: z.enum(INVITATION_STATUSES),
  expiresAt: isoDate,
  createdAt: isoDate,
  invitedBy: userSummarySchema.nullable(),
});
export type InvitationDto = z.infer<typeof invitationDtoSchema>;

const workspaceRefSchema = z.object({ id, name: z.string() });

export const myInvitationDtoSchema = invitationDtoSchema.extend({ workspace: workspaceRefSchema });
export type MyInvitationDto = z.infer<typeof myInvitationDtoSchema>;

export const invitationPreviewDtoSchema = z.object({
  id,
  workspace: workspaceRefSchema,
  invitedBy: userSummarySchema.nullable(),
  emailMasked: z.string(),
  emailMatches: z.boolean(),
  role: invitableRole,
  status: z.enum(INVITATION_STATUSES),
  expiresAt: isoDate,
});
export type InvitationPreviewDto = z.infer<typeof invitationPreviewDtoSchema>;

export const createInvitationResponseSchema = z.object({
  invitation: invitationDtoSchema,
  inviteUrl: z.string(),
});
export type CreateInvitationResponse = z.infer<typeof createInvitationResponseSchema>;

export const boardDtoSchema = z.object({
  id,
  workspaceId: id,
  title: z.string(),
  color: z.enum(BOARD_COLORS),
  createdById: id.nullable(),
  createdAt: isoDate,
  updatedAt: isoDate,
});
export type BoardDto = z.infer<typeof boardDtoSchema>;

export const boardMemberDtoSchema = z.object({
  userId: id,
  name: z.string(),
  avatarUrl: z.string().nullable(),
  role,
});
export type BoardMemberDto = z.infer<typeof boardMemberDtoSchema>;

export const listDtoSchema = z.object({
  id,
  boardId: id,
  title: z.string(),
  color: z.enum(LIST_COLORS),
  position: z.string(),
  createdAt: isoDate,
  updatedAt: isoDate,
});
export type ListDto = z.infer<typeof listDtoSchema>;

export const cardSummaryDtoSchema = z.object({
  id,
  boardId: id,
  listId: id,
  title: z.string(),
  position: z.string(),
  dueAt: isoDate.nullable(),
  completedAt: isoDate.nullable(),
  assigneeIds: z.array(id),
  labelIds: z.array(id),
  commentCount: z.number().int(),
  attachmentCount: z.number().int(),
  checklistTotal: z.number().int(),
  checklistDone: z.number().int(),
  hasDescription: z.boolean(),
  createdById: id.nullable(),
  createdAt: isoDate,
  updatedAt: isoDate,
});
export type CardSummaryDto = z.infer<typeof cardSummaryDtoSchema>;

export const labelDtoSchema = z.object({
  id,
  boardId: id,
  name: z.string(),
  color: z.enum(LABEL_COLORS),
});
export type LabelDto = z.infer<typeof labelDtoSchema>;

export const attachmentDtoSchema = z.object({
  id,
  cardId: id,
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int(),
  url: z.string(),
  /** Images only: Cloudinary `c_fill,w_320,h_180` transformation; `null` otherwise. */
  thumbnailUrl: z.string().nullable(),
  resourceType: z.enum(ATTACHMENT_RESOURCE_TYPES),
  uploadedBy: userSummarySchema.nullable(),
  createdAt: isoDate,
});
export type AttachmentDto = z.infer<typeof attachmentDtoSchema>;

export const checklistItemDtoSchema = z.object({
  id,
  cardId: id,
  title: z.string(),
  done: z.boolean(),
  position: z.string(),
  createdAt: isoDate,
  updatedAt: isoDate,
});
export type ChecklistItemDto = z.infer<typeof checklistItemDtoSchema>;

export const cardDetailDtoSchema = cardSummaryDtoSchema.extend({
  description: z.string().nullable(),
  attachments: z.array(attachmentDtoSchema),
  /** Ordered by `position`, then `id`. */
  checklist: z.array(checklistItemDtoSchema),
});
export type CardDetailDto = z.infer<typeof cardDetailDtoSchema>;

export const boardDetailDtoSchema = z.object({
  board: boardDtoSchema,
  myRole: role,
  lists: z.array(listDtoSchema),
  cards: z.array(cardSummaryDtoSchema),
  labels: z.array(labelDtoSchema),
  members: z.array(boardMemberDtoSchema),
});
export type BoardDetailDto = z.infer<typeof boardDetailDtoSchema>;

export const commentDtoSchema = z.object({
  id,
  cardId: id,
  author: userSummarySchema,
  body: z.string(),
  /** Mentioned members; the body holds `@<name>` as plain text. */
  mentions: z.array(userSummarySchema),
  createdAt: isoDate,
  updatedAt: isoDate,
});
export type CommentDto = z.infer<typeof commentDtoSchema>;

/** Display snapshot stored in `notifications.data` (spec 5.7); the client renders the sentence. */
export interface NotificationDataByType {
  CARD_ASSIGNED: { cardTitle: string; boardTitle: string };
  COMMENT_ADDED: {
    cardTitle: string;
    boardTitle: string;
    commentId: string;
    commentExcerpt: string;
  };
  WORKSPACE_INVITED: {
    workspaceName: string;
    invitationId: string;
    role: (typeof INVITABLE_ROLES)[number];
    inviterName: string | null;
  };
  CARD_DUE_SOON: { cardTitle: string; boardTitle: string; dueAt: string };
  MENTIONED: {
    cardTitle: string;
    boardTitle: string;
    commentId: string;
    commentExcerpt: string;
  };
}

export const notificationDtoSchema = z.object({
  id,
  type: z.enum(NOTIFICATION_TYPES),
  actor: userSummarySchema.nullable(),
  workspaceId: id.nullable(),
  boardId: id.nullable(),
  cardId: id.nullable(),
  data: z.record(z.string(), z.unknown()),
  readAt: isoDate.nullable(),
  createdAt: isoDate,
});
export type NotificationDto = z.infer<typeof notificationDtoSchema>;

export const unreadCountDtoSchema = z.object({ count: z.number().int() });
export type UnreadCountDto = z.infer<typeof unreadCountDtoSchema>;

export const readAllResponseSchema = z.object({ updated: z.number().int() });
export type ReadAllResponse = z.infer<typeof readAllResponseSchema>;

export const searchCardResultDtoSchema = z.object({
  card: cardSummaryDtoSchema,
  board: z.object({ id, title: z.string() }),
  list: z.object({ id, title: z.string() }),
});
export type SearchCardResultDto = z.infer<typeof searchCardResultDtoSchema>;

/**
 * Snapshot stored in `activities.data` per type (spec 7.2, ADR-24): only ids and display values
 * (titles, names), never rendered text. The client builds the sentence from `type` + `data` in
 * the current language, so the row stays readable after renames and deletes.
 *
 * Type aliases (not interfaces) so every shape is assignable to Prisma's JSON input type.
 */
export type ActivityDataByType = {
  CARD_CREATED: { cardTitle: string; listId: string; listTitle: string };
  CARD_RENAMED: { cardTitle: string; from: string; to: string };
  CARD_MOVED: {
    cardTitle: string;
    fromListId: string;
    fromListTitle: string;
    toListId: string;
    toListTitle: string;
  };
  /** `cardId` of the row is null (the card is gone); `cardTitle` keeps the history readable. */
  CARD_DELETED: { cardTitle: string };
  /** ISO dates, `null` = no due date. */
  CARD_DUE_CHANGED: { cardTitle: string; from: string | null; to: string | null };
  CARD_COMPLETED: { cardTitle: string };
  CARD_REOPENED: { cardTitle: string };
  CARD_ASSIGNEE_ADDED: { cardTitle: string; assigneeId: string; assigneeName: string };
  CARD_ASSIGNEE_REMOVED: { cardTitle: string; assigneeId: string; assigneeName: string };
  CARD_LABEL_ADDED: {
    cardTitle: string;
    labelId: string;
    labelName: string;
    labelColor: LabelColor;
  };
  CARD_LABEL_REMOVED: {
    cardTitle: string;
    labelId: string;
    labelName: string;
    labelColor: LabelColor;
  };
  COMMENT_ADDED: { cardTitle: string; commentId: string };
  ATTACHMENT_ADDED: { cardTitle: string; attachmentId: string; fileName: string };
  LIST_CREATED: { listId: string; listTitle: string };
  LIST_RENAMED: { listId: string; listTitle: string; from: string; to: string };
  LIST_DELETED: { listId: string; listTitle: string; cardCount: number };
  BOARD_RENAMED: { from: string; to: string };
};

/** Bonus (phase 3). */
export const activityDtoSchema = z.object({
  id,
  type: z.enum(ACTIVITY_TYPES),
  actor: userSummarySchema.nullable(),
  boardId: id,
  cardId: id.nullable(),
  data: z.record(z.string(), z.unknown()),
  createdAt: isoDate,
});
export type ActivityDto = z.infer<typeof activityDtoSchema>;

export const appConfigDtoSchema = z.object({
  googleOAuthEnabled: z.boolean(),
  attachmentsEnabled: z.boolean(),
  demoMode: z.boolean(),
  mailEnabled: z.boolean(),
  uploadMaxBytes: z.number().int(),
  allowedMimeTypes: z.array(z.string()),
  locales: z.array(z.enum(LOCALES)),
});
export type AppConfigDto = z.infer<typeof appConfigDtoSchema>;

export const healthOkDtoSchema = z.object({
  status: z.literal('ok'),
  db: z.literal('ok'),
  version: z.string(),
});
export const healthDownDtoSchema = z.object({ status: z.literal('error'), db: z.literal('down') });
export type HealthOkDto = z.infer<typeof healthOkDtoSchema>;
export type HealthDownDto = z.infer<typeof healthDownDtoSchema>;
export type HealthDto = HealthOkDto | HealthDownDto;

export function paginatedSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}
export interface Paginated<T> {
  items: T[];
  nextCursor: string | null;
}

export const apiErrorBodySchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES as [string, ...string[]]),
    message: z.string(),
    details: z.array(z.object({ path: z.string(), message: z.string() })).nullable(),
    requestId: z.string(),
  }),
});
