import { configDefaults, defineConfig } from 'vitest/config';

// Flight checks: golden records (bit-for-bit flights), scripted missions and the generated
// balance table (the career play-through and balance audit were dropped 2026-12-20). They are slow and move with every
// flight or balance change, so plain `npm test` leaves them out; `npm run test:golden`
// runs only them (it sets DH_FLIGHT_CHECKS). See CLAUDE.md, "Flight impact".
const flightChecks = [
  'src/sim/world/golden*.test.ts',
  'src/sim/world/mission.test.ts',
  'src/sim/career/balanceTable.test.ts',
];
const runFlightChecks = Boolean(process.env.DH_FLIGHT_CHECKS);

export default defineConfig({
  // Relative paths, so the built game runs from any folder: GitHub Pages serves it
  // under /delta-horizon/, and a plain copy of dist/ works too.
  base: './',
  server: {
    // Fixed so .claude/launch.json and the docs can name one address.
    port: 5173,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    // PixiJS alone is larger than Vite's default warning threshold.
    chunkSizeWarningLimit: 900,
    // The game, and the 3D part gallery (3D look plan, L0), which is published with it.
    rollupOptions: {
      input: {
        main: 'index.html',
        gallery3d: 'gallery3d.html',
      },
    },
  },
  test: {
    // Sim tests run in plain Node: no DOM, which is the point.
    environment: 'node',
    include: runFlightChecks ? flightChecks : ['src/**/*.test.ts'],
    exclude: runFlightChecks ? configDefaults.exclude : [...configDefaults.exclude, ...flightChecks],
  },
});
