import { useState } from 'react';
import { cn } from '../../lib/cn';

const SIZES = {
  xs: 'size-6 text-[10px]',
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-14 text-lg',
} as const;

/** `bg-tone-deep` keeps white initials above the AA contrast ratio in every tone. */
const TONES = ['BLUE', 'PURPLE', 'ORANGE', 'PINK', 'GREEN', 'TEAL'] as const;

export function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return '?';
  }
  const first = Array.from(words[0] ?? '')[0] ?? '';
  const last = words.length > 1 ? (Array.from(words[words.length - 1] ?? '')[0] ?? '') : '';
  return (first + last).toUpperCase();
}

/** Stable color per person: the same name always gets the same tone. */
export function toneFor(name: string): (typeof TONES)[number] {
  let hash = 0;
  for (const char of name) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  }
  return TONES[hash % TONES.length] ?? TONES[0];
}

/** User picture, or initials on a color derived from the name when there is none / it fails to load. */
export function Avatar({
  name,
  src,
  size = 'md',
  className,
  title,
}: {
  name: string;
  src?: string | null;
  size?: keyof typeof SIZES;
  className?: string;
  /** Tooltip; the name is also exposed to assistive tech when `title` is set. */
  title?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;
  return (
    <span
      title={title}
      data-tone={toneFor(name)}
      role={title ? 'img' : undefined}
      aria-label={title ? name : undefined}
      aria-hidden={title ? undefined : true}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-semibold text-white',
        SIZES[size],
        showImage ? 'bg-sunken' : 'bg-tone-deep',
        className,
      )}
    >
      {showImage ? (
        <img
          src={src ?? undefined}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(src ?? null)}
          className="size-full object-cover"
        />
      ) : (
        getInitials(name)
      )}
    </span>
  );
}
