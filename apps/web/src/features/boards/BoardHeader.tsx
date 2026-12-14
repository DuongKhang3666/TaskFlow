import {
  BOARD_COLORS,
  type BoardColor,
  type BoardDto,
  createBoardSchema,
  LIMITS,
} from '@taskflow/shared';
import { type Ref, useState } from 'react';
import { Link } from 'react-router';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Dropdown, type DropdownItem } from '../../components/ui/Dropdown';
import { Modal } from '../../components/ui/Modal';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import type { BoardJoinState } from '../realtime/board-rooms';
import { ConnectionIndicator } from '../realtime/ConnectionIndicator';
import { BOARD_COLOR_CLASSES } from './colors';
import { ActivityIcon, ArrowLeftIcon, DotsIcon, SearchIcon } from './icons';
import { EditableTitle } from './TitleEditor';
import type { BoardPermissions } from './types';

const boardTitleSchema = createBoardSchema.pick({ title: true });

function BoardColorDialog({
  open,
  current,
  onClose,
  onSelect,
}: {
  open: boolean;
  current: BoardColor;
  onClose: () => void;
  onSelect: (color: BoardColor) => void;
}) {
  const t = useT();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('board.colorDialogTitle')}
      description={t('board.colorDialogDescription')}
      size="sm"
    >
      <ul className="grid grid-cols-4 gap-3">
        {BOARD_COLORS.map((color) => (
          <li key={color}>
            <button
              type="button"
              aria-pressed={color === current}
              onClick={() => {
                onSelect(color);
                onClose();
              }}
              className={cn(
                'flex w-full flex-col items-center gap-1 rounded-md p-1 text-xs text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600',
                color === current && 'bg-slate-100 font-semibold',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'h-8 w-full rounded',
                  BOARD_COLOR_CLASSES[color].swatch,
                  color === current && 'ring-2 ring-slate-900 ring-offset-2',
                )}
              />
              {t(`board.colors.${color}`)}
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

export interface BoardHeaderProps {
  board: BoardDto;
  permissions: BoardPermissions;
  /** Live-update state of this board (ConnectionIndicator, US-RT-03 AC2). */
  joinState: BoardJoinState;
  onRename: (title: string) => void;
  onChangeColor: (color: BoardColor) => void;
  /** Resolves after the board is gone; rejects (already toasted) to keep the dialog open. */
  onDelete: () => Promise<void>;
  /** Activity side panel (US-ACT-01): open state, its element id, the toggle. */
  activityOpen: boolean;
  activityPanelId: string;
  onToggleActivity: () => void;
  activityToggleRef: Ref<HTMLButtonElement>;
}

/** Title (inline rename when allowed), color, link back to the workspace, board menu. */
export function BoardHeader({
  board,
  permissions,
  joinState,
  onRename,
  onChangeColor,
  onDelete,
  activityOpen,
  activityPanelId,
  onToggleActivity,
  activityToggleRef,
}: BoardHeaderProps) {
  const t = useT();
  const [colorOpen, setColorOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const items: DropdownItem[] = [];
  if (permissions.canUpdateBoard) {
    items.push({ key: 'color', label: t('board.changeColor'), onSelect: () => setColorOpen(true) });
  }
  if (permissions.canDeleteBoard) {
    items.push({
      key: 'delete',
      label: t('board.delete'),
      tone: 'danger',
      onSelect: () => setDeleteOpen(true),
      separatorBefore: items.length > 0,
    });
  }

  return (
    <div className="flex items-center gap-2 border-b border-black/5 bg-white/70 px-3 py-2 sm:px-4">
      <Link
        to={`/w/${board.workspaceId}`}
        aria-label={t('board.backToWorkspace')}
        title={t('board.backToWorkspace')}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-slate-700 hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        <ArrowLeftIcon />
      </Link>
      <span
        aria-hidden="true"
        className={cn('size-4 shrink-0 rounded', BOARD_COLOR_CLASSES[board.color].swatch)}
      />
      <div className="min-w-0 flex-1">
        <EditableTitle
          as="h1"
          value={board.title}
          canEdit={permissions.canUpdateBoard}
          onSave={onRename}
          label={t('board.titleLabel')}
          hint={t('board.renameHint')}
          schema={boardTitleSchema}
          maxLength={LIMITS.boardTitle}
          className="text-lg font-semibold text-slate-900"
        />
      </div>
      <ConnectionIndicator joinState={joinState} />
      <Link
        to={`/w/${board.workspaceId}/search`}
        aria-label={t('search.openFromBoard')}
        title={t('search.openFromBoard')}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-slate-700 hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        <SearchIcon />
      </Link>
      <button
        ref={activityToggleRef}
        type="button"
        aria-expanded={activityOpen}
        aria-controls={activityOpen ? activityPanelId : undefined}
        aria-label={activityOpen ? t('activity.close') : t('activity.open')}
        title={activityOpen ? t('activity.close') : t('activity.open')}
        onClick={onToggleActivity}
        className={cn(
          'inline-flex size-9 shrink-0 items-center justify-center rounded-md text-slate-700 hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-blue-600',
          activityOpen && 'bg-black/10',
        )}
      >
        <ActivityIcon />
      </button>
      {items.length > 0 ? (
        <Dropdown
          label={t('board.menu')}
          showChevron={false}
          trigger={<DotsIcon />}
          items={items}
        />
      ) : null}
      <BoardColorDialog
        open={colorOpen}
        current={board.color}
        onClose={() => setColorOpen(false)}
        onSelect={(color) => {
          if (color !== board.color) {
            onChangeColor(color);
          }
        }}
      />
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
