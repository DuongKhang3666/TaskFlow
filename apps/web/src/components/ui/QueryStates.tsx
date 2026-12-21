import type { ReactNode } from 'react';
import { translateApiError } from '../../i18n/error-messages';
import { useT } from '../../i18n/I18nProvider';
import { isApiError } from '../../lib/api-error';
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { BrokenBoardIllustration, LostCardIllustration } from './illustrations';

/** True when the API answered "this does not exist (for you)": `404`, or `400` for a malformed id. */
export function isMissingResource(error: unknown): boolean {
  return isApiError(error) && (error.status === 404 || error.status === 400);
}

/** The resource is missing or hidden from the user (non-members always get 404, spec 3.1). */
export function NotFoundState({ action }: { action?: ReactNode }) {
  const t = useT();
  return (
    <div className="mx-auto w-full max-w-xl px-4 py-12">
      <EmptyState
        icon={<LostCardIllustration />}
        title={t('notFound.title')}
        description={t('notFound.description')}
        action={action}
      />
    </div>
  );
}

/** Load failure with a retry button; the message follows the API error code. */
export function ErrorState({
  error,
  onRetry,
  title,
}: {
  error: unknown;
  onRetry: () => void;
  /** Already translated headline; the error message goes below it. */
  title: string;
}) {
  const t = useT();
  return (
    <div className="mx-auto w-full max-w-xl px-4 py-12">
      <EmptyState
        icon={<BrokenBoardIllustration />}
        title={title}
        description={translateApiError(t, error)}
        action={
          <Button variant="secondary" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        }
      />
    </div>
  );
}
