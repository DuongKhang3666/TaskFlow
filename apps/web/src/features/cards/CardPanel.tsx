import { type ReactNode, useId, useRef } from 'react';
import { cn } from '../../lib/cn';

/**
 * Disclosure used by the card modal sidebar (members, labels, due date): a toggle button and an
 * inline panel. Inline rather than a floating popover, so it lives inside the modal's focus trap
 * and scrolls with it. Escape inside the panel closes the panel (not the modal) and gives focus
 * back to the toggle.
 */
export function CardPanel({
  label,
  icon,
  open,
  onToggle,
  children,
}: {
  /** Already translated. */
  label: string;
  icon: ReactNode;
  open: boolean;
  onToggle: (open: boolean) => void;
  children: ReactNode;
}) {
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
    <div className="flex flex-col gap-2">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => onToggle(!open)}
        className={cn(
          'inline-flex h-9 w-full items-center gap-2 rounded-md px-3 text-left text-sm font-medium text-slate-800 focus-visible:outline-2 focus-visible:outline-blue-600',
          open ? 'bg-slate-200' : 'bg-slate-100 hover:bg-slate-200',
        )}
      >
        {icon}
        {label}
      </button>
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
          className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm"
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
