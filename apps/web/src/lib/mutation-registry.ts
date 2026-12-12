import { MUTATION_ECHO_TTL_MS } from '@taskflow/shared';

/**
 * Client mutation ids sent as `X-Client-Mutation-Id` by THIS tab (spec 5.5, ADR-11).
 * Socket events carrying one of them are our own echo and are ignored. Entries expire after 30 s.
 */
const pending = new Map<string, ReturnType<typeof setTimeout>>();

export function createMutationId(): string {
  const id = crypto.randomUUID();
  pending.set(
    id,
    setTimeout(() => pending.delete(id), MUTATION_ECHO_TTL_MS),
  );
  return id;
}

export function isOwnMutation(id: string | null | undefined): boolean {
  return id !== null && id !== undefined && pending.has(id);
}

export function clearMutations(): void {
  pending.forEach((timer) => clearTimeout(timer));
  pending.clear();
}
