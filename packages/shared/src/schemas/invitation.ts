import { z } from 'zod';
import { INVITABLE_ROLES, LIMITS } from '../constants.js';
import { emailSchema } from './common.js';

export const createInvitationSchema = z.object({
  email: emailSchema,
  role: z.enum(INVITABLE_ROLES),
});
export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

/** Invitation token from `/invite/:token` (32 random bytes, base64url). */
export const invitationTokenParamSchema = z.object({
  token: z
    .string()
    .min(16)
    .max(LIMITS.invitationTokenMax)
    .regex(/^[A-Za-z0-9_-]+$/),
});
export type InvitationTokenParam = z.infer<typeof invitationTokenParamSchema>;
