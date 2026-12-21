import type { ComponentPropsWithRef } from 'react';
import { cn } from '../../lib/cn';
import { Spinner } from './Spinner';

const VARIANTS = {
  primary:
    'bg-brand text-white hover:bg-brand-strong focus-visible:outline-brand disabled:opacity-60',
  secondary:
    'border border-line-strong bg-raised text-ink hover:bg-sunken focus-visible:outline-brand disabled:text-muted',
  danger:
    'bg-danger text-white hover:bg-danger-strong focus-visible:outline-danger disabled:opacity-60',
  ghost: 'text-ink hover:bg-sunken focus-visible:outline-brand disabled:text-muted',
} as const;

const SIZES = {
  sm: 'h-8 px-3 text-sm',
  md: 'h-10 px-4 text-sm',
  lg: 'h-11 px-5 text-base',
} as const;

export interface ButtonProps extends ComponentPropsWithRef<'button'> {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  /** Shows a spinner and disables the button while an action is running. */
  loading?: boolean;
  fullWidth?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  disabled,
  type = 'button',
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed',
        VARIANTS[variant],
        SIZES[size],
        fullWidth && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner size="sm" tone="current" /> : null}
      {children}
    </button>
  );
}

/** Square icon-only button; `label` becomes the accessible name. */
export function IconButton({
  label,
  className,
  children,
  ...rest
}: Omit<ButtonProps, 'children' | 'fullWidth' | 'loading'> & {
  label: string;
  children: ButtonProps['children'];
}) {
  return (
    <Button
      variant="ghost"
      aria-label={label}
      title={label}
      className={cn('size-9 !px-0', className)}
      {...rest}
    >
      {children}
    </Button>
  );
}
