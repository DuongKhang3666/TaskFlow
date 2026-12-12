import type { Announcements, ScreenReaderInstructions } from '@dnd-kit/core';
import type { TranslateFn } from '../../../i18n/I18nProvider';
import { dragData } from './sensors';

/** Translated screen-reader texts for board drag and drop (spec 4.10, WCAG live region). */
export function boardScreenReaderInstructions(t: TranslateFn): ScreenReaderInstructions {
  return { draggable: t('board.dnd.instructions') };
}

export function boardAnnouncements(
  t: TranslateFn,
  listTitle: (listId: string) => string,
): Announcements {
  return {
    onDragStart: ({ active }) => {
      const data = dragData(active);
      if (!data) {
        return undefined;
      }
      return data.type === 'card'
        ? t('board.dnd.pickedUpCard', { title: data.title })
        : t('board.dnd.pickedUpList', { title: data.title });
    },
    onDragOver: ({ active, over }) => {
      const data = dragData(active);
      const target = over ? dragData(over) : null;
      if (!data || !target || over?.id === active.id) {
        return undefined;
      }
      if (data.type === 'list') {
        return t('board.dnd.listOverList', { title: data.title, target: target.title });
      }
      return target.type === 'card'
        ? t('board.dnd.cardOverCard', {
            title: data.title,
            target: target.title,
            list: listTitle(target.listId),
          })
        : t('board.dnd.cardOverList', { title: data.title, list: target.title });
    },
    onDragEnd: ({ active, over }) => {
      const data = dragData(active);
      if (!data) {
        return undefined;
      }
      if (!over) {
        return t('board.dnd.droppedOutside', { title: data.title });
      }
      const target = dragData(over);
      return data.type === 'card'
        ? t('board.dnd.droppedCard', {
            title: data.title,
            list: listTitle(target?.listId ?? String(over.id)),
          })
        : t('board.dnd.droppedList', { title: data.title });
    },
    onDragCancel: ({ active }) => {
      const data = dragData(active);
      return data ? t('board.dnd.cancelled', { title: data.title }) : undefined;
    },
  };
}
