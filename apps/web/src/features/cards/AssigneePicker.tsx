import type { BoardMemberDto } from '@taskflow/shared';
import { useMemo, useState } from 'react';
import { Avatar } from '../../components/ui/Avatar';
import { Input } from '../../components/ui/Input';
import { useT } from '../../i18n/I18nProvider';

/** Above this many members the picker gets a search field. */
const SEARCH_THRESHOLD = 8;

/**
 * Assign / unassign board members (= workspace members, spec A4) on a card (US-CARD-03).
 * Each toggle is an optimistic `PUT`/`DELETE /cards/:cardId/assignees/:userId`.
 */
export function AssigneePicker({
  members,
  assigneeIds,
  currentUserId,
  canWrite,
  onToggle,
}: {
  members: readonly BoardMemberDto[];
  assigneeIds: readonly string[];
  currentUserId: string;
  canWrite: boolean;
  onToggle: (userId: string, assigned: boolean) => void;
}) {
  const t = useT();
  const [query, setQuery] = useState('');

  // Me first, then by name (names are user text: locale-aware compare is right here).
  const sorted = useMemo(
    () =>
      [...members].sort((a, b) =>
        a.userId === currentUserId
          ? -1
          : b.userId === currentUserId
            ? 1
            : a.name.localeCompare(b.name),
      ),
    [members, currentUserId],
  );
  const needle = query.trim().toLocaleLowerCase();
  const visible =
    needle === '' ? sorted : sorted.filter((m) => m.name.toLocaleLowerCase().includes(needle));

  return (
    <div className="flex flex-col gap-2">
      {members.length > SEARCH_THRESHOLD ? (
        <Input
          type="search"
          label={t('card.assigneePicker.search')}
          hideLabel
          placeholder={t('card.assigneePicker.search')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          autoComplete="off"
          className="h-9"
        />
      ) : null}
      {visible.length === 0 ? (
        <p className="text-sm text-slate-600">{t('card.assigneePicker.empty')}</p>
      ) : (
        <ul className="flex max-h-64 flex-col gap-0.5 overflow-y-auto">
          {visible.map((member) => {
            const assigned = assigneeIds.includes(member.userId);
            const name =
              member.userId === currentUserId
                ? t('card.assigneePicker.you', { name: member.name })
                : member.name;
            return (
              <li key={member.userId}>
                <label className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm text-slate-800 hover:bg-slate-100 has-[:disabled]:cursor-not-allowed has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-blue-600">
                  <input
                    type="checkbox"
                    checked={assigned}
                    disabled={!canWrite}
                    onChange={(event) => onToggle(member.userId, event.target.checked)}
                    className="size-4 accent-blue-600"
                  />
                  <Avatar name={member.name} src={member.avatarUrl} size="xs" />
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
