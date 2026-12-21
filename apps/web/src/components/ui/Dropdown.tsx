import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { cn } from '../../lib/cn';
import { ChevronDownIcon } from './icons';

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
}

export interface DropdownProps {
  /** Accessible name of the trigger button (already translated). */
  label: string;
  trigger: ReactNode;
  items: readonly DropdownItem[];
  align?: 'start' | 'end';
  /** Non-interactive block above the items (e.g. the signed-in user). */
  header?: ReactNode;
  showChevron?: boolean;
  className?: string;
}

/** Menu button (WAI-ARIA menu pattern): arrow keys, Home/End, Esc, click outside, focus return. */
export function Dropdown({
  label,
  trigger,
  items,
  align = 'end',
  header,
  showChevron = true,
  className,
}: DropdownProps) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const menuItems = () =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([aria-disabled="true"])',
      ) ?? [],
    );

  useEffect(() => {
    if (!open) {
      return;
    }
    menuItems()[0]?.focus();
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
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        close(true);
        break;
      case 'Tab':
        close(false);
        break;
      default:
    }
  };

  const itemClass = (item: DropdownItem) =>
    cn(
      'flex w-full items-center rounded px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:bg-sunken',
      item.tone === 'danger'
        ? 'text-danger-ink hover:bg-danger-soft focus-visible:bg-danger-soft'
        : 'text-ink hover:bg-sunken',
      item.disabled && 'cursor-not-allowed opacity-50',
    );

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        title={label}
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
        className="inline-flex items-center gap-1.5 rounded-md p-1 text-ink hover:bg-sunken focus-visible:outline-2 focus-visible:outline-brand"
      >
        {trigger}
        {showChevron ? <ChevronDownIcon aria-hidden="true" /> : null}
      </button>
      {open ? (
        <div
          className={cn(
            'absolute z-40 mt-2 min-w-56 rounded-lg border border-line bg-raised p-1 shadow-lg',
            align === 'end' ? 'right-0' : 'left-0',
          )}
        >
          {header ? <div className="border-b border-line px-3 py-2">{header}</div> : null}
          <div ref={menuRef} id={menuId} role="menu" aria-label={label} onKeyDown={onMenuKeyDown}>
            {items.map((item) => (
              <div
                key={item.key}
                role="none"
                className={cn(item.separatorBefore && 'mt-1 border-t border-line pt-1')}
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
                    role="menuitem"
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
                    {item.label}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
