import { Link } from 'react-router';
import { useT } from '../i18n/I18nProvider';

export function NotFoundPage() {
  const t = useT();
  return (
    <main className="mx-auto flex min-h-full max-w-xl flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-3xl font-semibold">{t('notFound.title')}</h1>
      <p className="text-slate-600">{t('notFound.description')}</p>
      <Link to="/w" className="rounded-md bg-blue-600 px-4 py-2 text-white hover:bg-blue-700">
        {t('common.backHome')}
      </Link>
    </main>
  );
}
