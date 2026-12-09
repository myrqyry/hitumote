import { afterEach, expect, it, vi } from 'vitest';
import { createArcadePreviewEmotes } from '../utils/arcadePreviewEmotes';

afterEach(() => vi.unstubAllEnvs());

it('uses project-relative sample assets in a Pages build', () => {
  vi.stubEnv('BASE_URL', './');
  expect(createArcadePreviewEmotes().map(e => e.url)).toEqual([
    './arcade-preview/smile.svg', './arcade-preview/frog.svg', './arcade-preview/blush.svg',
  ]);
});
