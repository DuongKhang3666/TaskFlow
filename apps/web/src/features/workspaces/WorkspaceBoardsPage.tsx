import { can } from '@taskflow/shared';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { PlusIcon } from '../../components/ui/icons';
import { ErrorState } from '../../components/ui/QueryStates';
import { CardGridSkeleton, TILE_GRID } from '../../components/ui/Skeleton';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { usePresence } from '../../lib/use-presence';
import { CreateBoardDialog } from './CreateBoardDialog';
import { useWorkspace, useWorkspaceBoards } from './queries';
import { WorkspaceShell } from './WorkspaceShell';

/** `/w/:workspaceId`: boards of a workspace (US-BOARD-01 list side) with a "create board" dialog. */
export function WorkspaceBoardsPage() {
  const t = useT();
  const navigate = useNavigate();
  const { workspaceId = '' } = useParams();
  const role = useWorkspace(workspaceId).data?.myRole;
  const canCreate = role !== undefined && can(role, 'board:create');
  const [creating, setCreating] = useState(false);
  const dialog = usePresence(creating);

  return (
    <>
      <WorkspaceShell
        action={
          canCreate ? (
            <Button onClick={() => setCreating(true)}>
              <PlusIcon />
              {t('workspace.boards.create')}
            </Button>
          ) : null
        }
      >
        {(workspace) => <Boards workspaceId={workspace.id} canCreate={canCreate} />}
      </WorkspaceShell>
      {dialog.mounted ? (
        <CreateBoardDialog
          open={creating}
          workspaceId={workspaceId}
          onClose={() => setCreating(false)}
          onCreated={(boardId) => void navigate(`/b/${boardId}`)}
        />
      ) : null}
    </>
  );
}

function Boards({ workspaceId, canCreate }: { workspaceId: string; canCreate: boolean }) {
  const t = useT();
  const format = useFormat();
  const boards = useWorkspaceBoards(workspaceId);

  let content;
  if (boards.isPending) {
    content = <CardGridSkeleton />;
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
      />
    );
  } else {
    content = (
      <ul className={TILE_GRID}>
        {boards.data.map((board) => (
          <li key={board.id} data-tone={board.color}>
            <Link
              to={`/b/${board.id}`}
              className="flex h-full min-h-32 flex-col overflow-hidden rounded-xl bg-tone-soft transition-colors hover:bg-tone-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <span className="flex flex-1 items-end bg-tone px-4 pt-8 pb-3 text-[19px] leading-snug font-bold text-white">
                <span className="min-w-0 break-words">{board.title}</span>
              </span>
              <span className="px-4 py-3 text-sm text-muted">
                {t('workspace.boards.createdAt', { date: format.date(board.createdAt) })}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section aria-labelledby="boards-heading">
      <h2 id="boards-heading" className="sr-only">
        {t('workspace.boards.title')}
      </h2>
      {content}
    </section>
  );
}
