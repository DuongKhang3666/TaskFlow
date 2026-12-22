import type { ActivityDto, CardSummaryDto } from '@taskflow/shared';
import { useCallback, useEffect, useId, useMemo, useRef } from 'react';
import { IconButton } from '../../components/ui/Button';
import { CloseIcon } from '../../components/ui/icons';
import { useT } from '../../i18n/I18nProvider';
import { ActivityFeed } from './ActivityFeed';
import { useBoardActivities } from './use-activity-feed';

export interface BoardActivityPanelProps {
  /** Element id (the header toggle's `aria-controls`). */
  id: string;
  boardId: string;
  /** Cards of the board: a line names a card as a link only while the card exists. */
  cards: readonly CardSummaryDto[];
  /** `?q=&labels=…` of the board URL, kept when a card is opened from the panel. */
  search: string;
  onClose: () => void;
}

/**
 * "Activity" side panel of the board (US-ACT-01): who did what on the board, newest first, 20 per
 * page, new lines arriving live (`activity:created`, AC3). A non-modal complementary region: the
 * board stays usable next to it (on narrow screens it covers the lists). Focus moves to its
 * heading when it opens; Escape inside it closes it.
 */
export function BoardActivityPanel({
  id,
  boardId,
  cards,
  search,
  onClose,
}: BoardActivityPanelProps) {
  const t = useT();
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const query = useBoardActivities(boardId, true);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const cardIds = useMemo(() => new Set(cards.map((card) => card.id)), [cards]);
  const cardLinkOf = useCallback(
    (activity: ActivityDto) =>
      activity.cardId !== null && cardIds.has(activity.cardId)
        ? `/b/${boardId}/c/${activity.cardId}${search}`
        : null,
    [cardIds, boardId, search],
  );

  return (
    <aside
      id={id}
      aria-labelledby={headingId}
      onKeyDown={(event) => {
        // Keys from a dialog opened elsewhere bubble through portals: only ours.
        if (event.key === 'Escape' && event.currentTarget.contains(event.target as Node)) {
          event.preventDefault();
          onClose();
        }
      }}
      className="absolute inset-y-0 right-0 z-20 flex w-full flex-col bg-raised shadow-float motion-safe:animate-[tf-toast-in_220ms_var(--ease-out-soft)] sm:max-w-sm md:static md:z-auto md:w-[22rem] md:shrink-0 md:border-l md:border-line md:bg-surface md:shadow-none"
    >
      <header className="flex items-center gap-2 px-5 pt-1 pb-2">
        <h2
          id={headingId}
          ref={headingRef}
          tabIndex={-1}
          className="flex-1 text-lg font-bold text-ink outline-none"
        >
          {t('activity.panelLabel')}
        </h2>
        <IconButton label={t('activity.close')} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-6">
        <ActivityFeed
          query={query}
          empty={t('activity.empty')}
          emptyHint={t('activity.emptyBoardHint')}
          cardLinkOf={cardLinkOf}
        />
      </div>
    </aside>
  );
}
