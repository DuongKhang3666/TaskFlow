import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

/** Content area of a signed-in page: starts on the same left edge as the header logo. */
export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex w-full flex-col gap-8 px-4 pt-6 pb-16 sm:px-8 sm:pt-8', className)}>
      {children}
    </div>
  );
}

export function PageTitle({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h1
      id={id}
      className="min-w-0 text-[26px] leading-tight font-bold tracking-[-0.01em] break-words text-ink sm:text-[32px]"
    >
      {children}
    </h1>
  );
}

/** Heading of a block inside a page. */
export function SectionTitle({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h2 id={id} className="text-xl font-bold text-ink">
      {children}
    </h2>
  );
}

/** Settings block: what it is about on the left, the controls on the right (stacked on phones). */
export function SettingsSection({
  id,
  title,
  description,
  children,
}: {
  /** Id of the heading; labels the section. */
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="grid gap-x-12 gap-y-5 border-t border-line pt-8 pb-12 first:border-t-0 first:pt-0 last:pb-0 lg:grid-cols-[17rem_minmax(0,42rem)]"
    >
      <div>
        <SectionTitle id={id}>{title}</SectionTitle>
        {description ? (
          <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{description}</p>
        ) : null}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
