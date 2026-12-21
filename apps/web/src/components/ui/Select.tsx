import { type ComponentPropsWithRef, type ReactNode, useId } from 'react';
import { cn } from '../../lib/cn';
import { CONTROL_CLASS, describedBy, Field, type FieldChromeProps, useErrorText } from './Input';

export type SelectProps = ComponentPropsWithRef<'select'> &
  FieldChromeProps & {
    children: ReactNode;
    /** Compact variant for table rows. */
    dense?: boolean;
  };

/** Labelled native `<select>` (best keyboard and screen-reader support); works with `register()`. */
export function Select({
  label,
  error,
  hint,
  hideLabel,
  id,
  className,
  dense = false,
  children,
  ...rest
}: SelectProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const errorText = useErrorText(error);
  return (
    <Field id={selectId} label={label} hideLabel={hideLabel} hint={hint} errorText={errorText}>
      <select
        id={selectId}
        aria-invalid={errorText ? true : undefined}
        aria-describedby={describedBy(selectId, hint, errorText)}
        className={cn(
          CONTROL_CLASS,
          dense ? 'h-9 text-sm' : 'h-11 text-[15px]',
          errorText ? 'border-danger' : 'border-line-strong',
          className,
        )}
        {...rest}
      >
        {children}
      </select>
    </Field>
  );
}
