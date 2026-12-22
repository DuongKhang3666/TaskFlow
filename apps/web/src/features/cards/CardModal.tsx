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
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Modal } from '../../components/ui/Modal';
import { isMissingResource } from '../../components/ui/QueryStates';
import { translateApiError } from '../../i18n/error-messages';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { createMutationId } from '../../lib/mutation-registry';
import { queryKeys } from '../../lib/query-keys';
import { boardApi } from '../boards/api';
import { findCard, findList } from '../boards/board-cache';
import { isDeleted } from '../boards/deleted-entities';
import { focusAfterCardRemoval, focusCardOpener } from '../boards/focus';
import { isCreateFailedError, waitForCreated } from '../boards/mutation-chains';
import { DrawnCheckIcon, useJustTurnedOn } from '../boards/motion/DrawnCheckIcon';
import { EditableTitle } from '../boards/TitleEditor';
import type { BoardOutletContext } from '../boards/types';
import { AssigneePicker } from './AssigneePicker';
import { CardChecklist } from './CardChecklist';
import { CardDescription } from './CardDescription';
import { CardAttachmentsSlot } from './card-modal-slots';
import { CardDiscussionTabs } from './CardDiscussionTabs';
import { CardModalSkeleton } from './CardSkeletons';
import { DueDatePicker } from './DueDatePicker';
import { DueText } from './DueText';
import { LabelPicker } from './LabelPicker';
import { LabelTag } from './LabelTag';
import { SideSection } from './SideSection';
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
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Closing plays the dialog's exit first; the route changes once it is gone.
  const [open, setOpen] = useState(true);
  const checklistDragging = useRef(false);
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
    if (!checklistDragging.current) {
      setOpen(false);
    }
  }, []);
  const onChecklistDragging = useCallback((dragging: boolean) => {
    checklistDragging.current = dragging;
  }, []);
  const leave = useCallback(() => {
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
        open={open}
        onClose={close}
        onExited={leave}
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
        open={open}
        onClose={close}
        onExited={leave}
        title={query.isError ? t('card.modal.loadError') : t('card.modal.loading')}
        description={query.isError ? translateApiError(t, query.error) : undefined}
        size={query.isError ? 'sm' : 'xl'}
        footer={
          query.isError ? (
            <Button onClick={() => void query.refetch()}>{t('common.retry')}</Button>
          ) : null
        }
      >
        {query.isError ? null : <CardModalSkeleton />}
      </Modal>
    );
  }

  const list = findList(data, card.listId);
  const canWrite = permissions.canWriteCard;
  const canDelete = canWithOwnership(
    permissions.role,
    'card:delete',
    card.createdById !== null && card.createdById === permissions.userId,
  );
  const togglePanel = (name: Exclude<Panel, null>) => (open: boolean) =>
    setPanel(open ? name : null);
  const labels = card.labelIds.flatMap((id) => lookups.labels.get(id) ?? []);
  const assignees = card.assigneeIds.flatMap((id) => lookups.members.get(id) ?? []);

  return (
    <>
      <Modal
        open={open}
        onClose={close}
        onExited={leave}
        title={card.title}
        header={
          <p className="truncate">
            <span className="sr-only">{t('card.modal.inList', { list: list?.title ?? '' })}</span>
            <span aria-hidden="true">{list?.title}</span>
          </p>
        }
        tone={list?.color}
        size="xl"
        initialFocusRef={contentRef}
      >
        {/* The negative margins undo the padding of the dialog body: the side column is tinted
            up to the edges. */}
        <div
          ref={contentRef}
          tabIndex={-1}
          className="-mx-5 -my-4 grid outline-none md:min-h-[34rem] md:grid-cols-[minmax(0,1fr)_17.25rem] md:grid-rows-[auto_1fr]"
        >
          <div className="min-w-0 px-5 pt-5 pb-5 sm:px-7 sm:pt-6 sm:pb-7">
            <EditableTitle
              as="h2"
              value={card.title}
              canEdit={canWrite}
              onSave={(title) => save({ title })}
              label={t('card.titleLabel')}
              hint={t('card.modal.rename')}
              schema={cardTitleSchema}
              maxLength={LIMITS.cardTitle}
              multiline
              className="text-[24px] leading-snug font-bold tracking-tight whitespace-pre-wrap text-ink sm:text-[30px]"
            />
          </div>
          <aside
            aria-label={t('card.modal.actions')}
            className="flex flex-col gap-6 bg-tone-soft/55 px-5 py-5 md:col-start-2 md:row-span-2 md:row-start-1 md:px-6 md:py-6"
          >
            <CompleteButton
              completed={card.completedAt !== null}
              canWrite={canWrite}
              onChange={(completed) => save({ completed })}
            />
            <SideSection
              label={t('card.dueDate.title')}
              empty={card.dueAt === null}
              canEdit={canWrite}
              open={panel === 'due'}
              onToggle={togglePanel('due')}
              value={
                card.dueAt !== null ? (
                  <DueText
                    dueAt={card.dueAt}
                    completedAt={card.completedAt}
                    withTime
                    className="text-[15px] font-semibold"
                  />
                ) : (
                  <NotSet>{t('card.dueDate.none')}</NotSet>
                )
              }
            >
              <DueDatePicker
                // A due date changed by someone else resets the draft.
                key={card.dueAt ?? 'none'}
                dueAt={card.dueAt}
                canWrite={canWrite}
                onSave={(dueAt) => save({ dueAt })}
                onDone={() => setPanel(null)}
              />
            </SideSection>
            <SideSection
              label={t('card.assignees')}
              empty={assignees.length === 0}
              canEdit={canWrite}
              open={panel === 'members'}
              onToggle={togglePanel('members')}
              value={
                assignees.length > 0 ? (
                  <ul className="flex flex-col gap-1.5">
                    {assignees.map((member) => (
                      <li
                        key={member.userId}
                        className="flex min-w-0 items-center gap-2.5 text-[15px] text-ink"
                      >
                        <Avatar name={member.name} src={member.avatarUrl} size="sm" />
                        <span className="min-w-0 truncate">{member.name}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <NotSet>{t('card.noAssignees')}</NotSet>
                )
              }
            >
              <AssigneePicker
                members={data.members}
                assigneeIds={card.assigneeIds}
                currentUserId={permissions.userId}
                canWrite={canWrite}
                onToggle={toggleAssignee}
              />
            </SideSection>
            <SideSection
              label={t('card.labels')}
              empty={labels.length === 0}
              canEdit={canWrite || permissions.canWriteLabel}
              open={panel === 'labels'}
              onToggle={togglePanel('labels')}
              value={
                labels.length > 0 ? (
                  <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[15px] text-ink">
                    {labels.map((label) => (
                      <li key={label.id} className="flex max-w-full">
                        <LabelTag label={label} showColorName />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <NotSet>{t('card.noLabels')}</NotSet>
                )
              }
            >
              <LabelPicker
                boardId={boardId}
                labels={data.labels}
                labelIds={card.labelIds}
                permissions={permissions}
                onToggle={toggleLabel}
              />
            </SideSection>
            {canDelete ? (
              <DeleteCardButton
                onClick={() => setConfirmingDelete(true)}
                className="mt-auto max-md:hidden"
              />
            ) : null}
          </aside>
          <div className="flex min-w-0 flex-col gap-8 px-5 pt-6 pb-8 sm:px-7 md:pt-0">
            <CardDescription
              description={detail?.description}
              loading={detail === undefined && !query.isError}
              canWrite={canWrite}
              onSave={(description) => save({ description })}
            />
            {query.isError && detail === undefined ? (
              <p role="alert" className="flex flex-wrap gap-x-2 text-sm text-danger-ink">
                <span>{translateApiError(t, query.error)}</span>
                <button
                  type="button"
                  onClick={() => void query.refetch()}
                  className="font-medium underline focus-visible:outline-2 focus-visible:outline-brand"
                >
                  {t('common.retry')}
                </button>
              </p>
            ) : null}
            {detail ? (
              <CardChecklist
                boardId={boardId}
                detail={detail}
                canWrite={canWrite}
                onDraggingChange={onChecklistDragging}
              />
            ) : null}
            <CardAttachmentsSlot
              boardId={boardId}
              cardId={cardId}
              detail={detail}
              members={data.members}
              permissions={permissions}
            />
            <CardDiscussionTabs
              boardId={boardId}
              cardId={cardId}
              detail={detail}
              members={data.members}
              permissions={permissions}
            />
            {/* On phones the side column comes before the content: deleting stays the last thing. */}
            {canDelete ? (
              <DeleteCardButton onClick={() => setConfirmingDelete(true)} className="md:hidden" />
            ) : null}
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmingDelete}
        onClose={() => setConfirmingDelete(false)}
        onConfirm={() => {
          setConfirmingDelete(false);
          focusAfterCardRemoval(cardId);
          // Leave first: the modal must not refetch the card it is deleting (404).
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

function DeleteCardButton({ onClick, className }: { onClick: () => void; className: string }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        '-mx-2 self-start rounded-lg px-2 py-1 text-[15px] font-semibold text-danger-ink underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-danger',
        className,
      )}
    >
      {t('card.deleteConfirm')}
    </button>
  );
}

function NotSet({ children }: { children: ReactNode }) {
  return <p className="text-[15px] text-muted">{children}</p>;
}

/** The main action of the card; a toggle, so a completed card is reopened in the same place. */
function CompleteButton({
  completed,
  canWrite,
  onChange,
}: {
  completed: boolean;
  canWrite: boolean;
  onChange: (completed: boolean) => void;
}) {
  const t = useT();
  const justCompleted = useJustTurnedOn(completed);
  if (!canWrite && !completed) {
    return null;
  }
  return (
    <button
      type="button"
      aria-pressed={completed}
      disabled={!canWrite}
      title={completed && canWrite ? t('card.reopen') : undefined}
      onClick={() => onChange(!completed)}
      className={cn(
        'inline-flex h-12 w-full items-center justify-center gap-2.5 rounded-[10px] px-4 text-[15px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-default',
        completed
          ? 'bg-success-soft text-success-ink'
          : 'bg-brand text-white hover:bg-brand-strong',
      )}
    >
      <DrawnCheckIcon
        // A new element per state, so that completing draws the check.
        key={String(completed)}
        animate={justCompleted}
        width={20}
        height={20}
      />
      {completed ? t('card.completed') : t('card.markComplete')}
    </button>
  );
}

/** Route element of `/b/:boardId/c/:cardId` (lazy chunk); the board comes from BoardPage. */
export function CardModalRoute() {
  const { cardId = '' } = useParams();
  const context = useOutletContext<BoardOutletContext>();
  // Keyed by card: local state (open panel, drafts) never leaks from one card to the next.
  return <CardModal key={cardId} cardId={cardId} {...context} />;
}
