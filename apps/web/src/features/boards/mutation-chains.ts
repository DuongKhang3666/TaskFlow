/**
 * Bookkeeping for optimistic board mutations, per entity (list / card / board id). React-free.
 *
 * 1. Ordering: requests that touch the same entities (the moved card, its target list, its new
 *    "after" card…) are sent one after another, so the server applies them in the order the user
 *    made them: two quick drags never race into a spurious `409 POSITION_CONFLICT`.
 * 2. Pending creates (ADR-08): a list/card created with a client id can be renamed, moved or
 *    deleted before the server answers. Follow-up requests wait for that create; if it failed they
 *    reject with `CreateFailedError` (no toast: the create already showed one).
 * 3. Chains: while several mutations of one entity are in flight, only the LATEST may roll the
 *    entity back or write the server value; otherwise an older answer would undo a newer
 *    optimistic change (flicker). If an older one failed, the board is re-synced from the server
 *    once the whole chain has settled.
 */

export class CreateFailedError extends Error {
  constructor() {
    super('The entity this request depends on could not be created');
    this.name = 'CreateFailedError';
  }
}

export function isCreateFailedError(error: unknown): error is CreateFailedError {
  return error instanceof CreateFailedError;
}

const noop = () => undefined;

// --- pending creates ----------------------------------------------------------------------------

const pendingCreates = new Map<string, Promise<void>>();
/**
 * Ids whose create failed (client uuids, never reused). Kept long enough for every follow-up that
 * was queued behind the create to see it, then pruned.
 */
const failedCreates = new Set<string>();
const FAILED_CREATE_TTL_MS = 60_000;

/** True when `id` was created by this tab and the server rejected that create. */
export function hasCreateFailed(id: string): boolean {
  return failedCreates.has(id);
}

/** Registers the create request of `id`; returns `request` unchanged. */
export function trackCreate<T>(id: string, request: Promise<T>): Promise<T> {
  const settled = request.then(noop, () => {
    failedCreates.add(id);
    setTimeout(() => failedCreates.delete(id), FAILED_CREATE_TTL_MS);
    throw new CreateFailedError();
  });
  settled.catch(noop); // observed by waiters only; never an unhandled rejection
  pendingCreates.set(id, settled);
  const cleanup = () => {
    if (pendingCreates.get(id) === settled) {
      pendingCreates.delete(id);
    }
  };
  settled.then(cleanup, cleanup);
  return request;
}

/** Resolves once every listed entity exists on the server; rejects if one of their creates failed. */
export async function waitForCreated(ids: ReadonlyArray<string | null | undefined>): Promise<void> {
  const present = ids.filter((id): id is string => typeof id === 'string');
  if (present.some((id) => failedCreates.has(id))) {
    throw new CreateFailedError();
  }
  await Promise.all(present.map((id) => pendingCreates.get(id)));
}

// --- per-entity request queue -------------------------------------------------------------------

const queues = new Map<string, Promise<void>>();

/**
 * Runs `send` after every earlier request of `entityId` AND of each `dependsOn` entity settled,
 * and once every `dependsOn` entity has been created. The request then becomes the new tail of all
 * those queues, so a later request on any of them waits for it too. Tails are read at call time,
 * so waits always point to older requests (no cycles). For an entity's own create request, do
 * not list the entity in `dependsOn`.
 */
export function enqueue<T>(
  entityId: string,
  dependsOn: ReadonlyArray<string | null | undefined>,
  send: () => Promise<T>,
): Promise<T> {
  const deps = dependsOn.filter((id): id is string => typeof id === 'string');
  const involved = [...new Set([entityId, ...deps])];
  const previous = Promise.all(involved.map((id) => queues.get(id)));
  const run = previous.then(() => waitForCreated(deps)).then(send);
  const tail = run.then(noop, noop);
  for (const id of involved) {
    queues.set(id, tail);
  }
  void tail.then(() => {
    for (const id of involved) {
      if (queues.get(id) === tail) {
        queues.delete(id);
      }
    }
  });
  return run;
}

// --- chains -------------------------------------------------------------------------------------

interface Chain {
  latest: string;
  inFlight: number;
  /** An older mutation of the chain failed while a newer one was running. */
  dirty: boolean;
}

const chains = new Map<string, Chain>();

/**
 * True while this tab has an optimistic mutation of `entityId` in flight. The realtime sync then
 * leaves the entity alone (a foreign event would overwrite the optimistic value and the answer
 * would move it again: flicker) and refetches the board once the mutations settled (spec 5.6).
 */
export function isEntityInFlight(entityId: string): boolean {
  return chains.has(entityId);
}

/** Call in `onMutate`. */
export function beginMutation(entityId: string, mutationId: string): void {
  const chain = chains.get(entityId);
  if (chain) {
    chain.latest = mutationId;
    chain.inFlight += 1;
  } else {
    chains.set(entityId, { latest: mutationId, inFlight: 1, dirty: false });
  }
}

export interface MutationOutcome {
  /** This was the newest mutation of the entity: it may roll back / write the server value. */
  isLatest: boolean;
  /** The chain is over and an older member failed: refetch the board. */
  needsResync: boolean;
}

/** Call exactly once, in `onSuccess` or `onError`. */
export function endMutation(
  entityId: string,
  mutationId: string,
  failed: boolean,
): MutationOutcome {
  const chain = chains.get(entityId);
  if (!chain) {
    return { isLatest: true, needsResync: false };
  }
  const isLatest = chain.latest === mutationId;
  if (failed && !isLatest) {
    chain.dirty = true;
  }
  chain.inFlight -= 1;
  if (chain.inFlight > 0) {
    return { isLatest, needsResync: false };
  }
  chains.delete(entityId);
  return { isLatest, needsResync: chain.dirty };
}
