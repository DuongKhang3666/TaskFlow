import type { BoardMemberDto } from '@taskflow/shared';
import {
  type ChangeEvent,
  type ComponentPropsWithRef,
  type KeyboardEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { Avatar } from '../../components/ui/Avatar';
import { TextArea } from '../../components/ui/Input';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import {
  filterMentionCandidates,
  insertMention,
  type MentionCandidate,
  type MentionQuery,
  mentionQueryAt,
} from './mention-text';

const MAX_OPTIONS = 6;

/** The field may sit at the bottom edge of the dialog, which scrolls. */
const showWhole = (list: HTMLUListElement | null) => list?.scrollIntoView({ block: 'nearest' });

type TextAreaBaseProps = Omit<
  ComponentPropsWithRef<typeof TextArea>,
  'value' | 'defaultValue' | 'onChange' | 'ref'
>;

export interface MentionTextAreaProps extends TextAreaBaseProps {
  value: string;
  onValueChange: (value: string) => void;
  /** Who can be mentioned: the board members except the author. */
  members: readonly BoardMemberDto[];
  /** Picked from the list; the form keeps them to tell members with the same name apart. */
  onPick: (user: MentionCandidate) => void;
}

/**
 * Text area with the `@` member list (US-CARD-07 AC1): opens while a name is typed after `@`,
 * filters without accents or case, arrows + Enter / Tab or the mouse insert `@<name>` as plain
 * text, Escape closes only the list. The focus never leaves the text: the active option is
 * exposed with `aria-activedescendant`, and a live region tells how many there are. (No
 * `role="combobox"`: ARIA does not allow it on a multi-line text box.)
 */
export function MentionTextArea({
  value,
  onValueChange,
  members,
  onPick,
  onKeyDown,
  onBlur,
  ...rest
}: MentionTextAreaProps) {
  const t = useT();
  const listId = useId();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention] = useState<MentionQuery | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  /** The `@` whose list was closed (Escape) or answered (picked): stays quiet. */
  const [closedAt, setClosedAt] = useState<number | null>(null);

  const candidates = useMemo(
    () => members.map((member) => ({ ...member, id: member.userId })),
    [members],
  );
  const options = useMemo(
    () =>
      mention && mention.start !== closedAt
        ? filterMentionCandidates(candidates, mention.query).slice(0, MAX_OPTIONS)
        : [],
    [candidates, mention, closedAt],
  );
  const open = options.length > 0;
  const active = Math.min(activeIndex, options.length - 1);
  const optionId = (index: number) => `${listId}-${index}`;

  const track = (element: HTMLTextAreaElement) => {
    const next =
      element.selectionStart === element.selectionEnd
        ? mentionQueryAt(element.value, element.selectionStart)
        : null;
    if (next?.start !== mention?.start || next?.query !== mention?.query) {
      setMention(next);
      setActiveIndex(0);
    }
    if (next === null) {
      setClosedAt(null);
    }
  };

  const pick = (index: number) => {
    const user = options[index];
    const element = textRef.current;
    if (!user || !mention || !element) {
      return;
    }
    const next = insertMention(element.value, mention, user.name);
    onPick({ id: user.id, name: user.name });
    // Synchronous: the next key typed must already land after the inserted name.
    flushSync(() => {
      onValueChange(next.text);
      setClosedAt(mention.start);
      setMention(null);
    });
    element.focus();
    element.setSelectionRange(next.caret, next.caret);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (open && !event.nativeEvent.isComposing) {
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : options.length - 1;
        setActiveIndex((active + step) % options.length);
        return;
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && plain) {
        event.preventDefault();
        event.stopPropagation(); // the modal's focus trap must not see this Tab
        pick(active);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setClosedAt(mention?.start ?? null);
        return;
      }
    }
    onKeyDown?.(event);
  };

  return (
    <div className="relative">
      <TextArea
        {...rest}
        ref={textRef}
        value={value}
        onChange={(event: ChangeEvent<HTMLTextAreaElement>) => {
          onValueChange(event.target.value);
          track(event.target);
        }}
        onSelect={(event) => track(event.currentTarget)}
        onKeyDown={handleKeyDown}
        onBlur={(event) => {
          setMention(null);
          onBlur?.(event);
        }}
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? optionId(active) : undefined}
      />
      {open ? (
        <ul
          ref={showWhole}
          id={listId}
          role="listbox"
          aria-label={t('comment.mention.listLabel')}
          className="absolute top-full left-0 z-20 mt-1 w-72 max-w-full rounded-xl border border-line bg-raised p-1.5 shadow-float motion-safe:animate-[tf-pop-in_160ms_var(--ease-out-soft)]"
        >
          {options.map((user, index) => (
            <li
              key={user.id}
              id={optionId(index)}
              role="option"
              aria-selected={index === active}
              // Before `blur`, so the text keeps the focus.
              onPointerDown={(event) => {
                event.preventDefault();
                pick(index);
              }}
              onPointerMove={() => setActiveIndex(index)}
              className={cn(
                'flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[15px] text-ink',
                index === active && 'bg-sunken',
              )}
            >
              <Avatar name={user.name} src={user.avatarUrl} size="sm" />
              <span className="min-w-0 truncate">{user.name}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <span role="status" aria-live="polite" className="sr-only">
        {open ? t('comment.mention.count', { count: options.length }) : null}
      </span>
    </div>
  );
}
