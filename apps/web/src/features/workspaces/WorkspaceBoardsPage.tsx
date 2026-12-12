import { can } from '@taskflow/shared';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { PlusIcon } from '../../components/ui/icons';
import { ErrorState } from '../../components/ui/QueryStates';
import { Spinner } from '../../components/ui/Spinner';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { BOARD_COLOR_CLASSES } from './board-colors';
import { CreateBoardDialog } from './CreateBoardDialog';
import { useWorkspaceBoards } from './queries';
import { WorkspaceShell } from './WorkspaceShell';

/** `/w/:workspaceId`: boards of a workspace (US-BOARD-01 list side) with a "create board" dialog. */
export function WorkspaceBoardsPage() {
  return (
    <WorkspaceShell>
      {(workspace) => <Boards workspaceId={workspace.id} role={workspace.myRole} />}
    </WorkspaceShell>
  );
}

function Boards({
  workspaceId,
  role,
}: {
  workspaceId: string;
  role: 'OWNER' | 'ADMIN' | 'MEMBER';
}) {
  const t = useT();
  const format = useFormat();
  const navigate = useNavigate();
  const boards = useWorkspaceBoards(workspaceId);
  const [creating, setCreating] = useState(false);
  const canCreate = can(role, 'board:create');

  const createButton = canCreate ? (
    <Button onClick={() => setCreating(true)}>
      <PlusIcon />
      {t('workspace.boards.create')}
    </Button>
  ) : null;

  let content;
  if (boards.isPending) {
    content = (
      <div className="flex justify-center py-12">
        <Spinner size="lg" />
      </div>
    );
  } else if (boards.isError) {
    content = (
      <ErrorState
        error={boards.error}
        onRetry={() => void boards.refetch()}
        title={t('workspace.boards.loadFailed')}
      />
    );
  } else if (boards.data.length === 0) {
    content = (
      <EmptyState
        title={t('workspace.boards.empty.title')}
        description={t(
          canCreate ? 'workspace.boards.empty.description' : 'workspace.boards.empty.readOnly',
        )}
        action={createButton}
      />
    );
  } else {
    content = (
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {boards.data.map((board) => (
          <li key={board.id}>
            <Link
              to={`/b/${board.id}`}
              className="group flex h-full min-h-24 flex-col justify-between gap-4 rounded-lg border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <span
                className={`h-2 rounded-t-lg ${BOARD_COLOR_CLASSES[board.color]}`}
                aria-hidden="true"
              />
              <span className="px-4 text-base font-semibold break-words text-slate-900">
                {board.title}
              </span>
              <span className="px-4 pb-3 text-xs text-slate-600">
                {t('workspace.boards.createdAt', { date: format.date(board.createdAt) })}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section aria-labelledby="boards-heading" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 id="boards-heading" className="text-lg font-semibold text-slate-900">
          {t('workspace.boards.title')}
        </h2>
        {boards.data && boards.data.length > 0 ? createButton : null}
      </div>
      {content}
      {creating ? (
        <CreateBoardDialog
          workspaceId={workspaceId}
          onClose={() => setCreating(false)}
          onCreated={(boardId) => void navigate(`/b/${boardId}`)}
        />
      ) : null}
    </section>
  );
}
