import { z } from 'zod';

/** Build-time variables (spec 12.1). Feature flags come from `GET /config` at runtime (ADR-22). */
const envSchema = z.object({
  VITE_API_BASE_URL: z.string().default('/api/v1'),
  VITE_SOCKET_URL: z.string().default(''),
});

export const env = envSchema.parse(import.meta.env);
