import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  test: { environment: 'node', include: [fileURLToPath(new URL('./parity.probe.ts', import.meta.url))] },
});
