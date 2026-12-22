import type { BoardMemberDto } from '@taskflow/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useSocket } from '../../app/SocketProvider';
import { Avatar } from '../../components/ui/Avatar';
import { useT } from '../../i18n/I18nProvider';
import { requestBoardResync } from '../boards/board-resync';
import { getBoardViewers, subscribeBoardRooms } from './board-rooms';
import { orderViewers } from './viewers';

/**
 * Who has this board open right now (US-RT-05), from `presence:updated`: at most five avatars,
 * yourself last, then "+n". Empty while disconnected.
 */
export function BoardViewers({
  boardId,
  members,
  currentUserId,
}: {
  boardId: string;
  members: ReadonlyMap<string, BoardMemberDto>;
  currentUserId: string;
}) {
  const t = useT();
  const socket = useSocket();
  const queryClient = useQueryClient();
  const subscribe = useCallback(
    (onChange: () => void) => subscribeBoardRooms(socket, onChange),
    [socket],
  );
  const userIds = useSyncExternalStore(subscribe, () => getBoardViewers(socket, boardId));
  const { shown, extra, unknownIds } = useMemo(
    () => orderViewers(userIds, members, currentUserId),
    [userIds, members, currentUserId],
  );

  // Someone joined the workspace after the board was loaded: members only come with the board.
  const unknownKey = unknownIds.join();
  useEffect(() => {
    if (unknownKey !== '') {
      requestBoardResync(queryClient, boardId);
    }
  }, [unknownKey, queryClient, boardId]);

  if (shown.length === 0) {
    return null;
  }
  return (
    <ul aria-label={t('presence.label')} className="flex items-center max-sm:-space-x-2 sm:gap-1">
      {shown.map((member) => {
        const isMe = member.userId === currentUserId;
        const title = isMe ? t('presence.you', { name: member.name }) : member.name;
        return (
          <li
            key={member.userId}
            title={title}
            className="flex rounded-full bg-surface max-sm:ring-2 max-sm:ring-surface motion-safe:animate-[tf-pop-in_220ms_var(--ease-out-soft)]"
          >
            <Avatar name={member.name} src={member.avatarUrl} size="sm" />
            <span className="sr-only">{title}</span>
          </li>
        );
      })}
      {extra > 0 ? (
        <li className="pl-1 text-sm max-sm:pl-3 font-semibold text-muted">
          {t('presence.more', { count: extra })}
        </li>
      ) : null}
    </ul>
  );
}
