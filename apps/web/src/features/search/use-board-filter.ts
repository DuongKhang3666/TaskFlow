import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import {
  type BoardFilter,
  EMPTY_BOARD_FILTER,
  parseBoardFilter,
  withBoardFilter,
} from './board-filter';

/**
 * Board filter state in the URL (US-SEARCH-01 AC2: shareable link). The parsed filter keeps its
 * identity while the five parameters do not change, so memoised views downstream stay put.
 * Updates replace the history entry (typing must not fill the back button).
 */
export function useBoardFilter(): {
  filter: BoardFilter;
  setFilter: (filter: BoardFilter) => void;
  clearFilter: () => void;
} {
  const [params, setParams] = useSearchParams();
  const q = params.get('q');
  const labels = params.get('labels');
  const assignees = params.get('assignees');
  const due = params.get('due');
  const completed = params.get('completed');
  const filter = useMemo(
    () => parseBoardFilter({ q, labels, assignees, due, completed }),
    [q, labels, assignees, due, completed],
  );
  const setFilter = useCallback(
    (next: BoardFilter) =>
      setParams((current) => withBoardFilter(current, next), { replace: true }),
    [setParams],
  );
  const clearFilter = useCallback(() => setFilter(EMPTY_BOARD_FILTER), [setFilter]);
  return { filter, setFilter, clearFilter };
}
