import { useState } from 'react';
import { cn } from '../../lib/cn';

const SIZES = {
  xs: 'size-6 text-[11px]',
  sm: 'size-8 text-[13px]',
  md: 'size-10 text-base',
  lg: 'size-14 text-[22px]',
} as const;

/** `bg-tone-deep` keeps white initials above the AA contrast ratio in every tone. */
const TONES = ['BLUE', 'PURPLE', 'ORANGE', 'PINK', 'GREEN', 'TEAL'] as const;

/** Common Vietnamese family names without diacritics: they come first, the given name last. */
const FAMILY_FIRST = new Set(
  'bui cao chau dang dao dinh do doan duong ha ho hoang huynh lam le luong luu ly mai ngo nguyen pham phan quach ta thai to tran trinh truong vo vu vuong'.split(
    ' ',
  ),
);

/** One letter, from the given name: "Nguyễn Văn An" -> "A", "Chi Le" -> "C". */
export function getInitial(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0];
  const last = words[words.length - 1];
  if (!first || !last) {
    return '?';
  }
  const plain = first.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
  return (Array.from(FAMILY_FIRST.has(plain) ? last : first)[0] ?? '?').toUpperCase();
}

/** Stable color per person: the same name always gets the same tone. */
export function toneFor(name: string): (typeof TONES)[number] {
  let hash = 0;
  for (const char of name) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  }
  return TONES[hash % TONES.length] ?? TONES[0];
}

/** User picture, or an initial on a color derived from the name when there is none / it fails to load. */
export function Avatar({
  name,
  src,
  size = 'md',
  className,
  title,
  inheritTone = false,
}: {
  name: string;
  src?: string | null;
  size?: keyof typeof SIZES;
  className?: string;
  /** Tooltip; the name is also exposed to assistive tech when `title` is set. */
  title?: string;
  /** Use the color of the surrounding `data-tone` (cards in a list) instead of the person's own. */
  inheritTone?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;
  return (
    <span
      title={title}
      data-tone={inheritTone ? undefined : toneFor(name)}
      role={title ? 'img' : undefined}
      aria-label={title ? name : undefined}
      aria-hidden={title ? undefined : true}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-bold text-white',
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
        getInitial(name)
      )}
    </span>
  );
}
