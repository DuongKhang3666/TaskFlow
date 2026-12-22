import { type ReactNode, useId, useRef } from 'react';
import { useT } from '../../i18n/I18nProvider';

/**
 * One property of the card in the side column (due date, assignees, labels): its value, and an
 * "Edit" button that opens the editor inline below it. Inline rather than a floating popover, so
 * it lives inside the modal's focus trap and scrolls with it. Escape inside the editor closes the
 * editor (not the modal) and gives focus back to the button.
 */
export function SideSection({
  label,
  empty,
  canEdit,
  open,
  onToggle,
  value,
  children,
}: {
  /** Already translated. */
  label: string;
  /** Nothing set yet: the button reads "Add". */
  empty: boolean;
  /** Without it the editor (a read-only view of the choices) is not offered at all. */
  canEdit: boolean;
  open: boolean;
  onToggle: (open: boolean) => void;
  value: ReactNode;
  /** The editor. */
  children: ReactNode;
}) {
  const t = useT();
  const headingId = useId();
  const buttonId = useId();
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const action = open ? t('card.modal.done') : empty ? t('card.modal.add') : t('common.edit');
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={headingId} className="text-[15px] font-medium text-muted">
          {label}
        </h3>
        {canEdit ? (
          <button
            ref={buttonRef}
            id={buttonId}
            type="button"
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            // "Edit Due date": the visible word first, then what it edits.
            aria-labelledby={`${buttonId} ${headingId}`}
            onClick={() => onToggle(!open)}
            className="rounded text-[15px] font-semibold text-brand-ink underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {action}
          </button>
        ) : null}
      </div>
      {value}
      {open ? (
        <div
          id={panelId}
          role="group"
          aria-label={label}
          onKeyDown={(event) => {
            // Keys from a dialog opened by the panel bubble here through its portal: not ours.
            if (event.key === 'Escape' && event.currentTarget.contains(event.target as Node)) {
              event.preventDefault();
              event.stopPropagation();
              onToggle(false);
              buttonRef.current?.focus();
            }
          }}
          className="mt-1 rounded-xl bg-raised p-3 shadow-float motion-safe:animate-[tf-pop-in_200ms_var(--ease-out-soft)]"
        >
          {children}
        </div>
      ) : null}
    </section>
  );
}
