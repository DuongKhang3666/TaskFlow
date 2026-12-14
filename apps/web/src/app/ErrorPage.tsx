import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/ui/Button';
import { useT } from '../i18n/I18nProvider';

/** Full-height centered page for 404 / 500 outcomes (outside the signed-in layout). */
export function ErrorPage({
  code,
  title,
  description,
  actions,
}: {
  code?: string;
  title: string;
  description: string;
  actions: ReactNode;
}) {
  return (
    <main
      id="main"
      className="mx-auto flex min-h-full max-w-xl flex-col items-center justify-center gap-4 px-6 py-12 text-center"
    >
      {code ? (
        <p aria-hidden="true" className="text-5xl font-bold text-blue-700">
          {code}
        </p>
      ) : null}
      <h1 className="text-2xl font-semibold text-slate-900">{title}</h1>
      <p className="text-slate-700">{description}</p>
      <div className="flex flex-wrap justify-center gap-2">{actions}</div>
    </main>
  );
}

export function HomeLink() {
  const t = useT();
  return (
    <Link
      to="/w"
      className="inline-flex h-10 items-center rounded-md bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
    >
      {t('common.backHome')}
    </Link>
  );
}

export function ReloadButton() {
  const t = useT();
  return (
    <Button variant="secondary" onClick={() => window.location.reload()}>
      {t('errorPage.reload')}
    </Button>
  );
}
