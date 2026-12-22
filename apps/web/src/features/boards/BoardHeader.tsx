import {
  BOARD_COLORS,
  type BoardColor,
  type BoardDto,
  createBoardSchema,
  LIMITS,
} from '@taskflow/shared';
import { type ReactNode, type Ref, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/Button';
import { ColorPicker } from '../../components/ui/ColorPicker';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Dropdown, type DropdownItem } from '../../components/ui/Dropdown';
import { PlusIcon } from '../../components/ui/icons';
import { Modal } from '../../components/ui/Modal';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import type { BoardJoinState } from '../realtime/board-rooms';
import { ConnectionIndicator } from '../realtime/ConnectionIndicator';
import { useWorkspace } from '../workspaces/queries';
import { ActivityIcon, DotsIcon, FilterIcon, SearchIcon } from './icons';
import { EditableTitle } from './TitleEditor';
import type { BoardPermissions } from './types';

const boardTitleSchema = createBoardSchema.pick({ title: true });

const ICON_BUTTON =
  'relative inline-flex size-10 shrink-0 items-center justify-center rounded-[10px] text-ink transition-colors hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';

function ToggleButton({
  buttonRef,
  label,
  expanded,
  controls,
  onClick,
  children,
}: {
  buttonRef?: Ref<HTMLButtonElement>;
  label: string;
  expanded: boolean;
  controls: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={label}
      title={label}
      aria-expanded={expanded}
      aria-controls={expanded ? controls : undefined}
      onClick={onClick}
      className={cn(ICON_BUTTON, expanded && 'bg-sunken')}
    >
      {children}
    </button>
  );
}

export interface BoardHeaderProps {
  board: BoardDto;
  permissions: BoardPermissions;
  /** Live-update state of this board (ConnectionIndicator, US-RT-03 AC2). */
  joinState: BoardJoinState;
  /** Avatars of the people with the board open (US-RT-05). */
  viewers: ReactNode;
  onRename: (title: string) => void;
  onChangeColor: (color: BoardColor) => void;
  /** Resolves after the board is gone; rejects (already toasted) to keep the dialog open. */
  onDelete: () => Promise<void>;
  /** Filter bar (US-SEARCH-01): open state, its element id, active groups. */
  filterOpen: boolean;
  filterBarId: string;
  activeFilters: number;
  onToggleFilter: () => void;
  /** Activity side panel (US-ACT-01): open state, its element id, the toggle. */
  activityOpen: boolean;
  activityPanelId: string;
  onToggleActivity: () => void;
  activityToggleRef: Ref<HTMLButtonElement>;
  onShowShortcuts: () => void;
  /** `null` when there is no list yet or the user may not add cards. */
  onAddCard: (() => void) | null;
}

/**
 * Workspace name over the board name, then who is here and what can be done. One primary button
 * ("Add a card"); everything else is a quiet icon (spec 6.5).
 */
export function BoardHeader({
  board,
  permissions,
  joinState,
  viewers,
  onRename,
  onChangeColor,
  onDelete,
  filterOpen,
  filterBarId,
  activeFilters,
  onToggleFilter,
  activityOpen,
  activityPanelId,
  onToggleActivity,
  activityToggleRef,
  onShowShortcuts,
  onAddCard,
}: BoardHeaderProps) {
  const t = useT();
  const workspace = useWorkspace(board.workspaceId).data;
  const [colorOpen, setColorOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const items: DropdownItem[] = [
    { key: 'shortcuts', label: t('shortcuts.title'), onSelect: onShowShortcuts },
  ];
  if (permissions.canUpdateBoard) {
    items.push({ key: 'color', label: t('board.changeColor'), onSelect: () => setColorOpen(true) });
  }
  if (permissions.canDeleteBoard) {
    items.push({
      key: 'delete',
      label: t('board.delete'),
      tone: 'danger',
      onSelect: () => setDeleteOpen(true),
      separatorBefore: true,
    });
  }

  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3 px-4 pt-4 pb-4 sm:px-8 sm:pt-6 sm:pb-5">
      <div className="min-w-0 flex-[1_1_18rem]">
        <Link
          to={`/w/${board.workspaceId}`}
          title={t('board.backToWorkspace')}
          className="inline-flex max-w-full items-center gap-2 rounded text-sm text-muted hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <span
            aria-hidden="true"
            data-tone={board.color}
            className="size-2.5 shrink-0 rounded-[3px] bg-tone"
          />
          <span className="truncate">{workspace?.name ?? t('board.backToWorkspace')}</span>
        </Link>
        <EditableTitle
          as="h1"
          value={board.title}
          canEdit={permissions.canUpdateBoard}
          onSave={onRename}
          label={t('board.titleLabel')}
          hint={t('board.renameHint')}
          schema={boardTitleSchema}
          maxLength={LIMITS.boardTitle}
          className="text-[26px] leading-tight font-bold tracking-tight text-ink sm:text-[32px]"
        />
      </div>
      <div className="flex max-w-full flex-1 flex-wrap items-center justify-end gap-x-2 gap-y-2 sm:flex-none">
        <ConnectionIndicator joinState={joinState} />
        <div className="mr-auto sm:mr-1">{viewers}</div>
        <div className="flex items-center gap-0.5 sm:gap-1">
          <ToggleButton
            label={
              activeFilters > 0
                ? t('filter.toggleActive', { count: activeFilters })
                : t('filter.toggle')
            }
            expanded={filterOpen}
            controls={filterBarId}
            onClick={onToggleFilter}
          >
            <FilterIcon width={20} height={20} />
            {activeFilters > 0 ? (
              <span
                aria-hidden="true"
                className="absolute top-0.5 right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand px-1 text-[11px] leading-none font-bold text-white"
              >
                {activeFilters}
              </span>
            ) : null}
          </ToggleButton>
          <Link
            to={`/w/${board.workspaceId}/search`}
            aria-label={t('search.openFromBoard')}
            title={t('search.openFromBoard')}
            className={ICON_BUTTON}
          >
            <SearchIcon width={20} height={20} />
          </Link>
          <ToggleButton
            buttonRef={activityToggleRef}
            label={activityOpen ? t('activity.close') : t('activity.open')}
            expanded={activityOpen}
            controls={activityPanelId}
            onClick={onToggleActivity}
          >
            <ActivityIcon width={20} height={20} />
          </ToggleButton>
          <Dropdown
            label={t('board.menu')}
            showChevron={false}
            trigger={<DotsIcon width={20} height={20} />}
            items={items}
            className="[&>button]:size-10"
          />
        </div>
        {onAddCard ? (
          // Phones: the plus sign alone, so that the header keeps to two rows.
          <Button
            onClick={onAddCard}
            aria-keyshortcuts="n"
            title={t('card.add')}
            className="h-11 rounded-[10px] max-sm:w-11 max-sm:px-0! sm:px-5"
          >
            <PlusIcon width={20} height={20} className="sm:hidden" />
            <span className="max-sm:sr-only">{t('card.add')}</span>
          </Button>
        ) : null}
      </div>
      <Modal
        open={colorOpen}
        onClose={() => setColorOpen(false)}
        title={t('board.colorDialogTitle')}
        description={t('board.colorDialogDescription')}
        size="sm"
      >
        <ColorPicker
          label={t('board.colorDialogTitle')}
          colors={BOARD_COLORS}
          value={board.color}
          onChange={onChangeColor}
          labelFor={(color) => t(`board.colors.${color}`)}
        />
      </Modal>
      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={onDelete}
        title={t('board.deleteTitle', { title: board.title })}
        message={t('board.deleteMessage')}
        confirmLabel={t('board.deleteConfirm')}
      />
    </div>
  );
}
