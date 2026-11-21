# Prompt for the next session: the user's choice (not yet made)

> Written 2026-11-20 after Milestones 6, 6b (partly) and S (first set). **Do not pick the next work for the user.** Ask which, from the options below. Run on **Opus**. Use the `advisor` subagent (or the built-in advisor tool, not both for one question).

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user, Terence, is not a command-line expert and wants a complete, playable game; run setup commands yourself and explain plainly. He **cannot play-test for now**, so look at the game in the browser pane after every visible change and say exactly what was not looked at. Read `CLAUDE.md`, `docs/handoff.md` (state, limits, hand checks; checks 2, 8 and 55 to 97 have never been done by the user), `docs/design-status.md`. Run `npm install` if needed, `npm test` (1,368 tests in 147 files), `npm run build`.

## What was just built
Milestone 6 (`docs/milestone-6.md`), Milestone S's first set (`docs/milestone-S.md`), and 6b (`docs/milestone-6b.md`) apart from debris. The real-machine frame rate check (hand checks 2 and 84) is still owed.

## Options to put to the user
1. **Debris (the burst for removed debris is built; option a, changing the rule, is still open)** (`docs/milestone-6b.md` item 2): dropped stages are removed when more than 5 km away and in air, which six goldens and two balance checks record (11 tests in 7 files fail if it changes). (a) keep debris until it lands or 50 km away and re-record those goldens, (b) keep the rule but make the removal visible (a fade or burst, ground explosion on impact; drawing and audio only), (c) leave. Consult the advisor before touching `src/sim/`.
2. **More sprites:** the other 24 parts (probe core, batteries, solar, antennas, parachutes, legs, ports, RCS, heat shield, fairing, strut, nose cone) and the Gimbal engine (needs its nozzle split from the body so it can still swing). Extend `scripts/generate-sprites.mjs`; the data test checks sizes.
3. **Small Milestone 6 leftovers:** the builder's gimbal demo swing; parts lit from the real sun direction.
4. **Milestone 18, whole-game balance:** the prompt is `docs/milestone-18-prompt.md` (it first asks whether to audit what exists or build 12 to 17 first).
5. **Milestone 12** (transfer planning and Era 4 propulsion; ion engines can use the Milestone 9 charge), **13** (crew and EVA), the queued **every engine gimbals** and **RCS off switch** (ask before doing either; both change part data or controls), the rest of `docs/roadmap.md`.

## Rules that stand
Follow `CLAUDE.md`: plan first and wait for approval for anything big, tick steps, `set -o pipefail; npm test 2>&1 | tail -6 && npm run build && git add -A && git commit -m "..."` (never chain with `;`), log decisions as dated lines in `docs/decisions.md`, American spelling for player text, advisor before declaring a milestone done.
