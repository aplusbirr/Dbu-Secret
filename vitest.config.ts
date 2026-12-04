import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const r = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@dbu/types': r('./packages/types/src/index.ts'),
      '@dbu/validation': r('./packages/validation/src/index.ts'),
      '@dbu/shared': r('./packages/shared/src/index.ts'),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['./tests/setup.ts'],
    environment: 'node',
    restoreMocks: true,
  },
});
