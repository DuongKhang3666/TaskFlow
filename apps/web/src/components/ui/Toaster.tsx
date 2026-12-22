import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  apiErrorMessage,
  type TranslatableMessage,
  translateMessage,
} from '../../i18n/error-messages';
import { useT } from '../../i18n/I18nProvider';
import type { MessageKey, MessageParams } from '../../i18n/messages';
import { isSessionEndedError } from '../../lib/api-error';
import { cn } from '../../lib/cn';
import { EXIT_MS, prefersReducedMotion } from '../../lib/motion';
import { AlertCircleIcon, CheckCircleIcon, CloseIcon, InfoIcon } from './icons';

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  tone: ToastTone;
  /** Stored as a key so a visible toast follows the language switch. */
  message: TranslatableMessage;
  /** Playing its exit animation; removed right after. */
  closing?: boolean;
}

export interface ToastApi {
  success: (key: MessageKey, params?: MessageParams) => void;
  info: (key: MessageKey, params?: MessageParams) => void;
  error: (key: MessageKey, params?: MessageParams) => void;
  /** Toast for any thrown value: maps `ApiError.code` / network failure to a translated message. */
  apiError: (error: unknown) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const MAX_VISIBLE = 4;
const DURATION_MS: Record<ToastTone, number> = { success: 4000, info: 5000, error: 8000 };

const TONE_STYLES = {
  success: { Icon: CheckCircleIcon, iconClass: 'text-success-ink' },
  info: { Icon: InfoIcon, iconClass: 'text-brand-ink' },
  error: { Icon: AlertCircleIcon, iconClass: 'text-danger-ink' },
} as const;

function ToastView({ toast, onDismiss }: { toast: ToastItem; onDismiss: (id: number) => void }) {
  const t = useT();
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || toast.closing) {
      return;
    }
    const timer = setTimeout(() => onDismiss(toast.id), DURATION_MS[toast.tone]);
    return () => clearTimeout(timer);
  }, [paused, toast.closing, toast.id, toast.tone, onDismiss]);

  const { Icon, iconClass } = TONE_STYLES[toast.tone];
  return (
    <div
      data-state={toast.closing ? 'closing' : 'open'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="motion-toast pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-line bg-raised p-4 text-[15px] leading-snug font-medium text-ink shadow-float"
    >
      <Icon width={20} height={20} className={cn('shrink-0', iconClass)} />
      <p className="min-w-0 flex-1">{translateMessage(t, toast.message)}</p>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label={t('ui.toastDismiss')}
        title={t('ui.toastDismiss')}
        className="-m-1.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-sunken focus-visible:outline-2 focus-visible:outline-brand"
      >
        <CloseIcon />
      </button>
    </div>
  );
}

let nextToastId = 1;

/** Provides `useToast()` and renders the toast region. Must sit inside `I18nProvider`. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    const remove = () => setToasts((current) => current.filter((toast) => toast.id !== id));
    if (prefersReducedMotion()) {
      remove();
      return;
    }
    setToasts((current) =>
      current.map((toast) => (toast.id === id ? { ...toast, closing: true } : toast)),
    );
    setTimeout(remove, EXIT_MS);
  }, []);

  const push = useCallback((tone: ToastTone, message: TranslatableMessage) => {
    setToasts((current) => [...current, { id: nextToastId++, tone, message }].slice(-MAX_VISIBLE));
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      success: (key, params) => push('success', { key, params }),
      info: (key, params) => push('info', { key, params }),
      error: (key, params) => push('error', { key, params }),
      apiError: (error) => {
        // The user logged out while the request was running: nothing to report.
        if (!isSessionEndedError(error)) {
          push('error', apiErrorMessage(error));
        }
      },
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <section
        aria-label={t('ui.toastRegion')}
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 sm:items-end"
      >
        {toasts.map((toast) => (
          <ToastView key={toast.id} toast={toast} onDismiss={dismiss} />
        ))}
      </section>
    </ToastContext.Provider>
  );
}

/** `const toast = useToast(); toast.success('card.created'); toast.apiError(error);` */
export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used inside <ToastProvider>');
  }
  return context;
}
