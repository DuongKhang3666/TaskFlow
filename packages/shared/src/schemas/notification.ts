import { type z } from 'zod';
import { paginationQuerySchema, queryBooleanSchema } from './common.js';

export const notificationsQuerySchema = paginationQuerySchema.extend({
  unreadOnly: queryBooleanSchema.default(false),
});
export type NotificationsQuery = z.infer<typeof notificationsQuerySchema>;
