import { useState } from 'react';
import { getInitials } from '../../components/ui/Avatar';

/**
 * Assignee on a card: the picture, or initials on the deep tone of the card's list (US-LIST-02
 * AC3), unlike the kit's `Avatar`, whose tone belongs to the person.
 */
export function ToneAvatar({ name, src }: { name: string; src: string | null }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  return (
    <span
      role="img"
      aria-label={name}
      title={name}
      className="inline-flex size-[26px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-tone-deep text-[11px] font-bold text-white select-none"
    >
      {src !== null && src !== failedSrc ? (
        <img
          src={src}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(src)}
          className="size-full object-cover"
        />
      ) : (
        getInitials(name)
      )}
    </span>
  );
}
