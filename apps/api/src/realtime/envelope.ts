import type { SocketEnvelope } from '@taskflow/shared';
import type { BaseDomainEvent, GlobalDomainEvent } from '../events/domain-events';

/**
 * Wraps `data` in the envelope of spec 9.3. `eventId`, `actorId`, `clientMutationId` (passed
 * through untouched so the originating tab can drop its own echo, ADR-11) and `occurredAt` come
 * from the domain event.
 */
export function toEnvelope<T>(
  event: BaseDomainEvent | GlobalDomainEvent,
  data: T,
  boardId: string | null = event.boardId,
): SocketEnvelope<T> {
  return {
    eventId: event.eventId,
    actorId: event.actorId,
    clientMutationId: event.clientMutationId,
    boardId,
    occurredAt: event.occurredAt,
    data,
  };
}
