import { applyDecorators } from '@nestjs/common';
import { ApiBearerAuth, ApiResponse } from '@nestjs/swagger';
import {
  activityDtoSchema,
  appConfigDtoSchema,
  attachmentDtoSchema,
  authResponseSchema,
  boardDetailDtoSchema,
  boardDtoSchema,
  cardDetailDtoSchema,
  cardSummaryDtoSchema,
  commentDtoSchema,
  createInvitationResponseSchema,
  ERROR_HTTP_STATUS,
  ErrorCode,
  healthDownDtoSchema,
  healthOkDtoSchema,
  invitationDtoSchema,
  invitationPreviewDtoSchema,
  labelDtoSchema,
  listDtoSchema,
  memberDtoSchema,
  myInvitationDtoSchema,
  notificationDtoSchema,
  paginatedSchema,
  readAllResponseSchema,
  searchCardResultDtoSchema,
  unreadCountDtoSchema,
  userDtoSchema,
  workspaceDtoSchema,
} from '@taskflow/shared';
import { z } from 'zod';

/**
 * Swagger helpers (WP 3.1). Response schemas are generated from the shared zod DTO schemas with
 * `z.toJSONSchema` (the request side lives in `common/decorators/zod-body.ts`), so the OpenAPI
 * document cannot drift from the contract and no DTO classes are duplicated.
 */

type JsonSchema = Record<string, unknown>;

/** JSON Schema of the response side of a zod schema. */
export function toResponseJsonSchema(schema: z.ZodType): JsonSchema {
  const json = z.toJSONSchema(schema, { io: 'output', unrepresentable: 'any' }) as JsonSchema;
  delete json.$schema;
  return json;
}

/** Response schemas of the shared DTOs, referenced by the controllers (`@ApiOk(R.board)`). */
export const R = {
  appConfig: appConfigDtoSchema,
  health: healthOkDtoSchema,
  healthDown: healthDownDtoSchema,
  auth: authResponseSchema,
  user: userDtoSchema,
  workspace: workspaceDtoSchema,
  workspaces: z.array(workspaceDtoSchema),
  member: memberDtoSchema,
  members: z.array(memberDtoSchema),
  invitation: invitationDtoSchema,
  invitations: z.array(invitationDtoSchema),
  createdInvitation: createInvitationResponseSchema,
  myInvitations: z.array(myInvitationDtoSchema),
  invitationPreview: invitationPreviewDtoSchema,
  board: boardDtoSchema,
  boards: z.array(boardDtoSchema),
  boardDetail: boardDetailDtoSchema,
  list: listDtoSchema,
  card: cardSummaryDtoSchema,
  cardDetail: cardDetailDtoSchema,
  label: labelDtoSchema,
  attachment: attachmentDtoSchema,
  comment: commentDtoSchema,
  comments: paginatedSchema(commentDtoSchema),
  activities: paginatedSchema(activityDtoSchema),
  notification: notificationDtoSchema,
  notifications: paginatedSchema(notificationDtoSchema),
  unreadCount: unreadCountDtoSchema,
  readAll: readAllResponseSchema,
  searchResults: paginatedSchema(searchCardResultDtoSchema),
} as const;

const JSON_MEDIA = 'application/json';

/** Documents the success response; the status defaults to 200 (pass 201 for creations). */
export function ApiOk(schema: z.ZodType, status = 200, description = 'Success'): MethodDecorator {
  return ApiResponse({
    status,
    description,
    content: { [JSON_MEDIA]: { schema: toResponseJsonSchema(schema) } },
  });
}

/** Documents an empty success response (204 by default). */
export function ApiEmpty(status = 204, description = 'Success, no content'): MethodDecorator {
  return ApiResponse({ status, description });
}

const SAMPLE_MESSAGES: Partial<Record<ErrorCode, string>> = {
  VALIDATION_ERROR: 'Invalid request',
  UNAUTHORIZED: 'Missing or invalid access token',
  FORBIDDEN: 'You are not allowed to do this',
  NOT_FOUND: 'Resource not found',
  RATE_LIMITED: 'Too many requests',
};

function errorExample(code: ErrorCode): { summary: string; value: object } {
  const status = ERROR_HTTP_STATUS[code];
  return {
    summary: code,
    value: {
      error: {
        code,
        message: SAMPLE_MESSAGES[code] ?? code.toLowerCase().replaceAll('_', ' '),
        details:
          code === ErrorCode.VALIDATION_ERROR
            ? [{ path: 'title', message: 'Too small: expected string to have >=1 characters' }]
            : null,
        requestId: status >= 500 ? 'req_5f3c1a9e' : 'req_8d2b7c40',
      },
    },
  };
}

const ERROR_ENVELOPE = toResponseJsonSchema(
  z.object({
    error: z.object({
      code: z.string(),
      message: z.string(),
      details: z.array(z.object({ path: z.string(), message: z.string() })).nullable(),
      requestId: z.string(),
    }),
  }),
);

/**
 * Documents error responses as `{ error: { code, message, details, requestId } }` (spec 10.3).
 * Codes are grouped by their HTTP status, one named example per code:
 * `@ApiErrors(ErrorCode.NOT_FOUND, ErrorCode.POSITION_CONFLICT)`.
 */
export function ApiErrors(...codes: ErrorCode[]): MethodDecorator & ClassDecorator {
  const byStatus = new Map<number, ErrorCode[]>();
  for (const code of codes) {
    const status = ERROR_HTTP_STATUS[code];
    byStatus.set(status, [...(byStatus.get(status) ?? []), code]);
  }
  return applyDecorators(
    ...[...byStatus.entries()].map(([status, group]) =>
      ApiResponse({
        status,
        description: group.join(' | '),
        content: {
          [JSON_MEDIA]: {
            schema: ERROR_ENVELOPE,
            examples: Object.fromEntries(group.map((code) => [code, errorExample(code)])),
          },
        },
      }),
    ),
  );
}

/**
 * Class decorator for authenticated controllers: `bearerAuth` plus the errors every protected
 * route can return (400 validation, 401 missing/invalid token, 429 rate limit).
 */
export function ApiSecured(): ClassDecorator {
  return applyDecorators(
    ApiBearerAuth(),
    ApiErrors(ErrorCode.VALIDATION_ERROR, ErrorCode.UNAUTHORIZED, ErrorCode.RATE_LIMITED),
  );
}
