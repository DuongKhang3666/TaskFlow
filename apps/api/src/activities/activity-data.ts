import type { ActivityType, LabelColor } from '@taskflow/shared';

/**
 * Snapshot stored in `activities.data` per type (spec 7.2, ADR-24): only ids and display values
 * (titles, names), never rendered text. The client builds the sentence from `type` + `data` in
 * the current language, so the row stays readable after renames and deletes.
 *
 * Type aliases (not interfaces) so every shape is assignable to Prisma's JSON input type.
 */
export type ActivityDataByType = {
  CARD_CREATED: { cardTitle: string; listId: string; listTitle: string };
  CARD_RENAMED: { cardTitle: string; from: string; to: string };
  CARD_MOVED: {
    cardTitle: string;
    fromListId: string;
    fromListTitle: string;
    toListId: string;
    toListTitle: string;
  };
  /** `cardId` of the row is null (the card is gone); `cardTitle` keeps the history readable. */
  CARD_DELETED: { cardTitle: string };
  /** ISO dates, `null` = no due date. */
  CARD_DUE_CHANGED: { cardTitle: string; from: string | null; to: string | null };
  CARD_COMPLETED: { cardTitle: string };
  CARD_REOPENED: { cardTitle: string };
  CARD_ASSIGNEE_ADDED: { cardTitle: string; assigneeId: string; assigneeName: string };
  CARD_ASSIGNEE_REMOVED: { cardTitle: string; assigneeId: string; assigneeName: string };
  CARD_LABEL_ADDED: {
    cardTitle: string;
    labelId: string;
    labelName: string;
    labelColor: LabelColor;
  };
  CARD_LABEL_REMOVED: {
    cardTitle: string;
    labelId: string;
    labelName: string;
    labelColor: LabelColor;
  };
  COMMENT_ADDED: { cardTitle: string; commentId: string };
  ATTACHMENT_ADDED: { cardTitle: string; attachmentId: string; fileName: string };
  LIST_CREATED: { listId: string; listTitle: string };
  LIST_RENAMED: { listId: string; listTitle: string; from: string; to: string };
  LIST_DELETED: { listId: string; listTitle: string; cardCount: number };
  BOARD_RENAMED: { from: string; to: string };
};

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
