import { Link } from 'react-router';
import { buttonClass } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { InvitationIllustration } from '../../components/ui/illustrations';
import { Page, PageTitle } from '../../components/ui/Page';
import { ErrorState } from '../../components/ui/QueryStates';
import { RowsSkeleton } from '../../components/ui/Skeleton';
import { useT } from '../../i18n/I18nProvider';
import { useDocumentTitle } from '../../lib/use-document-title';
import { MyInvitationsList } from './MyInvitationsList';
import { useMyInvitations } from './queries';

/** `/invitations`: every pending invitation sent to my email. */
export function MyInvitationsPage() {
  const t = useT();
  const query = useMyInvitations();
  useDocumentTitle(t('invitation.mine.title'));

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
        icon={<InvitationIllustration />}
        title={t('invitation.mine.empty.title')}
        description={t('invitation.mine.empty.description')}
        action={
          <Link to="/w" className={buttonClass({ variant: 'secondary' })}>
            {t('workspace.nav.allWorkspaces')}
          </Link>
        }
      />
    );
  } else {
    content = <MyInvitationsList invitations={query.data} />;
  }

  return (
    <Page>
      <PageTitle>{t('invitation.mine.title')}</PageTitle>
      {content}
    </Page>
  );
}
