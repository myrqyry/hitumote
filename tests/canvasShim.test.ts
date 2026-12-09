import { describe, expect, it } from 'vitest';

describe('canvas test shim', () => {
  it('provides a 2d context in jsdom', () => {
    const canvas = document.createElement('canvas');

    expect(canvas.getContext('2d')).not.toBeNull();
  });
});
