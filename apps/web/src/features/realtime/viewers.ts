/** Most avatars shown in the board header; the rest becomes "+n" (US-RT-05). */
export const MAX_VIEWERS = 5;

export interface ViewerList<T> {
  /** At most `MAX_VIEWERS`, yourself last. */
  shown: T[];
  /** Viewers left out. */
  extra: number;
  /** Viewers who are not in the member list we have (joined after the board was loaded). */
  unknownIds: string[];
}

/** Who to show for a `presence:updated` payload. Pure. */
export function orderViewers<T>(
  userIds: readonly string[],
  members: ReadonlyMap<string, T>,
  currentUserId: string,
  max: number = MAX_VIEWERS,
): ViewerList<T> {
  const distinct = [...new Set(userIds)];
  const known = (ids: readonly string[]) => ids.flatMap((id) => members.get(id) ?? []);
  const others = known(distinct.filter((id) => id !== currentUserId));
  const me = known(distinct.filter((id) => id === currentUserId));
  const room = Math.max(0, max - me.length);
  return {
    shown: [...others.slice(0, room), ...me],
    extra: Math.max(0, others.length - room),
    unknownIds: distinct.filter((id) => !members.has(id)),
  };
}
