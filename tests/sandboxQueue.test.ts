import { describe, expect, it } from 'vitest';
import { removeQueuedCluster, removePreviewClusters } from '../utils/sandbox';
import type { QueuedEmoteCluster } from '../types';

const cluster = (id: string, preview = false): QueuedEmoteCluster => ({
  id, preview, base: {id:'preview-shared',code:'same',url:'/same.svg',provider:'custom',zeroWidth:false}, overlays: [],
});

describe('preview queue ownership', () => {
  it('removes only explicitly owned previews, including arcade previews', () => {
    const preview = cluster('sandbox-1',true);
    const arcade = {...cluster('arcade-1',true),arcade:{x:0,y:0,size:32}};
    const live = cluster('live-1');
    const queue = [preview,live,arcade];
    expect(removePreviewClusters(queue)).toBe(2);
    expect(queue).toEqual([live]);
    expect(removeQueuedCluster(queue,preview)).toBe(false);
    expect(queue).toEqual([live]);
  });
  it('completes the exact request rather than shifting a different live head', () => {
    const a=cluster('same'), b=cluster('same'), retry=cluster('retry');
    const queue=[a,b,retry];
    expect(removeQueuedCluster(queue,b)).toBe(true);
    expect(queue[0]).toBe(a);
    expect(queue[1]).toBe(retry);
    expect(removeQueuedCluster(queue,b)).toBe(false);
  });
});
