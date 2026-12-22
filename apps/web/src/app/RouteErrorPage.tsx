import { isRouteErrorResponse, useRouteError } from 'react-router';
import { BrokenBoardIllustration } from '../components/ui/illustrations';
import { useT } from '../i18n/I18nProvider';
import { ErrorPage, HomeLink, ReloadButton } from './ErrorPage';
import { NotFoundPage } from './NotFoundPage';

/** Fallback for render errors and failed lazy chunks (e.g. after a deploy): offers a reload. */
export function RouteErrorPage() {
  const t = useT();
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) {
    return <NotFoundPage />;
  }
  return (
    <ErrorPage
      illustration={<BrokenBoardIllustration />}
      title={t('errorPage.serverTitle')}
      description={t('errorPage.serverDescription')}
      actions={
        <>
          <ReloadButton />
          <HomeLink secondary />
        </>
      }
    />
  );
}
