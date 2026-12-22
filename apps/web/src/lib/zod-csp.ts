import { config } from 'zod';

/**
 * zod probes `new Function` when it builds a schema. The production CSP forbids it (no
 * `unsafe-eval`), and the browser reports the attempt as an error in the console.
 * Imported first in `main.tsx`, before any schema exists.
 */
config({ jitless: true });
