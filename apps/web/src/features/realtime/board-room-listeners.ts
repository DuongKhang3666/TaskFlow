import type { ServerToClientEvents } from '@taskflow/shared';
import type { AppSocket } from '../../lib/socket';
import type { BoardRoomEvent, BoardRoomEventName } from './apply-board-event';

/**
 * Subscribes `dispatch` to every board room event of spec 9.4 and returns the unsubscribe
 * function. One explicitly typed `on`/`off` per event: socket.io's typings cannot correlate a
 * generic event name with its listener, so a loop over the names would need a cast.
 */
export function listenBoardRoom(
  socket: AppSocket,
  dispatch: (event: BoardRoomEvent) => void,
): () => void {
  const l: { [K in BoardRoomEventName]: ServerToClientEvents[K] } = {
    'board:updated': (envelope) => dispatch({ name: 'board:updated', envelope }),
    'board:deleted': (envelope) => dispatch({ name: 'board:deleted', envelope }),
    'list:created': (envelope) => dispatch({ name: 'list:created', envelope }),
    'list:updated': (envelope) => dispatch({ name: 'list:updated', envelope }),
    'list:moved': (envelope) => dispatch({ name: 'list:moved', envelope }),
    'list:deleted': (envelope) => dispatch({ name: 'list:deleted', envelope }),
    'card:created': (envelope) => dispatch({ name: 'card:created', envelope }),
    'card:updated': (envelope) => dispatch({ name: 'card:updated', envelope }),
    'card:moved': (envelope) => dispatch({ name: 'card:moved', envelope }),
    'card:deleted': (envelope) => dispatch({ name: 'card:deleted', envelope }),
    'label:created': (envelope) => dispatch({ name: 'label:created', envelope }),
    'label:updated': (envelope) => dispatch({ name: 'label:updated', envelope }),
    'label:deleted': (envelope) => dispatch({ name: 'label:deleted', envelope }),
    'comment:created': (envelope) => dispatch({ name: 'comment:created', envelope }),
    'comment:updated': (envelope) => dispatch({ name: 'comment:updated', envelope }),
    'comment:deleted': (envelope) => dispatch({ name: 'comment:deleted', envelope }),
    'attachment:created': (envelope) => dispatch({ name: 'attachment:created', envelope }),
    'attachment:deleted': (envelope) => dispatch({ name: 'attachment:deleted', envelope }),
    'checklist:changed': (envelope) => dispatch({ name: 'checklist:changed', envelope }),
    'activity:created': (envelope) => dispatch({ name: 'activity:created', envelope }),
  };
  socket.on('board:updated', l['board:updated']);
  socket.on('board:deleted', l['board:deleted']);
  socket.on('list:created', l['list:created']);
  socket.on('list:updated', l['list:updated']);
  socket.on('list:moved', l['list:moved']);
  socket.on('list:deleted', l['list:deleted']);
  socket.on('card:created', l['card:created']);
  socket.on('card:updated', l['card:updated']);
  socket.on('card:moved', l['card:moved']);
  socket.on('card:deleted', l['card:deleted']);
  socket.on('label:created', l['label:created']);
  socket.on('label:updated', l['label:updated']);
  socket.on('label:deleted', l['label:deleted']);
  socket.on('comment:created', l['comment:created']);
  socket.on('comment:updated', l['comment:updated']);
  socket.on('comment:deleted', l['comment:deleted']);
  socket.on('attachment:created', l['attachment:created']);
  socket.on('attachment:deleted', l['attachment:deleted']);
  socket.on('checklist:changed', l['checklist:changed']);
  socket.on('activity:created', l['activity:created']);
  return () => {
    socket.off('board:updated', l['board:updated']);
    socket.off('board:deleted', l['board:deleted']);
    socket.off('list:created', l['list:created']);
    socket.off('list:updated', l['list:updated']);
    socket.off('list:moved', l['list:moved']);
    socket.off('list:deleted', l['list:deleted']);
    socket.off('card:created', l['card:created']);
    socket.off('card:updated', l['card:updated']);
    socket.off('card:moved', l['card:moved']);
    socket.off('card:deleted', l['card:deleted']);
    socket.off('label:created', l['label:created']);
    socket.off('label:updated', l['label:updated']);
    socket.off('label:deleted', l['label:deleted']);
    socket.off('comment:created', l['comment:created']);
    socket.off('comment:updated', l['comment:updated']);
    socket.off('comment:deleted', l['comment:deleted']);
    socket.off('attachment:created', l['attachment:created']);
    socket.off('attachment:deleted', l['attachment:deleted']);
    socket.off('checklist:changed', l['checklist:changed']);
    socket.off('activity:created', l['activity:created']);
  };
}
