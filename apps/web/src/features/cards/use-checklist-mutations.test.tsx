import { type BoardDetailDto, ErrorCode } from '@taskflow/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/ui/Toaster';
import { I18nProvider } from '../../i18n/I18nProvider';
import { ApiError } from '../../lib/api-error';
import { queryKeys } from '../../lib/query-keys';
import { boardApi } from '../boards/api';
import * as resync from '../boards/board-resync';
import { useCreateChecklistItem, useUpdateChecklistItem } from './use-checklist-mutations';

const BOARD = 'board-drift';
const CARD = 'card-drift';
const NOW = '2026-06-01T10:00:00.000Z';

const board: BoardDetailDto = {
  board: {
    id: BOARD,
    workspaceId: 'w',
    title: 'Board',
    color: 'BLUE',
    createdById: 'u',
    createdAt: NOW,
    updatedAt: NOW,
  },
  myRole: 'OWNER',
  lists: [
    {
      id: 'l',
      boardId: BOARD,
      title: 'L',
      color: 'BLUE',
      position: 'a0',
      createdAt: NOW,
      updatedAt: NOW,
    },
  ],
  cards: [
    {
      id: CARD,
      boardId: BOARD,
      listId: 'l',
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
      createdById: 'u',
      createdAt: NOW,
      updatedAt: NOW,
    },
  ],
  labels: [],
  members: [],
};

let root: Root;
let create: ReturnType<typeof useCreateChecklistItem>;
let update: ReturnType<typeof useUpdateChecklistItem>;

function Probe() {
  const createMutation = useCreateChecklistItem(BOARD);
  const updateMutation = useUpdateChecklistItem(BOARD);
  return (
    <span
      ref={() => {
        create = createMutation;
        update = updateMutation;
      }}
    />
  );
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('refetches when an item that was already ticked could not be created', async () => {
  const client = new QueryClient();
  client.setQueryData(queryKeys.board(BOARD), board);
  let refuse: (error: Error) => void = () => undefined;
  vi.spyOn(boardApi, 'createChecklistItem').mockReturnValue(
    new Promise((_resolve, reject) => {
      refuse = reject;
    }),
  );
  const patch = vi.spyOn(boardApi, 'updateChecklistItem');
  const request = vi.spyOn(resync, 'requestBoardResync').mockImplementation(() => undefined);
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <I18nProvider>
          <ToastProvider>
            <Probe />
          </ToastProvider>
        </I18nProvider>
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    create.mutate({ mutationId: 'm1', cardId: CARD, id: 'item', title: 'New' });
    await Promise.resolve();
  });
  await act(async () => {
    update.mutate({ mutationId: 'm2', cardId: CARD, itemId: 'item', input: { done: true } });
    await Promise.resolve();
  });
  const counts = () => {
    const card = client.getQueryData<BoardDetailDto>(queryKeys.board(BOARD))?.cards[0];
    return [card?.checklistDone, card?.checklistTotal];
  };
  await vi.waitFor(() => expect(counts()).toEqual([1, 1]));

  // A code that asks for no refetch by itself: only the follow-up change does.
  await act(async () => refuse(new ApiError(400, ErrorCode.VALIDATION_ERROR, 'refused')));
  await vi.waitFor(() =>
    expect(request).toHaveBeenCalledWith(client, BOARD, { cardIds: new Set([CARD]) }),
  );
  expect(patch).not.toHaveBeenCalled();
});
