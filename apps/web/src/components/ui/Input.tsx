import { type ComponentPropsWithRef, type ReactNode, useId, useState } from 'react';
import type { FieldError } from 'react-hook-form';
import { decodeMessage } from '../../i18n/error-messages';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { EyeIcon, EyeOffIcon } from './icons';

/**
 * Error text of a field. react-hook-form stores either a translation key (set by
 * `zodFormResolver` / `applyApiError`, so it re-translates on locale switch) or plain text.
 */
export function useErrorText(error: FieldError | string | undefined): string | undefined {
  const t = useT();
  const raw = typeof error === 'string' ? error : error?.message;
  if (!raw) {
    return undefined;
  }
  const decoded = decodeMessage(raw);
  return decoded ? t(decoded.key, decoded.params) : raw;
}

export interface FieldChromeProps {
  /** Already translated label text. */
  label: string;
  error?: FieldError | string;
  hint?: string;
  /** Visually hide the label (it stays available to screen readers). */
  hideLabel?: boolean;
}

export const CONTROL_CLASS =
  'block w-full rounded-[10px] border bg-raised px-4 text-ink placeholder:text-muted ' +
  'focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand ' +
  'disabled:cursor-not-allowed disabled:bg-sunken disabled:text-muted';

export function Field({
  id,
  label,
  hideLabel,
  hint,
  errorText,
  children,
}: {
  id: string;
  label: string;
  hideLabel?: boolean;
  hint?: string;
  errorText?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={cn('text-sm font-semibold text-ink', hideLabel && 'sr-only')}>
        {label}
      </label>
      {children}
      {hint && !errorText ? (
        <p id={`${id}-hint`} className="text-[13px] text-muted">
          {hint}
        </p>
      ) : null}
      {errorText ? (
        <p id={`${id}-error`} role="alert" className="text-[13px] font-medium text-danger-ink">
          {errorText}
        </p>
      ) : null}
    </div>
  );
}

export function describedBy(id: string, hint: string | undefined, errorText: string | undefined) {
  if (errorText) {
    return `${id}-error`;
  }
  return hint ? `${id}-hint` : undefined;
}

export type InputProps = Omit<ComponentPropsWithRef<'input'>, 'size'> &
  FieldChromeProps & {
    /** `lg` for short stand-alone forms such as sign-in. */
    size?: 'md' | 'lg';
    /** Content rendered inside the right edge of the control (e.g. a reveal button). */
    trailing?: ReactNode;
  };

/** Labelled text input; works with `register()` from react-hook-form (ref is a normal prop). */
export function Input({
  label,
  error,
  hint,
  hideLabel,
  trailing,
  size = 'md',
  id,
  className,
  ...rest
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorText = useErrorText(error);
  return (
    <Field id={inputId} label={label} hideLabel={hideLabel} hint={hint} errorText={errorText}>
      <div className="relative">
        <input
          id={inputId}
          aria-invalid={errorText ? true : undefined}
          aria-describedby={describedBy(inputId, hint, errorText)}
          className={cn(
            CONTROL_CLASS,
            size === 'lg' ? 'h-[50px] text-base' : 'h-11 text-[15px]',
            trailing ? 'pr-12' : undefined,
            errorText ? 'border-danger' : 'border-line-strong',
            className,
          )}
          {...rest}
        />
        {trailing ? (
          <div className="absolute inset-y-0 right-0 flex items-center pr-1.5">{trailing}</div>
        ) : null}
      </div>
    </Field>
  );
}

/** Password field with a show/hide toggle. */
export function PasswordInput(props: Omit<InputProps, 'type' | 'trailing'>) {
  const t = useT();
  const [visible, setVisible] = useState(false);
  const toggleLabel = visible ? t('auth.fields.hidePassword') : t('auth.fields.showPassword');
  return (
    <Input
      {...props}
      type={visible ? 'text' : 'password'}
      trailing={
        <button
          type="button"
          onClick={() => setVisible((value) => !value)}
          aria-label={toggleLabel}
          aria-pressed={visible}
          title={toggleLabel}
          className="inline-flex size-9 items-center justify-center rounded-lg text-muted hover:bg-sunken focus-visible:outline-2 focus-visible:outline-brand"
        >
          {visible ? <EyeOffIcon width={18} height={18} /> : <EyeIcon width={18} height={18} />}
        </button>
      }
    />
  );
}

export type TextAreaProps = ComponentPropsWithRef<'textarea'> & FieldChromeProps;

export function TextArea({
  label,
  error,
  hint,
  hideLabel,
  id,
  className,
  rows = 4,
  ...rest
}: TextAreaProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorText = useErrorText(error);
  return (
    <Field id={inputId} label={label} hideLabel={hideLabel} hint={hint} errorText={errorText}>
      <textarea
        id={inputId}
        rows={rows}
        aria-invalid={errorText ? true : undefined}
        aria-describedby={describedBy(inputId, hint, errorText)}
        className={cn(
          CONTROL_CLASS,
          'py-2.5 text-[15px] leading-relaxed',
          errorText ? 'border-danger' : 'border-line-strong',
          className,
        )}
        {...rest}
      />
    </Field>
  );
}
