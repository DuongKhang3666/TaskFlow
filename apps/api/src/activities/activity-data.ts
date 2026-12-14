import type { ActivityDataByType, ActivityType } from '@taskflow/shared';

/**
 * The `activities.data` snapshot shapes live in `@taskflow/shared` (`ActivityDataByType`, spec
 * 7.2, ADR-24) so the API that writes them and the web client that renders them cannot drift.
 */

/** Compile-time guard: one data shape per ActivityType and nothing else. */
type _AssertAllTypes = [ActivityType] extends [keyof ActivityDataByType]
  ? [keyof ActivityDataByType] extends [ActivityType]
    ? true
    : never
  : never;
export const ACTIVITY_DATA_COMPLETE: _AssertAllTypes = true;

/** One activity row to insert. `cardId` is null for list/board types and for CARD_DELETED. */
export type NewActivity = {
  [K in ActivityType]: { type: K; cardId: string | null; data: ActivityDataByType[K] };
}[ActivityType];
