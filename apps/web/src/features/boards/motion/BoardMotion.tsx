import type { BoardDetailDto } from '@taskflow/shared';
import { Component, type ReactNode, type RefObject } from 'react';
import { prefersReducedMotion } from '../../../lib/motion';
import {
  cancelLayoutAnimations,
  measureBoard,
  playLayout,
  setBoardMotionRoot,
} from './layout-animator';

interface BoardMotionProps {
  /** Animations only follow a change of the cached board, not a filter or a render. */
  data: BoardDetailDto;
  /** A drag of this user is on (or its drop is settling): dnd-kit owns every transform. */
  paused: boolean;
  /** The scroll area that holds the lists. */
  rootRef: RefObject<HTMLElement | null>;
  children: ReactNode;
}

/**
 * Slides, adds and removes lists and cards smoothly whenever the board cache changes: someone
 * else's move, an undo, a refetch after a reconnect (US-UI-01). A class because
 * `getSnapshotBeforeUpdate` is the only place React offers to read the DOM right before a commit
 * changes it. Costs one read of the boxes per cache change and nothing on other renders.
 */
export class BoardMotion extends Component<BoardMotionProps> {
  override componentDidMount() {
    setBoardMotionRoot(this.props.rootRef.current, this.props.paused);
  }

  override getSnapshotBeforeUpdate(previous: BoardMotionProps) {
    const { data, paused, rootRef } = this.props;
    const root = rootRef.current;
    return !root || paused || previous.paused || previous.data === data || prefersReducedMotion()
      ? null
      : measureBoard(root);
  }

  override componentDidUpdate(
    previous: BoardMotionProps,
    _state: unknown,
    first: ReturnType<typeof measureBoard> | null,
  ) {
    const { paused, rootRef } = this.props;
    setBoardMotionRoot(rootRef.current, paused);
    if (paused && !previous.paused) {
      cancelLayoutAnimations();
    } else if (first && rootRef.current) {
      playLayout(rootRef.current, first);
    }
  }

  override componentWillUnmount() {
    cancelLayoutAnimations();
    setBoardMotionRoot(null, false);
  }

  override render() {
    return this.props.children;
  }
}
