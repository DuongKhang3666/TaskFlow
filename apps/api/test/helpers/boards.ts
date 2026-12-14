import {
  type BoardDetailDto,
  boardDetailDtoSchema,
  type BoardDto,
  boardDtoSchema,
  type CardSummaryDto,
  cardSummaryDtoSchema,
  type LabelColor,
  type LabelDto,
  labelDtoSchema,
  type ListDto,
  listDtoSchema,
} from '@taskflow/shared';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { TestApp } from './app';

/** `POST /workspaces/:workspaceId/boards` through the API. */
export async function apiCreateBoard(
  t: TestApp,
  token: string,
  workspaceId: string,
  input: { title?: string; color?: string } = {},
): Promise<BoardDto> {
  const res = await t
    .post(`/workspaces/${workspaceId}/boards`, { title: 'Board', ...input }, { token })
    .expect(201);
  return boardDtoSchema.parse(res.body);
}

/** `POST /boards/:boardId/lists` through the API. */
export async function apiCreateList(
  t: TestApp,
  token: string,
  boardId: string,
  input: { id?: string; title?: string } = {},
): Promise<ListDto> {
  const res = await t
    .post(`/boards/${boardId}/lists`, { title: 'List', ...input }, { token })
    .expect(201);
  return listDtoSchema.parse(res.body);
}

/** `POST /lists/:listId/cards` through the API. */
export async function apiCreateCard(
  t: TestApp,
  token: string,
  listId: string,
  input: { id?: string; title?: string } = {},
): Promise<CardSummaryDto> {
  const res = await t
    .post(`/lists/${listId}/cards`, { title: 'Card', ...input }, { token })
    .expect(201);
  return cardSummaryDtoSchema.parse(res.body);
}

/** `GET /boards/:boardId`, parsed with the shared response schema. */
export async function apiGetBoard(
  t: TestApp,
  token: string,
  boardId: string,
): Promise<BoardDetailDto> {
  const res = await t.get(`/boards/${boardId}`, { token }).expect(200);
  return boardDetailDtoSchema.parse(res.body);
}

/** Records every domain event emitted through the real EventEmitter2 (names only matter here). */
export interface EventSpy {
  /**
   * Names of the emitted events, in order. Derived events (`activity.created`,
   * `notification.created`) are left out unless `{ includeDerived: true }` is passed, so tests
   * about one feature keep asserting only that feature's events.
   */
  names(options?: { includeDerived?: boolean }): string[];
  /** Payloads of one event name. */
  payloads(name: string): unknown[];
  clear(): void;
  restore(): void;
}

/** Domain events produced as a side effect of other events by the activity/notification listeners. */
const DERIVED_DOMAIN_EVENTS = new Set(['activity.created', 'notification.created']);

export function spyOnDomainEvents(t: TestApp): EventSpy {
  const emitter = t.app.get(EventEmitter2);
  const original = emitter.emit.bind(emitter);
  const seen: { name: string; payload: unknown }[] = [];
  const spy = jest.spyOn(emitter, 'emit').mockImplementation(((
    name: string,
    ...args: unknown[]
  ) => {
    seen.push({ name, payload: args[0] });
    return original(name, ...args);
  }) as typeof emitter.emit);
  return {
    names: (options) =>
      seen
        .map((event) => event.name)
        .filter((name) => options?.includeDerived === true || !DERIVED_DOMAIN_EVENTS.has(name)),
    payloads: (name) => seen.filter((event) => event.name === name).map((event) => event.payload),
    clear: () => {
      seen.length = 0;
    },
    restore: () => spy.mockRestore(),
  };
}

/** `POST /boards/:boardId/labels` through the API. */
export async function apiCreateLabel(
  t: TestApp,
  token: string,
  boardId: string,
  input: { name?: string; color?: LabelColor } = {},
): Promise<LabelDto> {
  const res = await t
    .post(`/boards/${boardId}/labels`, { name: 'Label', color: 'RED', ...input }, { token })
    .expect(201);
  return labelDtoSchema.parse(res.body);
}
