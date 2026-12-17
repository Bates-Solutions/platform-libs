// Test settings shared by every package. Each packages/<name>/vitest.config.ts
// re-exports this. Paths resolve against the package directory.
import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/__tests__/**', 'src/__type-tests__/**', 'src/**/index.ts'],
    },
  },
});
