import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { ChevronDownIcon } from '../../components/ui/icons';
import { cn } from '../../lib/cn';
import { usePresence } from '../../lib/use-presence';

export interface FilterOption {
  value: string;
  /** Visible content of the option (already translated). */
  content: ReactNode;
}

/**
 * One multi-select group of the board filter bar: a disclosure button ("Labels · 2") that opens
 * a panel of checkboxes (a labelled `fieldset`). Esc closes it and gives the focus back to the
 * button; a click outside or moving the focus out of it closes it too.
 */
export function FilterMenu({
  label,
  options,
  selected,
  onChange,
  empty,
}: {
  /** Group name (already translated), also the legend of the checkboxes. */
  label: string;
  options: readonly FilterOption[];
  selected: readonly string[];
  onChange: (values: string[]) => void;
  /** Shown instead of the checkboxes when there is nothing to choose. */
  empty?: string;
}) {
  const [open, setOpen] = useState(false);
  const { mounted, state } = usePresence(open);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const count = selected.length;

  useEffect(() => {
    if (!open) {
      return;
    }
    panelRef.current?.querySelector<HTMLInputElement>('input')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    }
  };

  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget;
    if (open && next instanceof Node && !event.currentTarget.contains(next)) {
      setOpen(false);
    }
  };

  const toggle = (value: string, checked: boolean) =>
    onChange(
      checked
        ? [...selected.filter((item) => item !== value), value]
        : selected.filter((item) => item !== value),
    );

  return (
    <div ref={rootRef} className="relative" onKeyDown={onKeyDown} onBlur={onBlur}>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'inline-flex h-11 items-center gap-1.5 rounded-[10px] border px-3.5 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand',
          count > 0
            ? 'border-brand bg-brand-soft text-brand-ink hover:bg-brand-soft'
            : 'border-line-strong bg-raised text-ink hover:bg-sunken',
        )}
      >
        {label}
        {count > 0 ? (
          <span className="rounded-full bg-brand px-1.5 text-xs leading-5 text-white">{count}</span>
        ) : null}
        <ChevronDownIcon aria-hidden="true" />
      </button>
      {mounted ? (
        <div
          ref={panelRef}
          data-state={state}
          inert={state === 'closing'}
          id={panelId}
          className="motion-pop absolute left-0 z-40 mt-2 w-64 max-w-[calc(100vw-2rem)] origin-top-left rounded-xl border border-line bg-raised p-1.5 shadow-float"
        >
          <fieldset>
            <legend className="sr-only">{label}</legend>
            {options.length === 0 ? (
              <p className="px-2.5 py-2 text-[15px] text-muted">{empty}</p>
            ) : (
              <ul className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
                {options.map((option) => (
                  <li key={option.value}>
                    <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-[15px] text-ink hover:bg-sunken has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand">
                      <input
                        type="checkbox"
                        checked={selected.includes(option.value)}
                        onChange={(event) => toggle(option.value, event.target.checked)}
                        className="size-4 shrink-0 accent-brand"
                      />
                      <span className="flex min-w-0 flex-1 items-center gap-2">
                        {option.content}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
        </div>
      ) : null}
    </div>
  );
}
