import { isRouteErrorResponse, useRouteError } from 'react-router';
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
  const serverError = isRouteErrorResponse(error) && error.status >= 500;
  return (
    <ErrorPage
      code={serverError ? '500' : undefined}
      title={t('errorPage.serverTitle')}
      description={t('errorPage.serverDescription')}
      actions={
        <>
          <ReloadButton />
          <HomeLink />
        </>
      }
    />
  );
}
