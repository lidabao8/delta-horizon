import { defineConfig } from 'vitest/config';

/** The warp benchmark (Milestone 4 step B4): run with `npm run bench:warp`, never as part of `npm test`. */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['bench/**/*.measure.ts'],
    testTimeout: 600_000,
  },
});
