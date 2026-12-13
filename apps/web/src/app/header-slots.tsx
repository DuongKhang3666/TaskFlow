import { NotificationBell } from '../features/notifications/NotificationBell';

/**
 * Mount points in the app header. They render nothing yet; frontend-board fills them in
 * (additive edits only: import your component and return it):
 *  - `HeaderStatusSlot`  -> `ConnectionIndicator` (WP 1.7)
 *  - `HeaderActionsSlot` -> `NotificationBell` (WP 2.x)
 */
export function HeaderStatusSlot() {
  return null;
}

export function HeaderActionsSlot() {
  return <NotificationBell />;
}
