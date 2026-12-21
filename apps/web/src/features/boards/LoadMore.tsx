import { Button } from '../../components/ui/Button';
import { translateApiError } from '../../i18n/error-messages';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';

/** The parts of a TanStack infinite query the "load more" control needs. */
export interface LoadMoreQuery {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  /** The last `fetchNextPage()` failed (the pages already loaded stay on screen). */
  isFetchNextPageError: boolean;
  error: unknown;
  fetchNextPage: () => unknown;
}

/**
 * "Load more" of a cursor-paginated list. When the next page fails, the error (by API code) is
 * shown next to a retry button instead of the button silently doing nothing.
 */
export function LoadMore({
  query,
  label,
  align = 'center',
  className,
}: {
  query: LoadMoreQuery;
  /** Already translated button text. */
  label: string;
  align?: 'start' | 'center';
  className?: string;
}) {
  const t = useT();
  if (!query.hasNextPage) {
    return null;
  }
  const failed = query.isFetchNextPageError && !query.isFetchingNextPage;
  return (
    <div
      className={cn(
        'flex flex-col gap-2',
        align === 'center' ? 'items-center text-center' : 'items-start',
        className,
      )}
    >
      {failed ? (
        <p role="alert" className="text-sm text-danger-ink">
          {translateApiError(t, query.error)}
        </p>
      ) : null}
      <Button
        variant="secondary"
        size="sm"
        loading={query.isFetchingNextPage}
        onClick={() => void query.fetchNextPage()}
      >
        {failed ? t('common.retry') : label}
      </Button>
    </div>
  );
}
