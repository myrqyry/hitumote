import type { ChatPlatform, ConnectionStatus, QueuedEmoteCluster } from '../types';

/** Do not send local preview actions into a connected or reconnecting overlay. */
export function canUseSandbox(statuses: Record<ChatPlatform, ConnectionStatus>): boolean {
  return statuses.twitch === 'disconnected' && statuses.kick === 'disconnected';
}

/** Completion belongs to the original object, not the current queue head. */
export function removeQueuedCluster(queue: QueuedEmoteCluster[], item: QueuedEmoteCluster): boolean {
  const index = queue.indexOf(item);
  if (index < 0) return false;
  queue.splice(index, 1);
  return true;
}

export function removePreviewClusters(queue: QueuedEmoteCluster[]): number {
  let removed = 0;
  for (let i = queue.length - 1; i >= 0; i--) {
    if (queue[i].preview) { queue.splice(i, 1); removed++; }
  }
  return removed;
}
