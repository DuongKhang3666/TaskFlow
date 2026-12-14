import { useT } from '../../i18n/I18nProvider';

const SIDEBAR_BUTTONS = 4;

/** Body of the card modal while a card the board does not know yet loads (WP 3.6). */
export function CardModalSkeleton() {
  const t = useT();
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{t('card.modal.loading')}</span>
      <div aria-hidden="true" className="grid gap-6 md:grid-cols-[minmax(0,1fr)_15rem]">
        <div className="flex flex-col gap-6">
          <div className="flex gap-6">
            <div className="flex flex-col gap-1.5">
              <div className="h-3 w-16 animate-pulse rounded bg-slate-200" />
              <div className="h-7 w-28 animate-pulse rounded bg-slate-100" />
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="h-3 w-16 animate-pulse rounded bg-slate-200" />
              <div className="h-7 w-24 animate-pulse rounded bg-slate-100" />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <div className="h-4 w-24 animate-pulse rounded bg-slate-200" />
            <div className="h-16 animate-pulse rounded-md bg-slate-100" />
          </div>
          <div className="flex flex-col gap-2">
            <div className="h-4 w-28 animate-pulse rounded bg-slate-200" />
            <div className="h-20 animate-pulse rounded-md bg-slate-100" />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          {Array.from({ length: SIDEBAR_BUTTONS }, (_, index) => (
            <div key={index} className="h-9 animate-pulse rounded-md bg-slate-100" />
          ))}
        </div>
      </div>
    </div>
  );
}

/** Description placeholder while `GET /cards/:cardId` loads. */
export function DescriptionSkeleton() {
  const t = useT();
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-2">
      <span className="sr-only">{t('card.description.loading')}</span>
      <div aria-hidden="true" className="h-3.5 w-full animate-pulse rounded bg-slate-100" />
      <div aria-hidden="true" className="h-3.5 w-4/5 animate-pulse rounded bg-slate-100" />
    </div>
  );
}
