import {
  type CardDetailDto,
  type CardSummaryDto,
  canWithOwnership,
  createCardSchema,
  LIMITS,
  type UpdateCardInput,
  updateCardSchema,
  uuidSchema,
} from '@taskflow/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Modal } from '../../components/ui/Modal';
import { isMissingResource } from '../../components/ui/QueryStates';
import { Spinner } from '../../components/ui/Spinner';
import { translateApiError } from '../../i18n/error-messages';
import { useT } from '../../i18n/I18nProvider';
import { createMutationId } from '../../lib/mutation-registry';
import { queryKeys } from '../../lib/query-keys';
import { boardApi } from '../boards/api';
import { findCard, findList } from '../boards/board-cache';
import { isDeleted } from '../boards/deleted-entities';
import { focusAfterCardRemoval, focusCardOpener } from '../boards/focus';
import { isCreateFailedError, waitForCreated } from '../boards/mutation-chains';
import { CalendarIcon, PencilIcon, TagIcon, TrashIcon, UsersIcon } from '../boards/icons';
import { TitleEditor } from '../boards/TitleEditor';
import type { BoardOutletContext } from '../boards/types';
import { AssigneePicker } from './AssigneePicker';
import { CardDescription } from './CardDescription';
import { CardAttachmentsSlot } from './card-modal-slots';
import { CardDiscussionTabs } from './CardDiscussionTabs';
import { CardPanel } from './CardPanel';
import { DueDatePicker } from './DueDatePicker';
import { CompletedBadge, DueBadge } from './DueBadge';
import { LabelChip } from './LabelChip';
import { LabelPicker } from './LabelPicker';
import {
  useDeleteCard,
  useSetAssignee,
  useSetCardLabel,
  useUpdateCard,
} from './use-card-mutations';

const cardTitleSchema = createCardSchema.pick({ title: true });

type Panel = 'members' | 'labels' | 'due' | null;

export interface CardModalProps extends BoardOutletContext {
  cardId: string;
}

/**
 * Card modal of `/b/:boardId/c/:cardId` (US-CARD-01..04, lazy-loaded with its route).
 *
 * - Summary fields (title, labels, assignees, due, completed) come from the board cache, which
 *   the board's realtime sync keeps current; `GET /cards/:cardId` adds the description and the
 *   attachments (`['card', cardId]`). A card created a moment ago that the board does not know
 *   yet falls back to the detail.
 * - Every edit is an optimistic mutation on both caches (spec 5.5) with rollback + toast.
 * - Permission-based UI only hides / disables: the API checks again.
 * - A card of another board opened under this board's URL redirects to its own board.
 */
export function CardModal({ cardId, boardId, data, lookups, permissions, search }: CardModalProps) {
  const t = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const valid = uuidSchema.safeParse(cardId).success;
  const [panel, setPanel] = useState<Panel>(null);
  const [renaming, setRenaming] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Initial focus on the content, not on the first control (e.g. the "completed" checkbox).
  const contentRef = useRef<HTMLDivElement>(null);

  const query = useQuery({
    queryKey: queryKeys.card(cardId),
    // A card opened right after its optimistic create (ADR-08): GET it once the server has it.
    queryFn: async ({ signal }) => {
      await waitForCreated([cardId]);
      return boardApi.getCard(cardId, signal);
    },
    enabled: valid && !isDeleted(cardId),
    // Same rule as the board: a refetch racing an optimistic mutation would flash old values.
    refetchOnWindowFocus: () =>
      queryClient.isMutating({ mutationKey: queryKeys.board(boardId) }) === 0,
  });
  const detail: CardDetailDto | undefined =
    query.data && query.data.boardId === boardId ? query.data : undefined;
  const otherBoardId = query.data && query.data.boardId !== boardId ? query.data.boardId : null;

  useEffect(() => {
    if (otherBoardId !== null) {
      void navigate(`/b/${otherBoardId}/c/${cardId}`, { replace: true });
    }
  }, [otherBoardId, cardId, navigate]);

  const summary = valid ? findCard(data, cardId) : undefined;
  const card: CardSummaryDto | undefined = summary ?? detail;

  const close = useCallback(() => {
    void navigate({ pathname: `/b/${boardId}`, search });
    focusCardOpener(cardId);
  }, [navigate, boardId, search, cardId]);

  const { mutate: updateCard } = useUpdateCard(boardId);
  const { mutate: setAssignee } = useSetAssignee(boardId);
  const { mutate: setCardLabel } = useSetCardLabel(boardId);
  const { mutate: deleteCard } = useDeleteCard(boardId);

  const save = useCallback(
    (raw: UpdateCardInput) => {
      // The same schema as the API: never send what it would reject.
      const parsed = updateCardSchema.safeParse(raw);
      if (parsed.success) {
        updateCard({
          mutationId: createMutationId(),
          cardId,
          input: parsed.data,
          requestedAt: new Date().toISOString(),
        });
      }
    },
    [updateCard, cardId],
  );
  const toggleAssignee = useCallback(
    (userId: string, present: boolean) =>
      setAssignee({ mutationId: createMutationId(), cardId, id: userId, present }),
    [setAssignee, cardId],
  );
  const toggleLabel = useCallback(
    (labelId: string, present: boolean) =>
      setCardLabel({ mutationId: createMutationId(), cardId, id: labelId, present }),
    [setCardLabel, cardId],
  );

  const missing =
    !valid ||
    (card === undefined &&
      (isMissingResource(query.error) || isCreateFailedError(query.error) || isDeleted(cardId)));

  if (missing) {
    return (
      <Modal
        open
        onClose={close}
        title={t('card.modal.notFoundTitle')}
        description={t('card.modal.notFoundDescription')}
        size="sm"
        footer={<Button onClick={close}>{t('card.modal.backToBoard')}</Button>}
      />
    );
  }

  if (card === undefined) {
    return (
      <Modal
        open
        onClose={close}
        title={query.isError ? t('card.modal.loadError') : t('card.modal.loading')}
        description={query.isError ? translateApiError(t, query.error) : undefined}
        size="sm"
        footer={
          query.isError ? (
            <Button onClick={() => void query.refetch()}>{t('common.retry')}</Button>
          ) : null
        }
      >
        {query.isError ? null : (
          <div className="flex justify-center py-6">
            <Spinner size="lg" />
          </div>
        )}
      </Modal>
    );
  }

  const listTitle = findList(data, card.listId)?.title ?? '';
  const canWrite = permissions.canWriteCard;
  const canDelete = canWithOwnership(
    permissions.role,
    'card:delete',
    card.createdById !== null && card.createdById === permissions.userId,
  );
  const togglePanel = (name: Exclude<Panel, null>) => (open: boolean) =>
    setPanel(open ? name : null);

  return (
    <>
      <Modal
        open
        onClose={close}
        title={card.title}
        description={listTitle ? t('card.modal.inList', { list: listTitle }) : undefined}
        size="lg"
        initialFocusRef={contentRef}
      >
        <div
          ref={contentRef}
          tabIndex={-1}
          className="grid gap-6 outline-none md:grid-cols-[minmax(0,1fr)_15rem]"
        >
          <div className="flex min-w-0 flex-col gap-6">
            {renaming ? (
              <TitleEditor
                initialValue={card.title}
                label={t('card.titleLabel')}
                schema={cardTitleSchema}
                maxLength={LIMITS.cardTitle}
                multiline
                onSubmit={(title) => save({ title })}
                onDone={() => setRenaming(false)}
              />
            ) : null}
            <CardSummary
              card={card}
              lookups={lookups}
              canWrite={canWrite}
              onToggleCompleted={(completed) => save({ completed })}
            />
            <CardDescription
              description={detail?.description}
              loading={detail === undefined && !query.isError}
              canWrite={canWrite}
              onSave={(description) => save({ description })}
            />
            {query.isError && detail === undefined ? (
              <p role="alert" className="flex flex-wrap gap-x-2 text-sm text-red-700">
                <span>{translateApiError(t, query.error)}</span>
                <button
                  type="button"
                  onClick={() => void query.refetch()}
                  className="font-medium underline focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  {t('common.retry')}
                </button>
              </p>
            ) : null}
            <CardAttachmentsSlot
              boardId={boardId}
              cardId={cardId}
              detail={detail}
              permissions={permissions}
            />
            <CardDiscussionTabs
              boardId={boardId}
              cardId={cardId}
              detail={detail}
              permissions={permissions}
            />
          </div>
          <aside aria-label={t('card.modal.actions')} className="flex flex-col gap-2">
            {canWrite ? (
              <button
                type="button"
                onClick={() => setRenaming(true)}
                className="inline-flex h-9 w-full items-center gap-2 rounded-md bg-slate-100 px-3 text-left text-sm font-medium text-slate-800 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <PencilIcon />
                {t('card.modal.rename')}
              </button>
            ) : null}
            <CardPanel
              label={t('card.assignees')}
              icon={<UsersIcon />}
              open={panel === 'members'}
              onToggle={togglePanel('members')}
            >
              <AssigneePicker
                members={data.members}
                assigneeIds={card.assigneeIds}
                currentUserId={permissions.userId}
                canWrite={canWrite}
                onToggle={toggleAssignee}
              />
            </CardPanel>
            <CardPanel
              label={t('card.labels')}
              icon={<TagIcon />}
              open={panel === 'labels'}
              onToggle={togglePanel('labels')}
            >
              <LabelPicker
                boardId={boardId}
                labels={data.labels}
                labelIds={card.labelIds}
                permissions={permissions}
                onToggle={toggleLabel}
              />
            </CardPanel>
            <CardPanel
              label={t('card.dueDate.title')}
              icon={<CalendarIcon />}
              open={panel === 'due'}
              onToggle={togglePanel('due')}
            >
              <DueDatePicker
                // A due date changed by someone else resets the draft.
                key={card.dueAt ?? 'none'}
                dueAt={card.dueAt}
                canWrite={canWrite}
                onSave={(dueAt) => save({ dueAt })}
                onDone={() => setPanel(null)}
              />
            </CardPanel>
            {canDelete ? (
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                className="mt-2 inline-flex h-9 w-full items-center gap-2 rounded-md px-3 text-left text-sm font-medium text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-600"
              >
                <TrashIcon />
                {t('card.deleteConfirm')}
              </button>
            ) : null}
          </aside>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmingDelete}
        onClose={() => setConfirmingDelete(false)}
        onConfirm={() => {
          setConfirmingDelete(false);
          focusAfterCardRemoval(cardId);
          // Close first: the modal must not refetch the card it is deleting (404).
          void navigate({ pathname: `/b/${boardId}`, search });
          deleteCard({ mutationId: createMutationId(), cardId });
        }}
        title={t('card.deleteTitle', { title: card.title })}
        message={t('card.deleteMessage')}
        confirmLabel={t('card.deleteConfirm')}
      />
    </>
  );
}

/** Labels, assignees, due date and completion of the card, at the top of the main column. */
function CardSummary({
  card,
  lookups,
  canWrite,
  onToggleCompleted,
}: {
  card: CardSummaryDto;
  lookups: BoardOutletContext['lookups'];
  canWrite: boolean;
  onToggleCompleted: (completed: boolean) => void;
}) {
  const t = useT();
  const completedId = useId();
  const labels = useMemo(
    () => card.labelIds.flatMap((id) => lookups.labels.get(id) ?? []),
    [card.labelIds, lookups.labels],
  );
  const assignees = useMemo(
    () => card.assigneeIds.flatMap((id) => lookups.members.get(id) ?? []),
    [card.assigneeIds, lookups.members],
  );

  return (
    <div className="flex flex-wrap gap-x-6 gap-y-4">
      {labels.length > 0 ? (
        <div className="flex min-w-0 flex-col gap-1.5">
          <h3 className="text-xs font-semibold text-slate-600 uppercase">{t('card.labels')}</h3>
          <ul className="flex flex-wrap gap-1">
            {labels.map((label) => (
              <li key={label.id}>
                <LabelChip label={label} size="md" />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {assignees.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-xs font-semibold text-slate-600 uppercase">{t('card.assignees')}</h3>
          <ul className="flex flex-wrap gap-1">
            {assignees.map((member) => (
              <li key={member.userId}>
                <Avatar name={member.name} src={member.avatarUrl} size="sm" title={member.name} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <h3 className="text-xs font-semibold text-slate-600 uppercase">
          {t('card.dueDate.title')}
        </h3>
        <div className="flex flex-wrap items-center gap-3">
          {card.dueAt !== null ? (
            <DueBadge dueAt={card.dueAt} completedAt={card.completedAt} className="h-7 px-2.5" />
          ) : card.completedAt !== null ? (
            <CompletedBadge />
          ) : (
            <span className="text-sm text-slate-600">{t('card.dueDate.none')}</span>
          )}
          <span className="inline-flex items-center gap-2 text-sm text-slate-800">
            <input
              id={completedId}
              type="checkbox"
              checked={card.completedAt !== null}
              disabled={!canWrite}
              onChange={(event) => onToggleCompleted(event.target.checked)}
              className="size-4 accent-green-600"
            />
            <label htmlFor={completedId}>{t('card.completedToggle')}</label>
          </span>
        </div>
      </div>
    </div>
  );
}

/** Route element of `/b/:boardId/c/:cardId` (lazy chunk); the board comes from BoardPage. */
export function CardModalRoute() {
  const { cardId = '' } = useParams();
  const context = useOutletContext<BoardOutletContext>();
  // Keyed by card: local state (open panel, drafts) never leaks from one card to the next.
  return <CardModal key={cardId} cardId={cardId} {...context} />;
}
