import { useT } from '../../i18n/I18nProvider';
import { ActivityFeed } from './ActivityFeed';
import { useCardActivities } from './use-activity-feed';

/** The lines are about the open card itself: its name is never a link here. */
const NO_CARD_LINK = () => null;

/**
 * "Activity" tab of the card modal (US-ACT-01): the history of this card, newest first, 20 per
 * page, live through `activity:created` with this `cardId` (spec 6.4). Mounted when the tab is
 * first shown, so the feed is only requested on demand.
 */
export function CardActivityTab({ cardId }: { cardId: string }) {
  const t = useT();
  const query = useCardActivities(cardId, true);
  return <ActivityFeed query={query} empty={t('activity.emptyCard')} cardLinkOf={NO_CARD_LINK} />;
}
