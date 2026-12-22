import type { ListColor } from '@taskflow/shared';
import { memo, type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { usePresence } from '../../lib/use-presence';
import { CloseIcon } from './icons';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open modals, topmost last: only the topmost one reacts to Esc and traps Tab. */
const modalStack: symbol[] = [];

const SIZES = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-3xl',
  xl: 'sm:max-w-[920px]',
} as const;

let scrollLocks = 0;
let unlockedStyle = { overflow: '', paddingRight: '' };

/** Counted, so nested or overlapping dialogs release the page in any order. */
function lockScroll(): () => void {
  const { style, clientWidth } = document.body;
  if (scrollLocks === 0) {
    unlockedStyle = { overflow: style.overflow, paddingRight: style.paddingRight };
    const scrollbar = window.innerWidth - clientWidth;
    style.overflow = 'hidden';
    if (scrollbar > 0) {
      style.paddingRight = `${scrollbar}px`; // the page must not jump sideways
    }
  }
  scrollLocks += 1;
  return () => {
    scrollLocks -= 1;
    if (scrollLocks === 0) {
      style.overflow = unlockedStyle.overflow;
      style.paddingRight = unlockedStyle.paddingRight;
    }
  };
}

/**
 * Skips updates while the dialog animates out: callers often clear the data behind the title or the
 * message at the moment they close it, and that must not flash on screen.
 */
const HoldWhileClosing = memo(
  function HoldWhileClosing({ children }: { closing: boolean; children: ReactNode }) {
    return children;
  },
  (_previous, next) => next.closing,
);

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  /** Already translated; used as the dialog's accessible name. */
  title: string;
  description?: string;
  /**
   * Custom header content (e.g. an inline-editable title). Replaces the default heading and
   * description; `title` then only provides the dialog's accessible name (`aria-label`), so keep it
   * in sync with what the header shows. The close button stays.
   */
  header?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof SIZES;
  /**
   * Colored header bar (the list color of a card). `title` / `header` render in it as white 19px
   * bold text; `description` goes under the bar.
   */
  tone?: ListColor;
  /** Closes when the backdrop is pressed (default true). */
  closeOnOverlay?: boolean;
  /** Element to focus on open; defaults to the first focusable element. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Called after the exit animation, once the dialog is gone (not on an abrupt unmount). */
  onExited?: () => void;
}

/**
 * Accessible dialog: `role="dialog"` + `aria-modal`, focus trap, Esc to close, scroll lock and
 * focus restored to the opener. Rendered in a portal so it keeps React state across locale switches.
 * It stays mounted while it animates out: keep rendering it and flip `open` to get the animation.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  header,
  children,
  footer,
  size = 'md',
  closeOnOverlay = true,
  initialFocusRef,
  tone,
  onExited,
}: ModalProps) {
  const t = useT();
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const onExitedRef = useRef(onExited);
  useEffect(() => {
    onCloseRef.current = onClose;
    onExitedRef.current = onExited;
  });

  // Taken while rendering: an `autoFocus` child moves the focus before any effect can look.
  const [wasOpen, setWasOpen] = useState(false);
  const [focusedBefore, setFocusedBefore] = useState<Element | null>(null);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setFocusedBefore(document.activeElement);
    }
  }

  const { mounted, state } = usePresence(open);
  const closing = state === 'closing';
  const wasMountedRef = useRef(false);
  useEffect(() => {
    if (wasMountedRef.current && !mounted) {
      onExitedRef.current?.();
    }
    wasMountedRef.current = mounted;
  }, [mounted]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    const token = Symbol('modal');
    modalStack.push(token);
    // Prefer the current focus: a dialog closing in the same commit has just handed it back.
    const focusInside = dialog.contains(document.activeElement);
    const opener = focusInside ? focusedBefore : document.activeElement;
    const unlockScroll = lockScroll();

    const focusables = () => Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (initialFocusRef?.current) {
      initialFocusRef.current.focus();
    } else if (!focusInside) {
      (focusables().find((el) => el.dataset.modalClose === undefined) ?? dialog).focus();
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== token) {
        return;
      }
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const items = focusables();
      if (items.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === firstItem || active === dialog)) {
        event.preventDefault();
        lastItem?.focus();
      } else if (!event.shiftKey && active === lastItem) {
        event.preventDefault();
        firstItem?.focus();
      } else if (!dialog.contains(active)) {
        event.preventDefault();
        firstItem?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      modalStack.splice(modalStack.indexOf(token), 1);
      unlockScroll();
      if (opener instanceof HTMLElement) {
        opener.focus();
      }
    };
  }, [open, initialFocusRef, focusedBefore]);

  if (!mounted) {
    return null;
  }

  const closeButton = (
    <button
      type="button"
      data-modal-close=""
      onClick={onClose}
      aria-label={t('common.close')}
      title={t('common.close')}
      className={cn(
        '-my-1 -mr-2 inline-flex size-10 shrink-0 items-center justify-center rounded-[10px] focus-visible:outline-2',
        tone
          ? 'text-white hover:bg-black/15 focus-visible:-outline-offset-4 focus-visible:outline-white'
          : 'text-muted hover:bg-sunken hover:text-ink focus-visible:outline-brand',
      )}
    >
      <CloseIcon width={20} height={20} />
    </button>
  );
  const descriptionText = description ? (
    <p id={descriptionId} className="text-[15px] leading-relaxed text-muted">
      {description}
    </p>
  ) : null;

  return createPortal(
    <div
      data-state={state}
      inert={closing}
      className="motion-fade fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-overlay p-0 sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (closeOnOverlay && event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={header ? undefined : titleId}
        aria-label={header ? title : undefined}
        aria-describedby={!header && description ? descriptionId : undefined}
        tabIndex={-1}
        data-state={state}
        data-tone={tone}
        className={cn(
          'motion-pop flex max-h-[100dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-raised shadow-float outline-none sm:max-h-[90dvh] sm:rounded-2xl',
          SIZES[size],
        )}
      >
        <HoldWhileClosing closing={closing}>
          {tone ? (
            <>
              <header className="flex shrink-0 items-center justify-between gap-4 bg-tone px-5 py-3 text-[19px] leading-7 font-bold text-white sm:px-7">
                {header ? (
                  <div className="min-w-0 flex-1">{header}</div>
                ) : (
                  <h2 id={titleId} className="min-w-0 break-words">
                    {title}
                  </h2>
                )}
                {closeButton}
              </header>
              {!header && descriptionText ? (
                <div className="px-5 pt-4 sm:px-7">{descriptionText}</div>
              ) : null}
            </>
          ) : (
            <header className="flex shrink-0 items-start justify-between gap-4 px-5 pt-5 pb-1">
              {header ? (
                <div className="min-w-0 flex-1">{header}</div>
              ) : (
                <div className="flex min-w-0 flex-col gap-1.5">
                  <h2 id={titleId} className="text-xl font-bold break-words text-ink">
                    {title}
                  </h2>
                  {descriptionText}
                </div>
              )}
              {closeButton}
            </header>
          )}
          {children ? <div className="min-h-0 overflow-y-auto px-5 py-4">{children}</div> : null}
          {footer ? (
            <footer className="flex shrink-0 flex-wrap justify-end gap-2 px-5 pt-2 pb-5">
              {footer}
            </footer>
          ) : null}
        </HoldWhileClosing>
      </div>
    </div>,
    document.body,
  );
}
