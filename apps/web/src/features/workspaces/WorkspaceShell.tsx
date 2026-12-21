import type { WorkspaceDto } from '@taskflow/shared';
import { type ReactNode } from 'react';
import { Link, NavLink, useParams } from 'react-router';
import { ErrorState, isMissingResource, NotFoundState } from '../../components/ui/QueryStates';
import { WorkspacePageSkeleton } from '../../components/ui/Skeleton';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { useWorkspace } from './queries';
import { RoleBadge } from './RoleBadge';

function TabLink({ to, end, children }: { to: string; end?: boolean; children: ReactNode }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cn(
          'border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-brand',
          isActive ? 'border-brand text-brand-ink' : 'border-transparent text-ink hover:text-ink',
        )
      }
    >
      {children}
    </NavLink>
  );
}

/**
 * Loads `:workspaceId` and renders the workspace header (name, role, tabs) above `children`.
 * Non-members and unknown ids both answer 404, which shows the same not-found state (US-WS-08).
 */
export function WorkspaceShell({ children }: { children: (workspace: WorkspaceDto) => ReactNode }) {
  const t = useT();
  const { workspaceId = '' } = useParams();
  const query = useWorkspace(workspaceId);

  if (query.isPending) {
    return <WorkspacePageSkeleton />;
  }
  if (query.isError) {
    if (isMissingResource(query.error)) {
      return (
        <NotFoundState
          action={
            <Link to="/w" className="text-sm font-medium text-brand-ink hover:underline">
              {t('workspace.nav.allWorkspaces')}
            </Link>
          }
        />
      );
    }
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        title={t('workspace.loadFailed')}
      />
    );
  }

  const workspace = query.data;
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6 sm:px-6">
      <header className="flex flex-col gap-3">
        <Link
          to="/w"
          className="w-fit text-sm text-ink hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-brand"
        >
          {t('workspace.nav.allWorkspaces')}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-2xl font-semibold text-ink">{workspace.name}</h1>
          <RoleBadge role={workspace.myRole} />
        </div>
        {workspace.description ? (
          <p className="max-w-2xl whitespace-pre-line break-words text-sm text-ink">
            {workspace.description}
          </p>
        ) : null}
        <nav
          aria-label={t('workspace.nav.label')}
          className="-mb-px flex gap-1 border-b border-line"
        >
          <TabLink to={`/w/${workspace.id}`} end>
            {t('workspace.nav.boards')}
          </TabLink>
          <TabLink to={`/w/${workspace.id}/search`}>{t('workspace.nav.search')}</TabLink>
          <TabLink to={`/w/${workspace.id}/settings`}>{t('workspace.nav.settings')}</TabLink>
        </nav>
      </header>
      {children(workspace)}
    </div>
  );
}
