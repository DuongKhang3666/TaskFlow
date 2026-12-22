import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  type CardSummaryDto,
  canWithOwnership,
  LIMITS,
  LIST_COLORS,
  type ListDto,
  listTitleSchema,
} from '@taskflow/shared';
import { memo, useMemo, useState } from 'react';
import { ColorPicker } from '../../components/ui/ColorPicker';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Dropdown, type DropdownItem } from '../../components/ui/Dropdown';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { AddCardForm } from '../cards/AddCardForm';
import { CardItem } from '../cards/CardItem';
import { sameItems } from './board-view';
import { type DragData, NO_DRAG } from './dnd/sensors';
import { focusAfterListRemoval } from './focus';
import { DotsIcon, GripIcon } from './icons';
import { usePluralKey } from './plural';
import { TitleEditor } from './TitleEditor';
import type { BoardActions, BoardLookups, BoardPermissions } from './types';

export interface ListColumnProps {
  list: ListDto;
  /** Cards in display order (drag preview applied; only the matching ones while filtering). */
  cards: readonly CardSummaryDto[];
  /** All cards of the list, filter or not (count, delete confirmation). */
  totalCards: number;
  /** Cards can be dragged (card:write and no board filter active, US-SEARCH-01 AC3). */
  canDragCards: boolean;
  /** A dragged card would land in this list. */
  isDropTarget: boolean;
  /** Bumped by the header button and the `n` key: opens the "add a card" form of this list. */
  addCardSignal: number;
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

/** 19px bold: the size at which white on every list color meets AA (spec 6.5). */
const LIST_BAR =
  'flex min-h-[42px] items-center gap-1 rounded-[10px] bg-tone py-1 pr-1.5 pl-3.5 text-[19px] leading-7 font-bold text-white';

function ListColumnImpl({
  list,
  cards,
  totalCards,
  canDragCards,
  isDropTarget,
  addCardSignal,
  lookups,
  permissions,
  actions,
}: ListColumnProps) {
  const t = useT();
  const pluralKey = usePluralKey();
  const [confirming, setConfirming] = useState(false);
  const [renaming, setRenaming] = useState(false);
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
    disabled: { draggable: !permissions.canWriteList || renaming, droppable: false },
  });
  const cardIds = useMemo(() => cards.map((card) => card.id), [cards]);

  const menuItems: DropdownItem[] = [];
  if (permissions.canWriteList) {
    menuItems.push({ key: 'rename', label: t('list.rename'), onSelect: () => setRenaming(true) });
  }
  if (permissions.canDeleteList) {
    menuItems.push({
      key: 'delete',
      label: t('list.delete'),
      tone: 'danger',
      onSelect: () => setConfirming(true),
    });
  }

  return (
    <section
      ref={setNodeRef}
      data-list-id={list.id}
      data-tone={list.color}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      aria-label={list.title}
      className={cn(
        'relative flex max-h-full min-w-0 flex-[1_0_min(15rem,78vw)] flex-col max-w-80',
        isDragging && 'opacity-40',
      )}
    >
      {isDropTarget ? (
        <span
          aria-hidden="true"
          className="absolute -inset-x-2 -top-2 -bottom-1 rounded-2xl bg-tone/5 motion-safe:animate-[tf-fade-in_150ms_ease-out]"
        />
      ) : null}
      {/* The whole bar is the pointer / touch handle; the grip is the keyboard one. */}
      <header
        {...listeners}
        className={cn(
          'group/bar relative z-10 shrink-0',
          LIST_BAR,
          permissions.canWriteList && !renaming && 'cursor-grab touch-manipulation',
        )}
      >
        {permissions.canWriteList && !renaming ? (
          <button
            ref={setActivatorNodeRef}
            type="button"
            data-list-handle=""
            {...attributes}
            aria-roledescription={t('board.dnd.listRole')}
            aria-label={t('list.dragHandle', { title: list.title })}
            title={t('list.dragHandle', { title: list.title })}
            className="sr-only shrink-0 cursor-grab items-center justify-center rounded-lg focus-visible:not-sr-only focus-visible:-ml-2 focus-visible:inline-flex focus-visible:size-8 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
          >
            <GripIcon />
          </button>
        ) : null}
        {renaming ? (
          <div className="min-w-0 flex-1 font-normal" {...NO_DRAG}>
            <TitleEditor
              initialValue={list.title}
              label={t('list.titleLabel')}
              schema={listTitleSchema}
              maxLength={LIMITS.listTitle}
              onSubmit={(title) => actions.updateList(list.id, { title })}
              onDone={() => setRenaming(false)}
            />
          </div>
        ) : (
          <h2 title={list.title} className="line-clamp-2 min-w-0 flex-1 break-words">
            {list.title}
          </h2>
        )}
        <span
          className={cn('shrink-0 px-1 tabular-nums', menuItems.length === 0 && 'pr-2')}
          title={t(pluralKey(totalCards, CARD_COUNT_KEYS), { count: totalCards })}
        >
          <span aria-hidden="true">
            {cards.length === totalCards ? totalCards : `${cards.length}/${totalCards}`}
          </span>
          <span className="sr-only">
            {cards.length === totalCards
              ? t(pluralKey(totalCards, CARD_COUNT_KEYS), { count: totalCards })
              : t(pluralKey(totalCards, FILTERED_COUNT_KEYS), {
                  count: cards.length,
                  total: totalCards,
                })}
          </span>
        </span>
        {menuItems.length > 0 ? (
          <div {...NO_DRAG} className="cursor-default text-base leading-normal font-normal">
            <Dropdown
              label={t('list.menu', { title: list.title })}
              showChevron={false}
              trigger={<DotsIcon width={18} height={18} />}
              items={menuItems}
              footer={
                permissions.canWriteList ? (
                  // Two rows of colors: the menu stays as narrow as a list, so it never leaves the
                  // screen on the left of the first one.
                  <div className="w-50">
                    <ColorPicker
                      label={t('list.color')}
                      colors={LIST_COLORS}
                      value={list.color}
                      onChange={(color) => actions.updateList(list.id, { color })}
                      labelFor={(color) => t(`board.colors.${color}`)}
                    />
                  </div>
                ) : undefined
              }
              className="[&>button]:text-white [&>button]:hover:bg-black/15 [&>button]:focus-visible:-outline-offset-2 [&>button]:focus-visible:outline-white"
            />
          </div>
        ) : null}
      </header>
      <SortableContext items={cardIds} strategy={verticalListSortingStrategy}>
        {/* The side padding leaves room for the outline of a card: the list clips its content. */}
        <ul
          aria-label={t('list.cardsLabel', { title: list.title })}
          className="relative -mx-1.5 mt-1.5 flex min-h-2 flex-col gap-2.5 overflow-y-auto px-1.5 py-1 [scrollbar-width:thin]"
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
      {cards.length === 0 && totalCards > 0 ? (
        <p className="relative px-3.5 py-1 text-sm text-muted">{t('list.emptyFiltered')}</p>
      ) : cards.length === 0 && !permissions.canWriteCard ? (
        <p className="relative px-3.5 py-1 text-sm text-muted">{t('list.empty')}</p>
      ) : null}
      {permissions.canWriteCard ? (
        <div className="relative shrink-0 pt-1 pb-1">
          <AddCardForm
            listId={list.id}
            openSignal={addCardSignal}
            createCard={actions.createCard}
          />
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
    previous.isDropTarget === next.isDropTarget &&
    previous.addCardSignal === next.addCardSignal &&
    previous.lookups === next.lookups &&
    previous.permissions === next.permissions &&
    previous.actions === next.actions,
);

/** Floating copy shown while a list is dragged (`DragOverlay`). */
export function ListDragPreview({
  list,
  cards,
}: {
  list: ListDto;
  /** The first ones only hint at the content. */
  cards: readonly CardSummaryDto[];
}) {
  return (
    <div data-tone={list.color} className="cursor-grabbing motion-safe:rotate-2">
      <div className={cn(LIST_BAR, 'pr-3.5 shadow-float')}>
        <p className="line-clamp-2 min-w-0 flex-1 break-words">{list.title}</p>
        <span className="shrink-0 tabular-nums">{cards.length}</span>
      </div>
      <div className="mt-2.5 flex flex-col gap-2.5">
        {cards.slice(0, 3).map((card) => (
          <p
            key={card.id}
            className="truncate rounded-[10px] bg-tone-soft px-3.5 py-3 text-[15px] font-semibold text-ink"
          >
            {card.title}
          </p>
        ))}
      </div>
    </div>
  );
}
