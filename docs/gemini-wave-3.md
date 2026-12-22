# Gemini jobs, wave 3 (2026-12-05)

> **Done 2026-12-05.** Kept because `npm run bundle` reads this file.

Two drawing-only jobs. Everything else from the same list (staging, the right-click menu, the builder, symmetry, the radial
mount, the scoop's facing rule, constant-thrust planning) is for Claude. How to run a job is in `docs/gemini-waves.md`.

## What already works (don't redo)
- Re-entry heating and air-flow streaks are drawn in `render/flightView/flowFx.ts` (with `reentry.ts` and `aero.ts`); they flicker and follow the hull as it turns (wave 2).
- The Ion Engine has its own form in `render/parts/engines.ts`; the Magnetic Scoop is drawn as a ring in `render/parts/fusion.ts`.
- The Inflatable Sphere's inflation is animated from a draw-side tracker (`render/flightView/inflation.ts`): the pattern for any new animation.

## Jobs

**Job 3-1: smoother air and re-entry effects**
- Air-flow and re-entry effects change smoothly from frame to frame: less jitter, fewer thin streak lines, and steady on flat or angular faces as well as round ones.
- No ripples on the hot (leading) side; the middle of the glow slightly more transparent, so the hull shows through.
- Leaving the atmosphere, the effects fade out over about a second instead of cutting off at once. Keep this draw-side: a small tracker per vessel that remembers the last strength and decays it, like `InflationTracker`.
- Tests: `npx vitest run src/render/flightView`. Under "Wiring for Claude", say where the fade tracker should be called if it needs the flight view (not attached).

**Job 3-2: Ion Engine and Magnetic Scoop art**
- Draw the Ion Engine slimmer: a narrow body with a wide, flat gridded thruster face, inside the part's current size (don't change `data/parts.json`).
- Give the Magnetic Scoop a deployed look: `drawMagScoop` takes an `unfold` value from 0 (stowed, as today) to 1 (unfolded), and fully unfolded it spreads into a very large ring or net of field coils, many times the part's own size. Add a pure helper for the in-between shape and test it.
- The sim has no deploy state for the scoop yet: under "Wiring for Claude", say what `unfold` should come from.
- Tests: `npx vitest run src/render/parts`
