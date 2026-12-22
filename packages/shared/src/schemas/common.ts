import { z } from 'zod';
import { LIMITS, PAGINATION } from '../constants.js';

/** Every id is a UUID (spec 0), lower-cased like the ids PostgreSQL returns. */
export const uuidSchema = z.uuid().toLowerCase();

/** Trimmed, non-empty single-line title. */
export function titleSchema(max: number) {
  return z.string().trim().min(1).max(max);
}

/** Trimmed optional text where an empty string means "no value" (null). */
export function optionalTextSchema(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value === null || value === '' ? null : value));
}

/** Lowercased, trimmed e-mail address (spec 10.5). */
export const emailSchema = z.string().trim().toLowerCase().max(LIMITS.email).pipe(z.email());

/** Query-string boolean: only the literal strings `true` / `false`. */
export const queryBooleanSchema = z.enum(['true', 'false']).transform((value) => value === 'true');

/** Opaque cursor (base64url of `<ISO date>|<uuid>`), decoded by the API. */
export const cursorSchema = z
  .string()
  .min(1)
  .max(LIMITS.cursorMax)
  .regex(/^[A-Za-z0-9_-]+$/);

export const paginationQuerySchema = z.object({
  cursor: cursorSchema.optional(),
  limit: z.coerce.number().int().min(1).max(PAGINATION.maxLimit).default(PAGINATION.defaultLimit),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

/** Builds a `{ [name]: uuid }` schema for route params, e.g. `idParamSchema('cardId')`. */
export function idParamSchema<const K extends string>(name: K) {
  return z.object({ [name]: uuidSchema } as { [P in K]: typeof uuidSchema });
}

export const workspaceIdParamSchema = idParamSchema('workspaceId');
export const boardIdParamSchema = idParamSchema('boardId');
export const listIdParamSchema = idParamSchema('listId');
export const cardIdParamSchema = idParamSchema('cardId');
export const checklistItemIdParamSchema = idParamSchema('itemId');
export const labelIdParamSchema = idParamSchema('labelId');
export const commentIdParamSchema = idParamSchema('commentId');
export const attachmentIdParamSchema = idParamSchema('attachmentId');
export const invitationIdParamSchema = idParamSchema('invitationId');
export const notificationIdParamSchema = idParamSchema('notificationId');
export const userIdParamSchema = idParamSchema('userId');

export const workspaceMemberParamSchema = z.object({ workspaceId: uuidSchema, userId: uuidSchema });
export const workspaceInvitationParamSchema = z.object({
  workspaceId: uuidSchema,
  invitationId: uuidSchema,
});
export const cardAssigneeParamSchema = z.object({ cardId: uuidSchema, userId: uuidSchema });
export const cardLabelParamSchema = z.object({ cardId: uuidSchema, labelId: uuidSchema });

export type WorkspaceIdParam = z.infer<typeof workspaceIdParamSchema>;
export type BoardIdParam = z.infer<typeof boardIdParamSchema>;
export type ListIdParam = z.infer<typeof listIdParamSchema>;
export type CardIdParam = z.infer<typeof cardIdParamSchema>;
export type ChecklistItemIdParam = z.infer<typeof checklistItemIdParamSchema>;
export type LabelIdParam = z.infer<typeof labelIdParamSchema>;
export type CommentIdParam = z.infer<typeof commentIdParamSchema>;
export type AttachmentIdParam = z.infer<typeof attachmentIdParamSchema>;
export type InvitationIdParam = z.infer<typeof invitationIdParamSchema>;
export type NotificationIdParam = z.infer<typeof notificationIdParamSchema>;
export type UserIdParam = z.infer<typeof userIdParamSchema>;
export type WorkspaceMemberParam = z.infer<typeof workspaceMemberParamSchema>;
export type WorkspaceInvitationParam = z.infer<typeof workspaceInvitationParamSchema>;
export type CardAssigneeParam = z.infer<typeof cardAssigneeParamSchema>;
export type CardLabelParam = z.infer<typeof cardLabelParamSchema>;
