import type { CardDetailDto, ChecklistItemDto } from '@taskflow/shared';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '../../lib/query-keys';
import type { AppSocket } from '../../lib/socket';
import { markDeleted } from '../boards/deleted-entities';
import { withChecklist } from '../cards/checklist-cache';
import { startBoardSync } from './board-sync';

const BOARD = 'board-sync';
const time = (minute: number) => `2026-06-01T10:${String(minute).padStart(2, '0')}:00.000Z`;

/** The part of the socket the sync uses; `emit` of the room (join / leave) goes nowhere. */
function fakeSocket() {
  const handlers = new Map<string, Set<(payload: unknown) => void>>();
  const socket = {
    connected: false,
    on: (name: string, handler: (payload: unknown) => void) => {
      handlers.set(name, (handlers.get(name) ?? new Set()).add(handler));
      return socket;
    },
    off: (name: string, handler: (payload: unknown) => void) => {
      handlers.get(name)?.delete(handler);
      return socket;
    },
    emit: () => socket,
    timeout: () => socket,
  };
  return {
    // Only what is above is called with `connected: false`.
    socket: socket as unknown as AppSocket,
    deliver: (name: string, payload: unknown) =>
      handlers.get(name)?.forEach((handler) => handler(payload)),
  };
}

let cardId: string;
let sequence = 0;
let client: QueryClient;
let room: ReturnType<typeof fakeSocket>;
let stop: () => void;

const item = (id: string, minute: number, done = false): ChecklistItemDto => ({
  id: `${cardId}-${id}`,
  cardId,
  title: id,
  done,
  position: `a${id}`,
  createdAt: time(0),
  updatedAt: time(minute),
});

const detailWith = (items: ChecklistItemDto[]): CardDetailDto =>
  withChecklist(
    {
      id: cardId,
      boardId: BOARD,
      listId: 'list',
      title: 'Card',
      position: 'a0',
      dueAt: null,
      completedAt: null,
      assigneeIds: [],
      labelIds: [],
      commentCount: 0,
      attachmentCount: 0,
      checklistTotal: 0,
      checklistDone: 0,
      hasDescription: false,
      createdById: null,
      createdAt: time(0),
      updatedAt: time(0),
      description: null,
      attachments: [],
      checklist: [],
    },
    items,
  );

const checklistChanged = (minute: number, items: ChecklistItemDto[]) =>
  room.deliver('checklist:changed', {
    eventId: `${cardId}-${minute}`,
    actorId: 'someone',
    clientMutationId: null,
    boardId: BOARD,
    occurredAt: time(minute),
    data: { cardId, items },
  });

const titles = () =>
  client.getQueryData<CardDetailDto>(queryKeys.card(cardId))?.checklist.map((entry) => entry.title);

beforeEach(() => {
  sequence += 1;
  cardId = `card-${sequence}`;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  room = fakeSocket();
  stop = startBoardSync({ socket: room.socket, queryClient: client, boardId: BOARD });
});

afterEach(() => {
  stop();
  client.clear();
});

describe('checklist:changed on the open card', () => {
  it('during the first GET of the card: the card is fetched once more', async () => {
    const answers: Array<(detail: CardDetailDto) => void> = [];
    const queryFn = vi.fn(() => new Promise<CardDetailDto>((resolve) => answers.push(resolve)));
    const observer = new QueryObserver(client, { queryKey: queryKeys.card(cardId), queryFn });
    const unsubscribe = observer.subscribe(() => undefined);

    checklistChanged(5, [item('1', 5)]); // nothing cached yet: nowhere to apply it
    answers[0]?.(detailWith([])); // read before the change
    await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
    answers[1]?.(detailWith([item('1', 5)]));
    await vi.waitFor(() => expect(titles()).toEqual(['1']));
    expect(queryFn).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it('a late event does not bring back an item someone deleted', () => {
    client.setQueryData(queryKeys.card(cardId), detailWith([item('1', 1), item('2', 1)]));
    checklistChanged(6, [item('1', 1)]);
    expect(titles()).toEqual(['1']);
    checklistChanged(5, [item('1', 1), item('2', 1)]);
    expect(titles()).toEqual(['1']);
  });

  it('nor one deleted in this tab', () => {
    client.setQueryData(queryKeys.card(cardId), detailWith([item('1', 1)]));
    markDeleted([item('2', 1).id]); // what a successful delete of ours does
    checklistChanged(5, [item('1', 1), item('2', 1)]);
    expect(titles()).toEqual(['1']);
  });
});
