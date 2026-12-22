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
  sm: 'h-9 px-3.5 text-sm',
  /** 44px: comfortable touch target for the main actions. */
  md: 'h-11 px-5 text-[15px]',
  lg: 'h-[52px] px-6 text-base',
  /** Square, see `IconButton`. */
  icon: 'size-10 shrink-0',
} as const;

export interface ButtonProps extends ComponentPropsWithRef<'button'> {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  /** Shows a spinner and disables the button while an action is running. */
  loading?: boolean;
  fullWidth?: boolean;
}

/** Button look for links that act as the main action of an area. */
export function buttonClass({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
}: Pick<ButtonProps, 'variant' | 'size' | 'fullWidth'> = {}): string {
  return cn(
    'inline-flex items-center justify-center gap-2 rounded-[10px] font-semibold whitespace-nowrap transition-colors',
    'focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed',
    VARIANTS[variant],
    SIZES[size],
    fullWidth && 'w-full',
  );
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
      className={cn(buttonClass({ variant, size, fullWidth }), className)}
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
  children,
  ...rest
}: Omit<ButtonProps, 'children' | 'fullWidth' | 'loading' | 'size'> & {
  label: string;
  children: ButtonProps['children'];
}) {
  return (
    <Button variant="ghost" size="icon" aria-label={label} title={label} {...rest}>
      {children}
    </Button>
  );
}
