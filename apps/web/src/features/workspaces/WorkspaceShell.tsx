import type { WorkspaceDto } from '@taskflow/shared';
import { type ReactNode } from 'react';
import { Link, NavLink, useParams } from 'react-router';
import { ErrorState, isMissingResource, NotFoundState } from '../../components/ui/QueryStates';
import { WorkspacePageSkeleton } from '../../components/ui/Skeleton';
import { Page, PageTitle } from '../../components/ui/Page';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { useDocumentTitle } from '../../lib/use-document-title';
import { useWorkspace } from './queries';

function TabLink({ to, end, children }: { to: string; end?: boolean; children: ReactNode }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cn(
          '-mb-px inline-flex h-11 items-center border-b-[3px] text-base focus-visible:outline-2 focus-visible:outline-brand',
          isActive
            ? 'border-brand font-semibold text-ink'
            : 'border-transparent font-medium text-muted hover:text-ink',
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
export function WorkspaceShell({
  children,
  action,
}: {
  children: (workspace: WorkspaceDto) => ReactNode;
  /** Main action of the page, on the right of the workspace name. */
  action?: ReactNode;
}) {
  const t = useT();
  const { workspaceId = '' } = useParams();
  const query = useWorkspace(workspaceId);
  useDocumentTitle(query.data?.name ?? null);

  if (query.isPending) {
    return <WorkspacePageSkeleton />;
  }
  if (query.isError) {
    if (isMissingResource(query.error)) {
      return (
        <NotFoundState
          action={
            <Link
              to="/w"
              className="font-semibold text-brand-ink underline-offset-2 hover:underline"
            >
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
    <Page>
      <header>
        <Link
          to="/w"
          className="text-[15px] text-muted underline-offset-2 hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-brand"
        >
          {t('workspace.nav.allWorkspaces')}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <PageTitle>{workspace.name}</PageTitle>
            {workspace.description ? (
              <p className="mt-2 max-w-2xl text-[15px] leading-relaxed break-words whitespace-pre-line text-muted">
                {workspace.description}
              </p>
            ) : null}
          </div>
          {action}
        </div>
        <nav aria-label={t('workspace.nav.label')} className="mt-5 flex gap-6 border-b border-line">
          <TabLink to={`/w/${workspace.id}`} end>
            {t('workspace.nav.boards')}
          </TabLink>
          <TabLink to={`/w/${workspace.id}/search`}>{t('workspace.nav.search')}</TabLink>
          <TabLink to={`/w/${workspace.id}/settings`}>{t('workspace.nav.settings')}</TabLink>
        </nav>
      </header>
      {children(workspace)}
    </Page>
  );
}
