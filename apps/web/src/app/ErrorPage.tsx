import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Button, buttonClass } from '../components/ui/Button';
import { PageTitle } from '../components/ui/Page';
import { useT } from '../i18n/I18nProvider';
import { useDocumentTitle } from '../lib/use-document-title';

/** Full-height centered page for 404 / 500 outcomes (outside the signed-in layout). */
export function ErrorPage({
  illustration,
  title,
  description,
  actions,
}: {
  illustration: ReactNode;
  title: string;
  description: string;
  actions: ReactNode;
}) {
  useDocumentTitle(title);
  return (
    <main
      id="main"
      className="mx-auto flex min-h-full max-w-xl flex-col items-center justify-center px-6 py-12 text-center"
    >
      <div className="mb-8">{illustration}</div>
      <PageTitle>{title}</PageTitle>
      <p className="mt-3 text-base leading-relaxed text-muted">{description}</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">{actions}</div>
    </main>
  );
}

export function HomeLink({ secondary = false }: { secondary?: boolean }) {
  const t = useT();
  return (
    <Link to="/w" className={buttonClass({ variant: secondary ? 'secondary' : 'primary' })}>
      {t('common.backHome')}
    </Link>
  );
}

export function ReloadButton() {
  const t = useT();
  return <Button onClick={() => window.location.reload()}>{t('errorPage.reload')}</Button>;
}
