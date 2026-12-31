import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'happy-dom',
    globals: true,
    include: ['tests/**/*.{test,spec}.{js,mjs,cjs,ts,mts}'],
    exclude: ['node_modules', 'dist', 'scripts/.cache'],
    passWithNoTests: true,
    testTimeout: 15000,
  },
});
