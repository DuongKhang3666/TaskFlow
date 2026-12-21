import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { type CardSummaryDto, createCardSchema, LIMITS } from '@taskflow/shared';
import { memo, type MouseEvent, type ReactNode, useState } from 'react';
import { Avatar } from '../../components/ui/Avatar';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { NO_DRAG, type DragData } from '../boards/dnd/sensors';
import {
  ChecklistIcon,
  CommentIcon,
  GripIcon,
  PaperclipIcon,
  PencilIcon,
  TrashIcon,
} from '../boards/icons';
import { DrawnCheckIcon, useJustTurnedOn } from '../boards/motion/DrawnCheckIcon';
import { useMoveNote } from '../boards/motion/recent-moves';
import { usePluralKey } from '../boards/plural';
import { TitleEditor } from '../boards/TitleEditor';
import type { BoardActions, BoardLookups } from '../boards/types';
import { DueText } from './DueText';
import { LabelTag } from './LabelTag';

const cardTitleSchema = createCardSchema.pick({ title: true });
const MAX_AVATARS = 3;
const COMMENT_KEYS = { one: 'card.commentsOne', other: 'card.commentsOther' } as const;
const ATTACHMENT_KEYS = { one: 'card.attachmentsOne', other: 'card.attachmentsOther' } as const;

function Counter({
  icon,
  text,
  label,
  className,
}: {
  icon: ReactNode;
  text: string | number;
  label: string;
  className?: string;
}) {
  return (
    <span title={label} className={cn('inline-flex items-center gap-1.5', className)}>
      {icon}
      <span aria-hidden="true">{text}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** The title: the button that opens the card (the click is handled by `CardItem`), or plain text. */
function CardTitle({
  title,
  openable,
  className,
}: {
  title: string;
  openable: boolean;
  className: string;
}) {
  const t = useT();
  const text = cn('block w-full text-left break-words whitespace-pre-wrap', className);
  return openable ? (
    <button
      type="button"
      data-card-open=""
      aria-label={t('card.open', { title })}
      className={cn(
        text,
        'cursor-[inherit] rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
      )}
    >
      {title}
    </button>
  ) : (
    <p className={text}>{title}</p>
  );
}

/** Static content of a card; memoised so drag frames of OTHER cards never re-render it. */
export const CardFace = memo(function CardFace({
  card,
  lookups,
  openable = false,
}: {
  card: CardSummaryDto;
  lookups: BoardLookups;
  openable?: boolean;
}) {
  const t = useT();
  const pluralKey = usePluralKey();
  const completed = card.completedAt !== null;
  const justCompleted = useJustTurnedOn(completed);

  if (completed) {
    // Done is done: one line with a check, the details stay in the card modal.
    return (
      <div className="flex items-start gap-2.5">
        <DrawnCheckIcon
          animate={justCompleted}
          width={18}
          height={18}
          className="mt-0.5 shrink-0 text-success-ink"
        />
        <span className="sr-only">{t('card.completed')}</span>
        <CardTitle
          title={card.title}
          openable={openable}
          className="text-[15px] leading-[1.4] font-medium text-muted"
        />
      </div>
    );
  }

  const labels = card.labelIds.flatMap((id) => lookups.labels.get(id) ?? []);
  const assignees = card.assigneeIds.flatMap((id) => lookups.members.get(id) ?? []);
  const checklistDone = card.checklistTotal > 0 && card.checklistDone === card.checklistTotal;
  const hasMeta =
    card.dueAt !== null ||
    card.commentCount > 0 ||
    card.attachmentCount > 0 ||
    card.checklistTotal > 0;

  return (
    <div className="flex flex-col gap-1.5 text-[13px] text-muted">
      <CardTitle
        title={card.title}
        openable={openable}
        className="text-[15px] leading-[1.4] font-semibold text-ink"
      />
      {labels.length > 0 ? (
        <ul aria-label={t('card.labels')} className="flex flex-wrap gap-x-3 gap-y-1">
          {labels.map((label) => (
            <li key={label.id} className="flex max-w-full">
              <LabelTag label={label} />
            </li>
          ))}
        </ul>
      ) : null}
      {hasMeta || assignees.length > 0 ? (
        <div className="mt-1 flex min-h-[26px] flex-wrap items-center gap-x-3.5 gap-y-1.5">
          {card.dueAt !== null ? (
            <DueText dueAt={card.dueAt} completedAt={card.completedAt} />
          ) : null}
          {card.checklistTotal > 0 ? (
            <Counter
              icon={<ChecklistIcon width={15} height={15} />}
              text={`${card.checklistDone}/${card.checklistTotal}`}
              label={t('checklist.progressLabel', {
                done: card.checklistDone,
                total: card.checklistTotal,
              })}
              className={checklistDone ? 'font-semibold text-success-ink' : undefined}
            />
          ) : null}
          {card.commentCount > 0 ? (
            <Counter
              icon={<CommentIcon width={15} height={15} />}
              text={card.commentCount}
              label={t(pluralKey(card.commentCount, COMMENT_KEYS), { count: card.commentCount })}
            />
          ) : null}
          {card.attachmentCount > 0 ? (
            <Counter
              icon={<PaperclipIcon width={15} height={15} />}
              text={card.attachmentCount}
              label={t(pluralKey(card.attachmentCount, ATTACHMENT_KEYS), {
                count: card.attachmentCount,
              })}
            />
          ) : null}
          {assignees.length > 0 ? (
            <ul aria-label={t('card.assignees')} className="ml-auto flex gap-1">
              {assignees.slice(0, MAX_AVATARS).map((member) => (
                <li key={member.userId} className="flex">
                  <Avatar
                    name={member.name}
                    src={member.avatarUrl}
                    size="xs"
                    title={member.name}
                    inheritTone
                  />
                </li>
              ))}
              {assignees.length > MAX_AVATARS ? (
                <li className="inline-flex h-[26px] items-center text-xs font-semibold text-ink">
                  {t('card.moreAssignees', { count: assignees.length - MAX_AVATARS })}
                </li>
              ) : null}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

/** "‹name› just moved this here", above the title for a few seconds (US-UI-01). */
function MovedByNote({ name }: { name: string | null }) {
  const t = useT();
  return (
    <p className="mb-0.5 truncate text-[13px] font-medium text-muted">
      {name === null ? t('card.movedHereUnknown') : t('card.movedHere', { name })}
    </p>
  );
}

export interface CardItemProps {
  card: CardSummaryDto;
  /** List the card is shown in (differs from `card.listId` while it is dragged across lists). */
  listId: string;
  lookups: BoardLookups;
  canWrite: boolean;
  /** `canWrite` and no board filter active (dragging is off while filtering, US-SEARCH-01 AC3). */
  canDrag: boolean;
  canDelete: boolean;
  actions: BoardActions;
}

const CARD_BOX = 'rounded-[10px] bg-tone-soft px-3.5 py-3';

const ACTION_BUTTON =
  'inline-flex size-8 items-center justify-center rounded-lg text-muted hover:bg-sunken hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';

/**
 * Sortable card. The whole card is draggable with mouse/touch; the grip button is the keyboard
 * handle (Space/Enter) and carries the accessible name, so the card itself is not a nested button.
 */
export const CardItem = memo(function CardItem({
  card,
  listId,
  lookups,
  canWrite,
  canDrag,
  canDelete,
  actions,
}: CardItemProps) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const moveNote = useMoveNote(card.id);
  const data: DragData = { type: 'card', listId, title: card.title };
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: card.id,
    data,
    disabled: { draggable: !canDrag || editing, droppable: false },
  });

  /**
   * A click anywhere on the card opens it (the title button makes it keyboard-reachable), except
   * on its own action buttons. dnd-kit swallows the click that ends a drag.
   */
  const onClick = (event: MouseEvent<HTMLLIElement>) => {
    const target = event.target as HTMLElement;
    if (!editing && !target.closest('[data-card-action]')) {
      actions.openCard(card.id);
    }
  };

  return (
    <li
      ref={setNodeRef}
      data-card-id={card.id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...listeners}
      onClick={onClick}
      className={cn(
        'group relative',
        CARD_BOX,
        canDrag && !editing ? 'cursor-grab touch-manipulation' : !editing && 'cursor-pointer',
        isDragging
          ? 'bg-transparent outline-2 -outline-offset-2 outline-tone outline-dashed *:invisible'
          : 'hover:bg-tone-hover',
        moveNote !== null && !isDragging && 'shadow-float outline-2 outline-tone',
      )}
    >
      {editing ? (
        <TitleEditor
          initialValue={card.title}
          label={t('card.titleLabel')}
          schema={cardTitleSchema}
          maxLength={LIMITS.cardTitle}
          multiline
          onSubmit={(title) => actions.renameCard(card.id, title)}
          onDone={() => setEditing(false)}
        />
      ) : (
        <>
          {moveNote !== null ? <MovedByNote name={moveNote.name} /> : null}
          <CardFace card={card} lookups={lookups} openable />
          {canWrite ? (
            // Touch has no hover: there the card modal offers the same actions.
            <div className="pointer-events-none absolute top-1.5 right-1.5 flex rounded-[10px] bg-raised opacity-0 shadow-float transition-opacity duration-150 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100 [@media(hover:none)]:hidden">
              {/* Keyboard handle (Space/Enter): its keydown bubbles to the card listeners. The
                  mouse drags the whole card, so it only shows with keyboard focus in the card. */}
              {canDrag ? (
                <button
                  ref={setActivatorNodeRef}
                  type="button"
                  data-card-handle=""
                  data-card-action=""
                  {...attributes}
                  aria-roledescription={t('board.dnd.cardRole')}
                  aria-label={t('card.dragHandle', { title: card.title })}
                  title={t('card.dragHandle', { title: card.title })}
                  className={cn(ACTION_BUTTON, 'not-group-has-focus-visible:sr-only')}
                >
                  <GripIcon />
                </button>
              ) : null}
              <button
                type="button"
                data-card-action=""
                {...NO_DRAG}
                onClick={() => setEditing(true)}
                aria-label={t('card.edit', { title: card.title })}
                title={t('card.edit', { title: card.title })}
                className={ACTION_BUTTON}
              >
                <PencilIcon />
              </button>
              {canDelete ? (
                <button
                  type="button"
                  data-card-action=""
                  {...NO_DRAG}
                  onClick={() => actions.askDeleteCard(card.id)}
                  aria-label={t('card.delete', { title: card.title })}
                  title={t('card.delete', { title: card.title })}
                  className={cn(ACTION_BUTTON, 'hover:bg-danger-soft hover:text-danger-ink')}
                >
                  <TrashIcon />
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </li>
  );
});

/**
 * Copy under the pointer while a card is dragged (`DragOverlay`): lifted, slightly turned and
 * outlined in the tone of the list it is over (`data-tone` comes from the overlay).
 */
export function CardDragPreview({
  card,
  lookups,
}: {
  card: CardSummaryDto;
  lookups: BoardLookups;
}) {
  return (
    <div
      className={cn(
        CARD_BOX,
        'cursor-grabbing shadow-float outline-2 outline-tone motion-safe:rotate-3',
      )}
    >
      <CardFace card={card} lookups={lookups} />
    </div>
  );
}
