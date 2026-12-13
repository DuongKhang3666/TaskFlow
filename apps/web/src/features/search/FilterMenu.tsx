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
          'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue-600',
          count > 0
            ? 'border-blue-600 bg-blue-50 text-blue-800 hover:bg-blue-100'
            : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50',
        )}
      >
        {label}
        {count > 0 ? (
          <span className="rounded-full bg-blue-600 px-1.5 text-xs leading-5 text-white">
            {count}
          </span>
        ) : null}
        <ChevronDownIcon aria-hidden="true" />
      </button>
      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          className="absolute left-0 z-40 mt-1 w-64 rounded-lg border border-slate-200 bg-white p-2 shadow-lg"
        >
          <fieldset>
            <legend className="sr-only">{label}</legend>
            {options.length === 0 ? (
              <p className="px-1.5 py-1 text-sm text-slate-600">{empty}</p>
            ) : (
              <ul className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
                {options.map((option) => (
                  <li key={option.value}>
                    <label className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm text-slate-800 hover:bg-slate-100 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-blue-600">
                      <input
                        type="checkbox"
                        checked={selected.includes(option.value)}
                        onChange={(event) => toggle(option.value, event.target.checked)}
                        className="size-4 shrink-0 accent-blue-600"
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
