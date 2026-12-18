import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@umh/types': fileURLToPath(new URL('./packages/types/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['apps/web/src/**/*.test.ts', 'packages/**/*.test.ts'],
    environment: 'node',
  },
});
