import { useRouteError } from 'react-router';
import { Button } from '../components/ui/Button';
import { useT } from '../i18n/I18nProvider';

/** Fallback for render errors and failed lazy chunks (e.g. after a deploy): offers a reload. */
export function RouteErrorPage() {
  const t = useT();
  useRouteError();
  return (
    <main className="mx-auto flex min-h-full max-w-xl flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-2xl font-semibold text-slate-900">{t('errors.UNKNOWN')}</h1>
      <Button onClick={() => window.location.reload()}>{t('common.retry')}</Button>
    </main>
  );
}
