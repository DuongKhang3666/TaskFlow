import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { type CardSummaryDto, createCardSchema, LIMITS } from '@taskflow/shared';
import { memo, type ReactNode, useState } from 'react';
import { Avatar } from '../../components/ui/Avatar';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { useFormat, useT } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/messages';
import { cn } from '../../lib/cn';
import { LABEL_COLOR_CLASSES } from '../boards/colors';
import type { DragData } from '../boards/dnd/sensors';
import {
  ClockIcon,
  CommentIcon,
  GripIcon,
  PaperclipIcon,
  PencilIcon,
  TextIcon,
  TrashIcon,
} from '../boards/icons';
import { focusAfterCardRemoval } from '../boards/focus';
import { useNow } from '../boards/now-context';
import { usePluralKey } from '../boards/plural';
import { TitleEditor } from '../boards/TitleEditor';
import type { BoardActions, BoardLookups } from '../boards/types';
import { dueStatus, type DueStatus } from './due-status';

const cardTitleSchema = createCardSchema.pick({ title: true });
const MAX_AVATARS = 3;
const COMMENT_KEYS = { one: 'card.commentsOne', other: 'card.commentsOther' } as const;
const ATTACHMENT_KEYS = { one: 'card.attachmentsOne', other: 'card.attachmentsOther' } as const;

const DUE_BADGE: Record<DueStatus, { tone: BadgeTone; key: MessageKey }> = {
  done: { tone: 'green', key: 'card.dueDone' },
  overdue: { tone: 'red', key: 'card.dueOverdue' },
  soon: { tone: 'amber', key: 'card.dueSoon' },
  later: { tone: 'neutral', key: 'card.due' },
};

function DueBadge({ dueAt, completedAt }: { dueAt: string; completedAt: string | null }) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const { tone, key } = DUE_BADGE[dueStatus(dueAt, completedAt, now)];
  const date = format.dateTime(dueAt, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  return (
    <Badge tone={tone} className="gap-1">
      <ClockIcon width={12} height={12} />
      {t(key, { date })}
    </Badge>
  );
}

function Counter({ icon, count, label }: { icon: ReactNode; count?: number; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-slate-600">
      {icon}
      {count !== undefined ? <span aria-hidden="true">{count}</span> : null}
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Static content of a card; memoised so drag frames of OTHER cards never re-render it. */
export const CardFace = memo(function CardFace({
  card,
  lookups,
}: {
  card: CardSummaryDto;
  lookups: BoardLookups;
}) {
  const t = useT();
  const pluralKey = usePluralKey();
  const labels = card.labelIds.flatMap((id) => lookups.labels.get(id) ?? []);
  const assignees = card.assigneeIds.flatMap((id) => lookups.members.get(id) ?? []);
  const hasFooter =
    card.dueAt !== null ||
    card.hasDescription ||
    card.commentCount > 0 ||
    card.attachmentCount > 0 ||
    assignees.length > 0;

  return (
    <div className="flex flex-col gap-2">
      {labels.length > 0 ? (
        <ul aria-label={t('card.labels')} className="flex flex-wrap gap-1">
          {labels.map((label) => (
            <li
              key={label.id}
              className={cn(
                'min-h-2 min-w-10 rounded px-1.5 text-[11px] leading-4 font-medium',
                LABEL_COLOR_CLASSES[label.color],
              )}
            >
              {label.name}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-sm break-words whitespace-pre-wrap text-slate-900">{card.title}</p>
      {hasFooter ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {card.dueAt !== null ? (
            <DueBadge dueAt={card.dueAt} completedAt={card.completedAt} />
          ) : null}
          {card.hasDescription ? (
            <Counter icon={<TextIcon width={14} height={14} />} label={t('card.hasDescription')} />
          ) : null}
          {card.commentCount > 0 ? (
            <Counter
              icon={<CommentIcon width={14} height={14} />}
              count={card.commentCount}
              label={t(pluralKey(card.commentCount, COMMENT_KEYS), { count: card.commentCount })}
            />
          ) : null}
          {card.attachmentCount > 0 ? (
            <Counter
              icon={<PaperclipIcon width={14} height={14} />}
              count={card.attachmentCount}
              label={t(pluralKey(card.attachmentCount, ATTACHMENT_KEYS), {
                count: card.attachmentCount,
              })}
            />
          ) : null}
          {assignees.length > 0 ? (
            <ul aria-label={t('card.assignees')} className="ml-auto flex -space-x-1.5">
              {assignees.slice(0, MAX_AVATARS).map((member) => (
                <li key={member.userId}>
                  <Avatar
                    name={member.name}
                    src={member.avatarUrl}
                    size="xs"
                    title={member.name}
                    className="ring-2 ring-white"
                  />
                </li>
              ))}
              {assignees.length > MAX_AVATARS ? (
                <li className="inline-flex size-6 items-center justify-center rounded-full bg-slate-200 text-[10px] font-semibold text-slate-800 ring-2 ring-white">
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

export interface CardItemProps {
  card: CardSummaryDto;
  /** List the card is shown in (differs from `card.listId` while it is dragged across lists). */
  listId: string;
  lookups: BoardLookups;
  canWrite: boolean;
  canDelete: boolean;
  actions: BoardActions;
}

const ACTION_BUTTON =
  'inline-flex size-7 items-center justify-center rounded text-slate-600 hover:bg-slate-200 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600';

/**
 * Sortable card. The whole card is draggable with mouse/touch; the grip button is the keyboard
 * handle (Space/Enter) and carries the accessible name, so the card itself is not a nested button.
 */
export const CardItem = memo(function CardItem({
  card,
  listId,
  lookups,
  canWrite,
  canDelete,
  actions,
}: CardItemProps) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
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
    disabled: { draggable: !canWrite || editing, droppable: false },
  });

  const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();

  return (
    <>
      <li
        ref={setNodeRef}
        data-card-id={card.id}
        style={{ transform: CSS.Translate.toString(transform), transition }}
        {...listeners}
        className={cn(
          'group relative rounded-lg border border-slate-200 bg-white p-2.5 shadow-sm',
          canWrite && !editing && 'cursor-grab touch-manipulation',
          isDragging && 'opacity-40',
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
            <CardFace card={card} lookups={lookups} />
            {canWrite ? (
              <div className="absolute top-1 right-1 flex gap-0.5 rounded-md bg-white/95 opacity-0 shadow-sm group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                {/* Keyboard handle (Space/Enter): its keydown bubbles to the card listeners. */}
                <button
                  ref={setActivatorNodeRef}
                  type="button"
                  data-card-handle=""
                  {...attributes}
                  aria-roledescription={t('board.dnd.cardRole')}
                  aria-label={t('card.dragHandle', { title: card.title })}
                  title={t('card.dragHandle', { title: card.title })}
                  className={cn(ACTION_BUTTON, 'cursor-grab')}
                >
                  <GripIcon />
                </button>
                <button
                  type="button"
                  onPointerDown={stop}
                  onTouchStart={stop}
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
                    onPointerDown={stop}
                    onTouchStart={stop}
                    onClick={() => setConfirming(true)}
                    aria-label={t('card.delete', { title: card.title })}
                    title={t('card.delete', { title: card.title })}
                    className={cn(ACTION_BUTTON, 'hover:bg-red-50 hover:text-red-700')}
                  >
                    <TrashIcon />
                  </button>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </li>
      {/* Outside the <li>: events from the dialog portal must not reach the drag listeners. */}
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          focusAfterCardRemoval(card.id);
          actions.deleteCard(card.id);
        }}
        title={t('card.deleteTitle', { title: card.title })}
        message={t('card.deleteMessage')}
        confirmLabel={t('card.deleteConfirm')}
      />
    </>
  );
});

/** Floating copy shown under the pointer while a card is dragged (`DragOverlay`). */
export function CardDragPreview({
  card,
  lookups,
}: {
  card: CardSummaryDto;
  lookups: BoardLookups;
}) {
  return (
    <div className="w-68 cursor-grabbing rounded-lg border border-slate-200 bg-white p-2.5 shadow-xl ring-2 ring-blue-500/40">
      <CardFace card={card} lookups={lookups} />
    </div>
  );
}
