import { z } from 'zod';
import { localeSchema, userNameSchema } from './auth.js';

export const updateMeSchema = z.object({
  name: userNameSchema.optional(),
  locale: localeSchema.optional(),
  emailNotifications: z.boolean().optional(),
});
export type UpdateMeInput = z.infer<typeof updateMeSchema>;
