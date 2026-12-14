import { configDefaults, defineConfig } from 'vitest/config';

// Flight checks: golden records (bit-for-bit flights), scripted missions and careers,
// the balance audit and the generated balance table. They are slow and move with every
// flight or balance change, so plain `npm test` leaves them out; `npm run test:golden`
// runs only them (it sets DH_FLIGHT_CHECKS). See CLAUDE.md, "Flight impact".
const flightChecks = [
  'src/sim/world/golden*.test.ts',
  'src/sim/world/mission.test.ts',
  'src/sim/career/progression.test.ts',
  'src/sim/career/balanceTable.test.ts',
  'src/sim/career/audit/**/*.test.ts',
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
  },
  test: {
    // Sim tests run in plain Node: no DOM, which is the point.
    environment: 'node',
    include: runFlightChecks ? flightChecks : ['src/**/*.test.ts'],
    exclude: runFlightChecks ? configDefaults.exclude : [...configDefaults.exclude, ...flightChecks],
  },
});
