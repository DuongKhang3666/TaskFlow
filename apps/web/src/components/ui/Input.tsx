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
  'block w-full rounded-md border bg-white px-3 text-sm text-slate-900 placeholder:text-slate-500 ' +
  'focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-blue-600 ' +
  'disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500';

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
      <label
        htmlFor={id}
        className={cn('text-sm font-medium text-slate-800', hideLabel && 'sr-only')}
      >
        {label}
      </label>
      {children}
      {hint && !errorText ? (
        <p id={`${id}-hint`} className="text-xs text-slate-600">
          {hint}
        </p>
      ) : null}
      {errorText ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-red-700">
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

export type InputProps = ComponentPropsWithRef<'input'> &
  FieldChromeProps & {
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
            'h-10',
            trailing ? 'pr-10' : undefined,
            errorText ? 'border-red-600' : 'border-slate-300',
            className,
          )}
          {...rest}
        />
        {trailing ? (
          <div className="absolute inset-y-0 right-0 flex items-center pr-1">{trailing}</div>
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
          className="inline-flex size-8 items-center justify-center rounded text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          {visible ? <EyeOffIcon /> : <EyeIcon />}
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
          'py-2',
          errorText ? 'border-red-600' : 'border-slate-300',
          className,
        )}
        {...rest}
      />
    </Field>
  );
}
