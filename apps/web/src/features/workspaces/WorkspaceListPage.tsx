import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { PlusIcon } from '../../components/ui/icons';
import { ErrorState } from '../../components/ui/QueryStates';
import { Spinner } from '../../components/ui/Spinner';
import { usePlural, useT } from '../../i18n/I18nProvider';
import { MyInvitationsList } from '../invitations/MyInvitationsList';
import { useMyInvitations } from '../invitations/queries';
import { CreateWorkspaceDialog } from './CreateWorkspaceDialog';
import { useWorkspaces } from './queries';
import { RoleBadge } from './RoleBadge';

/** `/w`: my workspaces (newest first) and the invitations waiting for me (US-WS-01, US-WS-02). */
export function WorkspaceListPage() {
  const t = useT();
  const plural = usePlural();
  const navigate = useNavigate();
  const workspaces = useWorkspaces();
  const invitations = useMyInvitations();
  const [creating, setCreating] = useState(false);

  const createButton = (
    <Button onClick={() => setCreating(true)}>
      <PlusIcon />
      {t('workspace.list.create')}
    </Button>
  );

  let content;
  if (workspaces.isPending) {
    content = (
      <div className="flex justify-center py-12">
        <Spinner size="lg" />
      </div>
    );
  } else if (workspaces.isError) {
    content = (
      <ErrorState
        error={workspaces.error}
        onRetry={() => void workspaces.refetch()}
        title={t('workspace.list.loadFailed')}
      />
    );
  } else if (workspaces.data.length === 0) {
    content = (
      <EmptyState
        title={t('workspace.list.empty.title')}
        description={t('workspace.list.empty.description')}
        action={createButton}
      />
    );
  } else {
    content = (
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {workspaces.data.map((workspace) => (
          <li key={workspace.id}>
            <Link
              to={`/w/${workspace.id}`}
              className="flex h-full flex-col gap-2 rounded-lg border border-slate-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <span className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-base font-semibold text-slate-900">
                  {workspace.name}
                </span>
                <RoleBadge role={workspace.myRole} />
              </span>
              {workspace.description ? (
                <span className="line-clamp-2 break-words text-sm text-slate-700">
                  {workspace.description}
                </span>
              ) : null}
              <span className="mt-auto pt-2 text-xs text-slate-600">
                {plural(workspace.memberCount, {
                  one: 'workspace.list.memberCount.one',
                  other: 'workspace.list.memberCount.other',
                })}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  const pending = invitations.data ?? [];
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-6 sm:px-6">
      {pending.length > 0 ? (
        <section aria-labelledby="pending-invitations" className="flex flex-col gap-3">
          <h2 id="pending-invitations" className="text-lg font-semibold text-slate-900">
            {t('invitation.mine.title')}
          </h2>
          <MyInvitationsList invitations={pending} />
        </section>
      ) : null}
      <section aria-labelledby="workspaces-heading" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h1 id="workspaces-heading" className="text-2xl font-semibold text-slate-900">
            {t('workspace.list.title')}
          </h1>
          {workspaces.data && workspaces.data.length > 0 ? createButton : null}
        </div>
        {content}
      </section>
      {creating ? (
        <CreateWorkspaceDialog
          onClose={() => setCreating(false)}
          onCreated={(workspaceId) => void navigate(`/w/${workspaceId}`)}
        />
      ) : null}
    </div>
  );
}
