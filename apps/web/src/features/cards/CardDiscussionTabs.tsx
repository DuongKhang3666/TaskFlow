import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from 'react';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { CardActivityTab } from '../activities/CardActivityTab';
import { CardCommentsSlot, type CardModalSlotProps } from './card-modal-slots';

const TABS = ['comments', 'activity'] as const;
type Tab = (typeof TABS)[number];

/**
 * "Comments | Activity" tabs at the bottom of the card modal (WAI-ARIA tabs pattern: arrow keys,
 * Home / End, roving tabindex). The comments panel stays mounted while hidden, so a half-written
 * comment survives a look at the activity; the activity feed loads the first time it is shown.
 */
export function CardDiscussionTabs(props: CardModalSlotProps) {
  const t = useT();
  const baseId = useId();
  const [selected, setSelected] = useState<Tab>('comments');
  const [activityShown, setActivityShown] = useState(false);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ comments: null, activity: null });

  const select = (tab: Tab, focus = false) => {
    setSelected(tab);
    if (tab === 'activity') {
      setActivityShown(true);
    }
    if (focus) {
      tabRefs.current[tab]?.focus();
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = TABS.indexOf(selected);
    const target =
      event.key === 'ArrowRight'
        ? TABS[(index + 1) % TABS.length]
        : event.key === 'ArrowLeft'
          ? TABS[(index - 1 + TABS.length) % TABS.length]
          : event.key === 'Home'
            ? TABS[0]
            : event.key === 'End'
              ? TABS[TABS.length - 1]
              : undefined;
    if (target !== undefined) {
      event.preventDefault();
      select(target, true);
    }
  };

  const tabId = (tab: Tab) => `${baseId}-tab-${tab}`;
  const panelId = (tab: Tab) => `${baseId}-panel-${tab}`;
  const labels: Record<Tab, string> = {
    comments: t('card.modal.tabComments'),
    activity: t('card.modal.tabActivity'),
  };

  const panel = (tab: Tab, content: ReactNode) => (
    <div
      id={panelId(tab)}
      role="tabpanel"
      aria-labelledby={tabId(tab)}
      hidden={selected !== tab}
      // WAI-ARIA tabs: every panel is a tab stop (the activity feed may have no focusable content).
      tabIndex={0}
      className="outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
    >
      {content}
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div
        role="tablist"
        aria-label={t('card.modal.tabsLabel')}
        onKeyDown={onKeyDown}
        className="flex gap-6"
      >
        {TABS.map((tab) => (
          <button
            key={tab}
            ref={(node) => {
              tabRefs.current[tab] = node;
            }}
            id={tabId(tab)}
            type="button"
            role="tab"
            aria-selected={selected === tab}
            aria-controls={panelId(tab)}
            tabIndex={selected === tab ? 0 : -1}
            onClick={() => select(tab)}
            className={cn(
              'border-b-3 pb-1.5 text-[17px] transition-colors focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
              selected === tab
                ? 'border-brand font-semibold text-ink'
                : 'border-transparent font-medium text-muted hover:text-ink',
            )}
          >
            {labels[tab]}
          </button>
        ))}
      </div>
      {panel('comments', <CardCommentsSlot {...props} />)}
      {panel('activity', activityShown ? <CardActivityTab cardId={props.cardId} /> : null)}
    </div>
  );
}
