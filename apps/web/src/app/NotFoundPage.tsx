import { LostCardIllustration } from '../components/ui/illustrations';
import { useT } from '../i18n/I18nProvider';
import { ErrorPage, HomeLink } from './ErrorPage';

/** `*` route and router-level 404 responses. */
export function NotFoundPage() {
  const t = useT();
  return (
    <ErrorPage
      illustration={<LostCardIllustration />}
      title={t('notFound.title')}
      description={t('notFound.description')}
      actions={<HomeLink />}
    />
  );
}
