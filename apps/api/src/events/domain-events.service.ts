import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { MutationContext } from '../common/decorators/mutation-context';
import type { BaseDomainEvent, DomainEventName, DomainEventPayloads } from './domain-events';

/** Builds the common event fields from the request context and the resolved access scope. */
export function baseEvent(
  ctx: Pick<MutationContext, 'actorId' | 'clientMutationId'> | null,
  scope: { workspaceId: string; boardId: string | null },
): BaseDomainEvent {
  return {
    eventId: randomUUID(),
    actorId: ctx?.actorId ?? null,
    clientMutationId: ctx?.clientMutationId ?? null,
    workspaceId: scope.workspaceId,
    boardId: scope.boardId,
    occurredAt: new Date().toISOString(),
  };
}

/**
 * Typed wrapper around EventEmitter2. Call `emit` only AFTER `$transaction` resolved.
 * Listeners: `@OnEvent(DOMAIN_EVENTS.CARD_MOVED, { async: true, promisify: true })`, wrap the body in
 * try/catch and log - a listener error must never break the HTTP response.
 */
@Injectable()
export class DomainEvents {
  constructor(private readonly emitter: EventEmitter2) {}

  emit<K extends DomainEventName>(name: K, payload: DomainEventPayloads[K]): void {
    this.emitter.emit(name, payload);
  }

  /** Like `emit`, but resolves once every (promisified) listener finished. For schedulers and tests. */
  emitAsync<K extends DomainEventName>(
    name: K,
    payload: DomainEventPayloads[K],
  ): Promise<unknown[]> {
    return this.emitter.emitAsync(name, payload);
  }
}
