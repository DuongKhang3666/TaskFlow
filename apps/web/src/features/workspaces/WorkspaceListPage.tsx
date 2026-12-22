import { LIST_COLOR_CYCLE } from '@taskflow/shared';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { PlusIcon } from '../../components/ui/icons';
import { Page, PageTitle, SectionTitle } from '../../components/ui/Page';
import { ErrorState } from '../../components/ui/QueryStates';
import { CardGridSkeleton, TILE_GRID } from '../../components/ui/Skeleton';
import { usePlural, useT } from '../../i18n/I18nProvider';
import { useDocumentTitle } from '../../lib/use-document-title';
import { usePresence } from '../../lib/use-presence';
import { MyInvitationsList } from '../invitations/MyInvitationsList';
import { useMyInvitations } from '../invitations/queries';
import { CreateWorkspaceDialog } from './CreateWorkspaceDialog';
import { useWorkspaces } from './queries';
import { RoleLabel } from './RoleLabel';

/** `/w`: my workspaces (newest first) and the invitations waiting for me (US-WS-01, US-WS-02). */
export function WorkspaceListPage() {
  const t = useT();
  const plural = usePlural();
  const navigate = useNavigate();
  const workspaces = useWorkspaces();
  const invitations = useMyInvitations();
  const [creating, setCreating] = useState(false);
  const dialog = usePresence(creating);
  useDocumentTitle(t('workspace.list.title'));

  let content;
  if (workspaces.isPending) {
    content = <CardGridSkeleton />;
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
      />
    );
  } else {
    content = (
      <ul className={TILE_GRID}>
        {workspaces.data.map((workspace, index, all) => (
          // Counted from the oldest, so a new workspace never recolors the others.
          <li
            key={workspace.id}
            data-tone={LIST_COLOR_CYCLE[(all.length - 1 - index) % LIST_COLOR_CYCLE.length]}
          >
            <Link
              to={`/w/${workspace.id}`}
              className="flex h-full min-h-32 flex-col overflow-hidden rounded-xl bg-tone-soft transition-colors hover:bg-tone-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <span className="flex items-end bg-tone px-4 pt-8 pb-3 text-[19px] leading-snug font-bold text-white">
                <span className="min-w-0 break-words">{workspace.name}</span>
              </span>
              <span className="flex flex-1 flex-col gap-3 px-4 py-3 text-sm text-muted">
                {workspace.description ? (
                  <span className="line-clamp-2 text-[15px] leading-relaxed break-words text-ink">
                    {workspace.description}
                  </span>
                ) : null}
                <span className="mt-auto flex justify-between gap-3">
                  <span>
                    {plural(workspace.memberCount, {
                      one: 'workspace.list.memberCount.one',
                      other: 'workspace.list.memberCount.other',
                    })}
                  </span>
                  <RoleLabel role={workspace.myRole} />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  const pending = invitations.data ?? [];
  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <PageTitle>{t('workspace.list.title')}</PageTitle>
        <Button onClick={() => setCreating(true)}>
          <PlusIcon />
          {t('workspace.list.create')}
        </Button>
      </div>
      {pending.length > 0 ? (
        <section aria-labelledby="pending-invitations" className="flex flex-col gap-4">
          <SectionTitle id="pending-invitations">{t('invitation.mine.title')}</SectionTitle>
          <MyInvitationsList invitations={pending} />
        </section>
      ) : null}
      {pending.length > 0 && workspaces.data?.length !== 0 ? (
        <section aria-labelledby="joined-workspaces" className="flex flex-col gap-4">
          <SectionTitle id="joined-workspaces">{t('workspace.list.joined')}</SectionTitle>
          {content}
        </section>
      ) : (
        content
      )}
      {dialog.mounted ? (
        <CreateWorkspaceDialog
          open={creating}
          onClose={() => setCreating(false)}
          onCreated={(workspaceId) => void navigate(`/w/${workspaceId}`)}
        />
      ) : null}
    </Page>
  );
}
