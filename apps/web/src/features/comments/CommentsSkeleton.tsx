import { useT } from '../../i18n/I18nProvider';

const ROWS = 3;

/** Placeholder comments while the first page loads (same layout as `CommentItem`, WP 3.6). */
export function CommentsSkeleton() {
  const t = useT();
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4">
      <span className="sr-only">{t('comment.loading')}</span>
      {Array.from({ length: ROWS }, (_, index) => (
        <div key={index} aria-hidden="true" className="flex gap-3">
          <div className="size-8 shrink-0 animate-pulse rounded-full bg-slate-200" />
          <div className="flex flex-1 flex-col gap-1.5">
            <div className="h-3.5 w-32 animate-pulse rounded bg-slate-200" />
            <div className="h-10 animate-pulse rounded-md bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}
