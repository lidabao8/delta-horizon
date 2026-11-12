import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: {
    // Fixed so .claude/launch.json and the docs can name one address.
    port: 5173,
    strictPort: true,
  },
  build: {
    target: 'es2022',
  },
  test: {
    // Sim tests run in plain Node: no DOM, which is the point.
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
