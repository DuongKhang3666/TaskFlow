import { Link } from 'react-router';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/QueryStates';
import { RowsSkeleton } from '../../components/ui/Skeleton';
import { useT } from '../../i18n/I18nProvider';
import { MyInvitationsList } from './MyInvitationsList';
import { useMyInvitations } from './queries';

/** `/invitations`: every pending invitation sent to my email. */
export function MyInvitationsPage() {
  const t = useT();
  const query = useMyInvitations();

  let content;
  if (query.isPending) {
    content = <RowsSkeleton count={2} />;
  } else if (query.isError) {
    content = (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        title={t('invitation.mine.loadFailed')}
      />
    );
  } else if (query.data.length === 0) {
    content = (
      <EmptyState
        title={t('invitation.mine.empty.title')}
        description={t('invitation.mine.empty.description')}
        action={
          <Link
            to="/w"
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            {t('workspace.nav.allWorkspaces')}
          </Link>
        }
      />
    );
  } else {
    content = <MyInvitationsList invitations={query.data} />;
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6">
      <h1 className="text-2xl font-semibold text-slate-900">{t('invitation.mine.title')}</h1>
      {content}
    </div>
  );
}
