import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  type CardSummaryDto,
  canWithOwnership,
  LIMITS,
  type ListDto,
  updateListSchema,
} from '@taskflow/shared';
import { memo, useMemo, useState } from 'react';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Dropdown } from '../../components/ui/Dropdown';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { AddCardForm } from '../cards/AddCardForm';
import { CardItem } from '../cards/CardItem';
import { sameItems } from './board-view';
import type { DragData } from './dnd/sensors';
import { focusAfterListRemoval } from './focus';
import { usePluralKey } from './plural';
import { DotsIcon, GripIcon } from './icons';
import { EditableTitle } from './TitleEditor';
import type { BoardActions, BoardLookups, BoardPermissions } from './types';

export interface ListColumnProps {
  list: ListDto;
  /** Cards in display order (drag preview applied; only the matching ones while filtering). */
  cards: readonly CardSummaryDto[];
  /** All cards of the list, filter or not (count, delete confirmation). */
  totalCards: number;
  /** Cards can be dragged (card:write and no board filter active, US-SEARCH-01 AC3). */
  canDragCards: boolean;
  lookups: BoardLookups;
  permissions: BoardPermissions;
  actions: BoardActions;
}

const CARD_COUNT_KEYS = { one: 'list.cardCountOne', other: 'list.cardCountOther' } as const;
const FILTERED_COUNT_KEYS = {
  one: 'list.cardCountFilteredOne',
  other: 'list.cardCountFilteredOther',
} as const;
const DELETE_MESSAGE_KEYS = {
  one: 'list.deleteMessageOne',
  other: 'list.deleteMessageOther',
} as const;

function ListColumnImpl({
  list,
  cards,
  totalCards,
  canDragCards,
  lookups,
  permissions,
  actions,
}: ListColumnProps) {
  const t = useT();
  const pluralKey = usePluralKey();
  const [confirming, setConfirming] = useState(false);
  const data: DragData = { type: 'list', listId: list.id, title: list.title };
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: list.id,
    data,
    // Stays a drop target for cards even when the list itself cannot be dragged.
    disabled: { draggable: !permissions.canWriteList, droppable: false },
  });
  const cardIds = useMemo(() => cards.map((card) => card.id), [cards]);

  return (
    <section
      ref={setNodeRef}
      data-list-id={list.id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      aria-label={list.title}
      className={cn(
        'flex max-h-full w-72 shrink-0 flex-col rounded-xl bg-slate-100 shadow-sm',
        isDragging && 'opacity-40',
      )}
    >
      <header className="flex items-start gap-1 px-2 pt-2 pb-1">
        {permissions.canWriteList ? (
          <button
            ref={setActivatorNodeRef}
            type="button"
            data-list-handle=""
            {...attributes}
            {...listeners}
            aria-roledescription={t('board.dnd.listRole')}
            aria-label={t('list.dragHandle', { title: list.title })}
            title={t('list.dragHandle', { title: list.title })}
            className="mt-0.5 inline-flex size-7 shrink-0 cursor-grab touch-manipulation items-center justify-center rounded text-slate-500 hover:bg-slate-200 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <GripIcon />
          </button>
        ) : null}
        <div className="min-w-0 flex-1 pt-1">
          <EditableTitle
            as="h2"
            value={list.title}
            canEdit={permissions.canWriteList}
            onSave={(title) => actions.renameList(list.id, title)}
            label={t('list.titleLabel')}
            hint={t('list.renameHint')}
            schema={updateListSchema}
            maxLength={LIMITS.listTitle}
            className="text-sm font-semibold text-slate-900"
          />
          <p className="px-1 text-xs text-slate-600">
            {cards.length === totalCards
              ? t(pluralKey(totalCards, CARD_COUNT_KEYS), { count: totalCards })
              : t(pluralKey(totalCards, FILTERED_COUNT_KEYS), {
                  count: cards.length,
                  total: totalCards,
                })}
          </p>
        </div>
        {permissions.canDeleteList ? (
          <Dropdown
            label={t('list.menu', { title: list.title })}
            showChevron={false}
            trigger={<DotsIcon />}
            items={[
              {
                key: 'delete',
                label: t('list.delete'),
                tone: 'danger',
                onSelect: () => setConfirming(true),
              },
            ]}
          />
        ) : null}
      </header>
      <SortableContext items={cardIds} strategy={verticalListSortingStrategy}>
        <ul
          aria-label={t('list.cardsLabel', { title: list.title })}
          className="flex min-h-3 flex-col gap-2 overflow-y-auto px-2 py-1"
        >
          {cards.map((card) => (
            <CardItem
              key={card.id}
              card={card}
              listId={list.id}
              lookups={lookups}
              canWrite={permissions.canWriteCard}
              canDrag={canDragCards}
              canDelete={canWithOwnership(
                permissions.role,
                'card:delete',
                card.createdById !== null && card.createdById === permissions.userId,
              )}
              actions={actions}
            />
          ))}
        </ul>
      </SortableContext>
      {cards.length === 0 ? (
        <p className="px-3 pb-1 text-xs text-slate-600">
          {totalCards === 0 ? t('list.empty') : t('list.emptyFiltered')}
        </p>
      ) : null}
      {permissions.canWriteCard ? (
        <div className="px-2 pt-1 pb-2">
          <AddCardForm listId={list.id} createCard={actions.createCard} />
        </div>
      ) : null}
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          focusAfterListRemoval(list.id);
          actions.deleteList(list.id);
        }}
        title={t('list.deleteTitle', { title: list.title })}
        message={
          totalCards === 0
            ? t('list.deleteMessageEmpty')
            : t(pluralKey(totalCards, DELETE_MESSAGE_KEYS), { count: totalCards })
        }
        confirmLabel={t('list.deleteConfirm')}
      />
    </section>
  );
}

/**
 * One column. Memoised with a shallow compare of its cards, so a change to one card re-renders
 * only that card's column (and inside it only that card), never the whole board (spec 10.2).
 */
export const ListColumn = memo(
  ListColumnImpl,
  (previous, next) =>
    previous.list === next.list &&
    sameItems(previous.cards, next.cards) &&
    previous.totalCards === next.totalCards &&
    previous.canDragCards === next.canDragCards &&
    previous.lookups === next.lookups &&
    previous.permissions === next.permissions &&
    previous.actions === next.actions,
);

/** Floating copy shown while a list is dragged (`DragOverlay`). */
export function ListDragPreview({ list, cardCount }: { list: ListDto; cardCount: number }) {
  const t = useT();
  const pluralKey = usePluralKey();
  return (
    <div className="w-72 cursor-grabbing rounded-xl bg-slate-100 p-3 shadow-xl ring-2 ring-blue-500/40">
      <p className="text-sm font-semibold break-words text-slate-900">{list.title}</p>
      <p className="text-xs text-slate-600">
        {t(pluralKey(cardCount, CARD_COUNT_KEYS), { count: cardCount })}
      </p>
    </div>
  );
}
