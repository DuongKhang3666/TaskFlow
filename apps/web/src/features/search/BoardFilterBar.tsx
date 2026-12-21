import {
  type BoardMemberDto,
  DUE_FILTERS,
  type DueFilter,
  type LabelDto,
  LIMITS,
} from '@taskflow/shared';
import { type Ref, useCallback, useMemo } from 'react';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { usePluralKey } from '../boards/plural';
import { LabelTag } from '../cards/LabelTag';
import { ASSIGNEE_ME, ASSIGNEE_NONE, type BoardFilter, isBoardFilterActive } from './board-filter';
import { FilterMenu, type FilterOption } from './FilterMenu';
import { useDraftText } from './use-draft-text';

/** Typing filters 300 cards instantly; the delay only spares the URL / history updates. */
const KEYWORD_DEBOUNCE_MS = 200;

const MATCH_KEYS = { one: 'filter.matchCountOne', other: 'filter.matchCountOther' } as const;

type CompletedValue = 'any' | 'true' | 'false';

export interface BoardFilterBarProps {
  /** Element id (the header toggle's `aria-controls`). */
  id: string;
  /** Show the controls. Closed with a filter on, one line still says what is hidden and why. */
  expanded: boolean;
  filter: BoardFilter;
  onChange: (filter: BoardFilter) => void;
  onClear: () => void;
  labels: readonly LabelDto[];
  members: readonly BoardMemberDto[];
  currentUserId: string;
  /** Visible / all cards of the board (shown while a filter is active). */
  matchCount: number;
  totalCount: number;
  /** The user could reorder cards without the filter: explain why dragging is off (AC3). */
  canReorder: boolean;
  /** The keyword input (focused by the board's `/` shortcut). */
  keywordRef?: Ref<HTMLInputElement>;
}

/**
 * Filter bar of the board (US-SEARCH-01): keyword, labels, assignees ("me", "unassigned"), due
 * (spec 8.8) and completed. State lives in the URL (AC2); dragging cards is off while it filters.
 */
export function BoardFilterBar({
  id,
  expanded,
  filter,
  onChange,
  onClear,
  labels,
  members,
  currentUserId,
  matchCount,
  totalCount,
  canReorder,
  keywordRef,
}: BoardFilterBarProps) {
  const t = useT();
  const pluralKey = usePluralKey();
  const active = isBoardFilterActive(filter);

  const commitKeyword = useCallback((q: string) => onChange({ ...filter, q }), [filter, onChange]);
  const [keyword, setKeyword] = useDraftText(filter.q, commitKeyword, KEYWORD_DEBOUNCE_MS);

  const labelOptions = useMemo<FilterOption[]>(
    () =>
      labels.map((label) => ({
        value: label.id,
        content: <LabelTag label={label} showColorName className="flex-1" />,
      })),
    [labels],
  );

  const assigneeOptions = useMemo<FilterOption[]>(() => {
    const me = members.find((member) => member.userId === currentUserId);
    const others = members
      .filter((member) => member.userId !== currentUserId)
      // Names are user text: a locale-aware compare is right here (positions never use it).
      .sort((a, b) => a.name.localeCompare(b.name));
    return [
      {
        value: ASSIGNEE_ME,
        content: (
          <>
            {me ? <Avatar name={me.name} src={me.avatarUrl} size="xs" /> : null}
            <span className="truncate">{t('filter.assigneeMe')}</span>
          </>
        ),
      },
      {
        value: ASSIGNEE_NONE,
        content: <span className="truncate">{t('filter.assigneeNone')}</span>,
      },
      ...others.map((member) => ({
        value: member.userId,
        content: (
          <>
            <Avatar name={member.name} src={member.avatarUrl} size="xs" />
            <span className="truncate">{member.name}</span>
          </>
        ),
      })),
    ];
  }, [members, currentUserId, t]);

  const dueOptions = useMemo<FilterOption[]>(
    () =>
      DUE_FILTERS.map((due) => ({
        value: due,
        content: <span>{t(`filter.dueOptions.${due}`)}</span>,
      })),
    [t],
  );

  const completedValue: CompletedValue =
    filter.completed === null ? 'any' : filter.completed ? 'true' : 'false';

  return (
    <div
      id={id}
      role="search"
      aria-label={t('filter.label')}
      className={cn(
        'flex flex-wrap items-center gap-2 px-4 sm:px-8',
        (expanded || active) && 'pb-4',
      )}
    >
      {expanded ? (
        <>
          <div className="w-full sm:w-60">
            <Input
              ref={keywordRef}
              type="search"
              aria-keyshortcuts="/"
              title={t('filter.keywordShortcut')}
              label={t('filter.keywordLabel')}
              hideLabel
              placeholder={t('filter.keywordPlaceholder')}
              value={keyword}
              maxLength={LIMITS.searchQueryMax}
              onChange={(event) => setKeyword(event.target.value)}
              autoComplete="off"
              className="h-10"
            />
          </div>
          <FilterMenu
            label={t('filter.labels')}
            options={labelOptions}
            selected={filter.labels}
            onChange={(values) => onChange({ ...filter, labels: values })}
            empty={t('filter.noLabels')}
          />
          <FilterMenu
            label={t('filter.assignees')}
            options={assigneeOptions}
            selected={filter.assignees}
            onChange={(values) => onChange({ ...filter, assignees: values })}
          />
          <FilterMenu
            label={t('filter.due')}
            options={dueOptions}
            selected={filter.due}
            onChange={(values) =>
              onChange({
                ...filter,
                due: DUE_FILTERS.filter((due: DueFilter) => values.includes(due)),
              })
            }
          />
          <div className="w-44">
            <Select
              label={t('filter.completed')}
              hideLabel
              dense
              value={completedValue}
              onChange={(event) => {
                const value = event.target.value as CompletedValue;
                onChange({ ...filter, completed: value === 'any' ? null : value === 'true' });
              }}
            >
              <option value="any">{t('filter.completedAny')}</option>
              <option value="false">{t('filter.completedOpen')}</option>
              <option value="true">{t('filter.completedDone')}</option>
            </Select>
          </div>
        </>
      ) : null}
      {/* Always mounted: a live region only announces changes of content it already had. */}
      <p role="status" className="text-sm font-semibold text-ink empty:hidden sm:ml-1">
        {active
          ? t(pluralKey(totalCount, MATCH_KEYS), { count: matchCount, total: totalCount })
          : null}
      </p>
      {active ? (
        <>
          <Button variant="ghost" size="sm" onClick={onClear}>
            {t('filter.clear')}
          </Button>
          {canReorder ? <p className="text-sm text-muted">{t('filter.dragDisabledHint')}</p> : null}
        </>
      ) : null}
    </div>
  );
}
