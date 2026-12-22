import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { cn } from '../../lib/cn';
import { usePresence } from '../../lib/use-presence';
import { CheckIcon, ChevronDownIcon } from './icons';

export interface DropdownItem {
  key: string;
  /** Already translated. */
  label: string;
  onSelect?: () => void;
  /** Renders a router link instead of a button. */
  to?: string;
  tone?: 'default' | 'danger';
  disabled?: boolean;
  separatorBefore?: boolean;
  /** Set (true or false) on every item of a single-choice menu; the chosen one shows a check. */
  checked?: boolean;
}

export interface DropdownProps {
  /** Accessible name of the menu and, unless `labelInTrigger`, of its button (already translated). */
  label: string;
  /** The trigger holds text that names the button itself, e.g. the signed-in user (WCAG 2.5.3). */
  labelInTrigger?: boolean;
  trigger: ReactNode;
  items: readonly DropdownItem[];
  align?: 'start' | 'end';
  /** Non-interactive block above the items (e.g. the signed-in user). */
  header?: ReactNode;
  /**
   * Custom panel content below the items, outside the ARIA menu, so it may hold its own controls
   * (e.g. a color picker). Tab moves from the items into it; using it does not close the menu.
   */
  footer?: ReactNode;
  showChevron?: boolean;
  className?: string;
}

/** Menu button (WAI-ARIA menu pattern): arrow keys, Home/End, Esc, click outside, focus return. */
export function Dropdown({
  label,
  labelInTrigger = false,
  trigger,
  items,
  align = 'end',
  header,
  footer,
  showChevron = true,
  className,
}: DropdownProps) {
  const [open, setOpen] = useState(false);
  const { mounted, state } = usePresence(open);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const menuItems = () =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>(
        '[role^="menuitem"]:not([aria-disabled="true"])',
      ) ?? [],
    );

  useEffect(() => {
    if (!open) {
      return;
    }
    const entries = menuItems();
    (entries.find((entry) => entry.getAttribute('aria-checked') === 'true') ?? entries[0])?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const entries = menuItems();
    const index = entries.indexOf(document.activeElement as HTMLElement);
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        entries[(index + 1) % entries.length]?.focus();
        break;
      case 'ArrowUp':
        event.preventDefault();
        entries[(index - 1 + entries.length) % entries.length]?.focus();
        break;
      case 'Home':
        event.preventDefault();
        entries[0]?.focus();
        break;
      case 'End':
        event.preventDefault();
        entries[entries.length - 1]?.focus();
        break;
      case 'Tab':
        // With a footer, Tab walks into it; leaving the whole panel closes it (see onBlur).
        if (!footer || event.shiftKey) {
          close(false);
        }
        break;
      default:
    }
  };

  const itemClass = (item: DropdownItem) =>
    cn(
      'flex min-h-10 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[15px] font-medium focus-visible:outline-none',
      item.tone === 'danger'
        ? 'text-danger-ink hover:bg-danger-soft focus-visible:bg-danger-soft'
        : 'text-ink hover:bg-sunken focus-visible:bg-sunken',
      item.disabled && 'cursor-not-allowed opacity-50',
    );

  return (
    <div
      ref={rootRef}
      className={cn('relative', className)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.preventDefault();
          event.stopPropagation();
          close(true);
        }
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (open && next instanceof Node && !event.currentTarget.contains(next)) {
          setOpen(false);
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={labelInTrigger ? undefined : label}
        title={labelInTrigger ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className="inline-flex min-h-8 min-w-8 items-center justify-center gap-1.5 rounded-[10px] p-1 text-inherit hover:bg-sunken focus-visible:outline-2 focus-visible:outline-brand"
      >
        {trigger}
        {showChevron ? <ChevronDownIcon aria-hidden="true" /> : null}
      </button>
      {mounted ? (
        <div
          data-state={state}
          inert={state === 'closing'}
          className={cn(
            'motion-pop absolute z-40 mt-2 w-max max-w-[calc(100vw-2rem)] min-w-60 rounded-xl border border-line bg-raised p-1.5 text-ink shadow-float',
            align === 'end' ? 'right-0 origin-top-right' : 'left-0 origin-top-left',
          )}
        >
          {header ? <div className="px-3 pt-2 pb-3">{header}</div> : null}
          <div ref={menuRef} id={menuId} role="menu" aria-label={label} onKeyDown={onMenuKeyDown}>
            {items.map((item) => (
              <div
                key={item.key}
                role="none"
                className={cn(item.separatorBefore && 'mt-1.5 border-t border-line pt-1.5')}
              >
                {item.to && !item.disabled ? (
                  <Link
                    to={item.to}
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => close(false)}
                    className={itemClass(item)}
                  >
                    {item.label}
                  </Link>
                ) : (
                  <button
                    type="button"
                    role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
                    aria-checked={item.checked}
                    tabIndex={-1}
                    aria-disabled={item.disabled || undefined}
                    onClick={() => {
                      if (item.disabled) {
                        return;
                      }
                      close(true);
                      item.onSelect?.();
                    }}
                    className={itemClass(item)}
                  >
                    <span className="flex-1">{item.label}</span>
                    {item.checked ? <CheckIcon className="shrink-0 text-brand-ink" /> : null}
                  </button>
                )}
              </div>
            ))}
          </div>
          {footer ? (
            <div className="mt-1.5 border-t border-line px-3 pt-3 pb-2">{footer}</div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
