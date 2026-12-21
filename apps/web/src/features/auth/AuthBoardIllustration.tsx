import type { LabelColor, ListColor } from '@taskflow/shared';
import { type ReactNode, useState } from 'react';
import { Avatar } from '../../components/ui/Avatar';
import { ClockIcon } from '../../components/ui/icons';
import { useFormat, useT } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/messages';
import { cn } from '../../lib/cn';

const DAY_MS = 24 * 60 * 60 * 1000;

type LabelName = 'design' | 'feature' | 'docs' | 'debt';
const LABELS: Record<LabelName, { tone: LabelColor; key: MessageKey }> = {
  design: { tone: 'PURPLE', key: 'auth.board.labels.design' },
  feature: { tone: 'BLUE', key: 'auth.board.labels.feature' },
  docs: { tone: 'YELLOW', key: 'auth.board.labels.docs' },
  debt: { tone: 'GRAY', key: 'auth.board.labels.debt' },
};

interface SampleCard {
  title: MessageKey;
  labels: readonly LabelName[];
  /** Days from today. */
  due?: number;
  people?: readonly string[];
}

const TODO: readonly SampleCard[] = [
  { title: 'auth.board.cards.login', labels: ['design', 'feature'], due: 4, people: ['B'] },
  { title: 'auth.board.cards.empty', labels: ['design'], people: ['C', 'B'] },
  { title: 'auth.board.cards.rateLimit', labels: ['feature'], due: 0 },
  { title: 'auth.board.cards.shortcuts', labels: ['docs'] },
  { title: 'auth.board.cards.export', labels: ['feature'], due: 22 },
];
const DOING_FIRST: SampleCard = {
  title: 'auth.board.cards.detail',
  labels: ['feature'],
  due: 1,
  people: ['A', 'B'],
};
const DRAGGED: SampleCard = {
  title: 'auth.board.cards.drag',
  labels: ['feature'],
  due: 3,
  people: ['B'],
};
const DOING_REST: readonly SampleCard[] = [
  { title: 'auth.board.cards.offline', labels: ['feature'], due: 6, people: ['D'] },
  { title: 'auth.board.cards.upload', labels: ['debt'], people: ['C'] },
];
const REVIEW: readonly SampleCard[] = [
  { title: 'auth.board.cards.unread', labels: ['design', 'feature'], people: ['A', 'D'] },
  { title: 'auth.board.cards.invite', labels: ['feature'], due: 8, people: ['C'] },
  { title: 'auth.board.cards.readme', labels: ['docs'], people: ['A'] },
];

function DueText({ days }: { days: number }) {
  const t = useT();
  const format = useFormat();
  const [now] = useState(() => Date.now());
  if (days === 0) {
    return t('auth.board.today');
  }
  if (days === 1) {
    return t('auth.board.tomorrow');
  }
  return format.date(now + days * DAY_MS, { day: 'numeric', month: 'short' });
}

function CardFace({ card, className }: { card: SampleCard; className?: string }) {
  const t = useT();
  return (
    <div className={cn('rounded-xl bg-tone-soft px-5 py-[18px]', className)}>
      <p className="text-xl leading-[1.35] font-semibold text-balance text-ink">{t(card.title)}</p>
      <p className="mt-1 flex gap-4 text-base text-muted">
        {card.labels.map((name) => (
          <span key={name} className="inline-flex items-center gap-2">
            <span data-tone={LABELS[name].tone} className="size-2.5 rounded-full bg-tone" />
            {t(LABELS[name].key)}
          </span>
        ))}
      </p>
      {card.due !== undefined || card.people ? (
        <div className="mt-2 flex min-h-9 items-center justify-between text-base text-muted">
          <span className="inline-flex items-center gap-2">
            {card.due !== undefined ? (
              <>
                <ClockIcon width={18} height={18} />
                <DueText days={card.due} />
              </>
            ) : null}
          </span>
          <span className="flex gap-1">
            {card.people?.map((name) => (
              <Avatar key={name} name={name} size="sm" inheritTone />
            ))}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function Column({
  tone,
  title,
  className,
  children,
}: {
  tone: ListColor;
  title: MessageKey;
  className: string;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <div data-tone={tone} className={cn('flex w-[300px] shrink-0 flex-col gap-3.5', className)}>
      <div className="flex h-14 shrink-0 items-center rounded-xl bg-tone px-5 text-[21px] font-bold text-white">
        {t(title)}
      </div>
      {children}
    </div>
  );
}

/**
 * The product itself as the sign-in picture: a board running off the right edge while one card is
 * being moved. Purely decorative; the lift plays once and is skipped with reduced motion.
 */
export function AuthBoardIllustration() {
  return (
    <div aria-hidden="true" className="flex gap-[22px] pt-9 select-none">
      <Column tone="PURPLE" title="auth.board.lists.todo" className="mt-0">
        {TODO.map((card) => (
          <CardFace key={card.title} card={card} />
        ))}
      </Column>
      <Column tone="ORANGE" title="auth.board.lists.doing" className="mt-[70px]">
        <CardFace card={DOING_FIRST} />
        <div className="relative rounded-xl outline-2 -outline-offset-2 outline-tone outline-dashed">
          <CardFace card={DRAGGED} className="invisible" />
          <div className="absolute inset-0 translate-x-10 translate-y-3 rotate-[4deg] animate-[tf-lift_900ms_var(--ease-out-soft)_500ms_backwards]">
            <CardFace
              card={DRAGGED}
              className="shadow-float outline-3 -outline-offset-3 outline-tone"
            />
          </div>
        </div>
        {DOING_REST.map((card) => (
          <CardFace key={card.title} card={card} />
        ))}
      </Column>
      <Column tone="PINK" title="auth.board.lists.review" className="mt-[140px]">
        {REVIEW.map((card) => (
          <CardFace key={card.title} card={card} />
        ))}
      </Column>
    </div>
  );
}
