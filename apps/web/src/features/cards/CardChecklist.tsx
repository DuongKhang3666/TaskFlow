import { closestCenter, DndContext, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  type CardDetailDto,
  type ChecklistItemDto,
  createChecklistItemSchema,
  LIMITS,
} from '@taskflow/shared';
import { memo, useCallback, useId, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '../../components/ui/Button';
import { CloseIcon } from '../../components/ui/icons';
import { Input } from '../../components/ui/Input';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { zodFormResolver } from '../../lib/form';
import { createMutationId } from '../../lib/mutation-registry';
import { computeAfterId, reorderWithin } from '../boards/dnd/compute-after-id';
import { useSortableSensors } from '../boards/dnd/sensors';
import { GripIcon } from '../boards/icons';
import { DrawnCheckIcon, useJustTurnedOn } from '../boards/motion/DrawnCheckIcon';
import { TitleEditor } from '../boards/TitleEditor';
import { checklistCounts } from './checklist-cache';
import {
  useCreateChecklistItem,
  useDeleteChecklistItem,
  useMoveChecklistItem,
  useUpdateChecklistItem,
} from './use-checklist-mutations';

const itemTitleSchema = createChecklistItemSchema.pick({ title: true });

/** Items are only dragged up and down. */
const verticalOnly = ({
  transform,
}: {
  transform: { x: number; y: number; scaleX: number; scaleY: number };
}) => ({
  ...transform,
  x: 0,
});

/**
 * Checklist of the card modal (US-CARD-06): progress, tick, inline rename, reorder (mouse, touch,
 * keyboard) and delete, plus an input that adds one item after another with Enter. Everything is
 * optimistic; changes of others arrive as the whole list (`checklist:changed`).
 */
export function CardChecklist({
  boardId,
  detail,
  canWrite,
  onDraggingChange,
}: {
  boardId: string;
  detail: CardDetailDto;
  canWrite: boolean;
  /** Escape cancels a keyboard drag: the modal must not take it as "close". */
  onDraggingChange: (dragging: boolean) => void;
}) {
  const t = useT();
  const headingId = useId();
  const cardId = detail.id;
  const items = detail.checklist;
  const { checklistTotal: total, checklistDone: done } = checklistCounts(items);
  const progressText = `${done}/${total}`;
  const { mutate: createItem } = useCreateChecklistItem(boardId);
  const { mutate: updateItem } = useUpdateChecklistItem(boardId);
  const { mutate: moveItem } = useMoveChecklistItem(boardId);
  const { mutate: deleteItem } = useDeleteChecklistItem(boardId);
  const inputRef = useRef<HTMLDivElement>(null);

  const sensors = useSortableSensors();
  const ids = useMemo(() => items.map((item) => item.id), [items]);
  /** Order on screen between the drop and the optimistic cache update (a tick later). */
  const [dropped, setDropped] = useState<{
    items: readonly ChecklistItemDto[];
    ids: readonly string[];
  } | null>(null);
  const order = dropped?.items === items ? dropped.ids : ids;
  /** dnd-kit wants a mutable array, and a stable one: a new one re-renders every row. */
  const sortableIds = useMemo(() => [...order], [order]);
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const titleOf = useCallback((id: string | number) => byId.get(String(id))?.title ?? '', [byId]);

  const accessibility = useMemo(
    () => ({
      screenReaderInstructions: { draggable: t('checklist.dnd.instructions') },
      announcements: {
        onDragStart: ({ active }: { active: { id: string | number } }) =>
          t('checklist.dnd.pickedUp', { title: titleOf(active.id) }),
        onDragOver: ({
          active,
          over,
        }: {
          active: { id: string | number };
          over: { id: string | number } | null;
        }) =>
          over && over.id !== active.id
            ? t('checklist.dnd.over', { title: titleOf(active.id), target: titleOf(over.id) })
            : undefined,
        onDragEnd: ({ active }: { active: { id: string | number } }) =>
          t('checklist.dnd.dropped', { title: titleOf(active.id) }),
        onDragCancel: ({ active }: { active: { id: string | number } }) =>
          t('checklist.dnd.cancelled', { title: titleOf(active.id) }),
      },
    }),
    [t, titleOf],
  );

  const endDrag = () => {
    // After the Escape that cancelled the drag has reached every listener.
    setTimeout(() => onDraggingChange(false), 0);
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    endDrag();
    const activeId = String(active.id);
    if (!over || over.id === active.id) {
      return;
    }
    const next = reorderWithin(ids, activeId, String(over.id));
    const afterItemId = computeAfterId(next, activeId);
    if (afterItemId === computeAfterId(ids, activeId)) {
      return;
    }
    setDropped({ items, ids: next });
    moveItem({ mutationId: createMutationId(), cardId, itemId: activeId, afterItemId });
  };

  const onToggle = useCallback(
    (item: ChecklistItemDto) =>
      updateItem({
        mutationId: createMutationId(),
        cardId,
        itemId: item.id,
        input: { done: !item.done },
      }),
    [updateItem, cardId],
  );
  const onRename = useCallback(
    (item: ChecklistItemDto, title: string) =>
      updateItem({ mutationId: createMutationId(), cardId, itemId: item.id, input: { title } }),
    [updateItem, cardId],
  );
  const onDelete = useCallback(
    (item: ChecklistItemDto, row: Element | null) => {
      // The pressed button goes away: on to the next item, the previous one, or the add field.
      const neighbour = row?.nextElementSibling ?? row?.previousElementSibling ?? inputRef.current;
      neighbour?.querySelector('input')?.focus();
      deleteItem({ mutationId: createMutationId(), cardId, itemId: item.id, done: item.done });
    },
    [deleteItem, cardId],
  );

  if (total === 0 && !canWrite) {
    return null;
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={headingId} className="text-[17px] font-semibold text-ink">
          {t('checklist.title')}
        </h3>
        {total > 0 ? (
          <span
            className={cn(
              'text-[15px] font-semibold tabular-nums',
              done === total ? 'text-success-ink' : 'text-muted',
            )}
          >
            <span aria-hidden="true">{progressText}</span>
            <span className="sr-only">{t('checklist.progressLabel', { done, total })}</span>
          </span>
        ) : null}
      </div>
      {total > 0 ? (
        <div
          role="progressbar"
          aria-label={t('checklist.progress')}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          aria-valuetext={t('checklist.progressLabel', { done, total })}
          className="h-1.5 overflow-hidden rounded-full bg-sunken"
        >
          <div
            className={cn(
              'h-full w-full origin-left rounded-full transition-[transform,background-color] duration-200',
              done === total ? 'bg-success' : 'bg-brand',
            )}
            style={{ transform: `scaleX(${done / total})` }}
          />
        </div>
      ) : null}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[verticalOnly]}
        accessibility={accessibility}
        onDragStart={() => onDraggingChange(true)}
        onDragEnd={onDragEnd}
        onDragCancel={endDrag}
      >
        <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
          <ul aria-label={t('checklist.title')} className="-mx-2 flex flex-col empty:hidden">
            {order.map((id) => {
              const item = byId.get(id);
              return item ? (
                <ChecklistRow
                  key={id}
                  item={item}
                  canWrite={canWrite}
                  onToggle={onToggle}
                  onRename={onRename}
                  onDelete={onDelete}
                />
              ) : null;
            })}
          </ul>
        </SortableContext>
      </DndContext>
      {canWrite ? (
        <div ref={inputRef}>
          {total >= LIMITS.checklistItems ? (
            <p className="text-sm text-muted">
              {t('checklist.full', { max: LIMITS.checklistItems })}
            </p>
          ) : (
            <AddItemForm
              onAdd={(title, onFailed) =>
                createItem({
                  mutationId: createMutationId(),
                  cardId,
                  id: crypto.randomUUID(),
                  title,
                  onFailed,
                })
              }
            />
          )}
        </div>
      ) : null}
    </section>
  );
}

const ROW_BUTTON =
  'inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand [@media(hover:none)]:opacity-100';

const ChecklistRow = memo(function ChecklistRow({
  item,
  canWrite,
  onToggle,
  onRename,
  onDelete,
}: {
  item: ChecklistItemDto;
  canWrite: boolean;
  onToggle: (item: ChecklistItemDto) => void;
  onRename: (item: ChecklistItemDto, title: string) => void;
  onDelete: (item: ChecklistItemDto, row: Element | null) => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const justDone = useJustTurnedOn(item.done);
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id, disabled: !canWrite || editing });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'group relative flex items-start gap-2.5 rounded-lg px-2 py-1 hover:bg-sunken',
        isDragging && 'z-10 bg-raised shadow-float hover:bg-raised',
      )}
    >
      <span className="relative my-1.5 inline-flex size-5 shrink-0">
        <input
          type="checkbox"
          checked={item.done}
          disabled={!canWrite}
          onChange={() => onToggle(item)}
          aria-label={item.title}
          className="peer size-5 cursor-pointer appearance-none rounded-md border-2 border-line-strong bg-raised transition-colors checked:border-success checked:bg-success focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed"
        />
        {item.done ? (
          <DrawnCheckIcon
            animate={justDone}
            className="pointer-events-none absolute inset-0.5 text-white"
          />
        ) : null}
      </span>
      {editing ? (
        <div className="min-w-0 flex-1">
          <TitleEditor
            initialValue={item.title}
            label={t('checklist.itemLabel')}
            schema={itemTitleSchema}
            maxLength={LIMITS.checklistItemTitle}
            onSubmit={(title) => onRename(item, title)}
            onDone={() => setEditing(false)}
          />
        </div>
      ) : canWrite ? (
        <button
          type="button"
          title={t('checklist.renameHint')}
          onClick={() => setEditing(true)}
          className={cn(
            'min-w-0 flex-1 cursor-text rounded py-1 text-left text-[15px] leading-6 break-words focus-visible:outline-2 focus-visible:outline-brand',
            item.done ? 'text-muted line-through' : 'text-ink',
          )}
        >
          {item.title}
        </button>
      ) : (
        <span
          className={cn(
            'min-w-0 flex-1 py-1 text-[15px] leading-6 break-words',
            item.done ? 'text-muted line-through' : 'text-ink',
          )}
        >
          {item.title}
        </span>
      )}
      {canWrite && !editing ? (
        <>
          <button
            type="button"
            onClick={(event) => onDelete(item, event.currentTarget.closest('li'))}
            aria-label={t('checklist.delete', { title: item.title })}
            title={t('common.delete')}
            className={cn(ROW_BUTTON, 'hover:text-danger-ink')}
          >
            <CloseIcon />
          </button>
          <button
            ref={setActivatorNodeRef}
            type="button"
            {...attributes}
            {...listeners}
            aria-roledescription={t('checklist.dnd.role')}
            aria-label={t('checklist.move', { title: item.title })}
            title={t('checklist.move', { title: item.title })}
            className={cn(ROW_BUTTON, 'cursor-grab touch-manipulation')}
          >
            <GripIcon />
          </button>
        </>
      ) : null}
    </li>
  );
});

/** Enter adds the item, empties the field and keeps the focus for the next one. */
function AddItemForm({
  onAdd,
}: {
  onAdd: (title: string, onFailed: (title: string) => void) => void;
}) {
  const t = useT();
  const { register, handleSubmit, reset, setFocus, getValues, setValue, formState } = useForm<{
    title: string;
  }>({
    resolver: zodFormResolver(itemTitleSchema),
    defaultValues: { title: '' },
  });
  const submit = handleSubmit(({ title }) => {
    reset({ title: '' });
    setFocus('title');
    onAdd(title, (failed) => {
      if (getValues('title').trim() === '') {
        setValue('title', failed);
      }
    });
  });
  return (
    <form
      noValidate
      onSubmit={(event) => void submit(event)}
      className="flex items-start gap-2.5"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && getValues('title') !== '') {
          event.preventDefault();
          event.stopPropagation(); // empties the field, the modal stays
          reset({ title: '' });
        }
      }}
    >
      <div className="min-w-0 flex-1">
        <Input
          label={t('checklist.itemLabel')}
          hideLabel
          placeholder={t('checklist.addPlaceholder')}
          maxLength={LIMITS.checklistItemTitle}
          autoComplete="off"
          enterKeyHint="done"
          error={formState.errors.title?.type === 'too_big' ? formState.errors.title : undefined}
          {...register('title')}
        />
      </div>
      <Button type="submit" variant="secondary" className="shrink-0">
        {t('checklist.add')}
      </Button>
    </form>
  );
}
