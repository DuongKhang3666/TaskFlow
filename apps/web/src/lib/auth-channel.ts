import type { AuthResponse } from '@taskflow/shared';

/**
 * Cross-tab auth sync over `BroadcastChannel('tf-auth')` (spec 5.3): the tab that refreshed tells
 * the others about the new access token, and a logout in one tab logs out every tab.
 * The channel is same-origin and in-memory only, nothing is persisted.
 */
export type AuthChannelMessage = { type: 'session'; auth: AuthResponse } | { type: 'logout' };

const CHANNEL_NAME = 'tf-auth';

let channel: BroadcastChannel | null | undefined;

function getChannel(): BroadcastChannel | null {
  if (channel === undefined) {
    channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL_NAME);
  }
  return channel;
}

export function broadcastAuth(message: AuthChannelMessage): void {
  getChannel()?.postMessage(message);
}

function isAuthMessage(data: unknown): data is AuthChannelMessage {
  if (typeof data !== 'object' || data === null || !('type' in data)) {
    return false;
  }
  const { type } = data as { type: unknown };
  return type === 'logout' || (type === 'session' && 'auth' in data);
}

/** Listens to messages from OTHER tabs (a tab never receives its own posts). */
export function onAuthBroadcast(listener: (message: AuthChannelMessage) => void): () => void {
  const target = getChannel();
  if (!target) {
    return () => undefined;
  }
  const handler = (event: MessageEvent<unknown>) => {
    if (isAuthMessage(event.data)) {
      listener(event.data);
    }
  };
  target.addEventListener('message', handler);
  return () => target.removeEventListener('message', handler);
}
