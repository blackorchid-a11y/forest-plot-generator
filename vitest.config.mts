import { defineConfig } from 'vitest/config';
import { alias } from './vite.alias.mts';

export default defineConfig({
  resolve: { alias },
  test: {
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx', 'src/**/*.test.ts', 'src/**/*.test.tsx'],
    testTimeout: 30000
  }
});
