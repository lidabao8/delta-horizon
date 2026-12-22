# CLAUDE.md — Delta Horizon

A 2D rocketry sandbox for desktop: a side-view builder in the style of Spaceflight Simulator, with KSP-level numbers underneath. `DESIGN.md` is the long-term vision, not a task list. **Where it disagrees with this file or `docs/decisions.md`, they win.**

**Now:** Science and Sandbox modes are the focus; no career work. Milestones 1–12p, fusion, N, R, A, I, T, X and the 3D look (L0–L6) are all in `main`. What is built and its known limits: `docs/handoff.md`. The next work is the user's choice: ask, don't pick.

## Stack

- TypeScript (strict) + Vite, PixiJS for the 2D view, Three.js for the optional 3D look (`src/render3d/`, Settings > Display, off by default), Vitest, Zod for data schemas, plain DOM/CSS for the HUD and panels (no UI framework), Web Audio synthesized in code (no audio files).
- Graphics are drawn in code. Image files made by our own scripts, bundled fonts, shaders and Pixi filters are allowed.
- No game engine and no physics library: orbital and flight physics are our own code.
- Target: desktop browser, keyboard and mouse. The reference machine is an M5 MacBook Air.

## Commands

On the user's Mac, put `nice -n 10 env VITEST_MAX_WORKERS=3` before every test or flight-check command; never load all the cores.

- `npm run dev`: http://localhost:5173 (`.claude/launch.json`: `dev`, and `dev-alt` on 5174)
- `npx vitest run <file or folder>`, `npm run typecheck`: the normal checks while working
- `npm test`: every fast test, without the flight checks
- `npm run build`, `npm run preview`
- `npm run flight-check`: compares flights with `scripts/flight-baseline.json`. See "Flight impact"
- `npm run bench:warp`, `bench:frame`, `bench:fingerprint`: speed of a warp tick, speed of a frame, a fingerprint of every scenario
- `DH_FLIGHT_CHECKS=1 UPDATE_BALANCE_TABLE=1 npx vitest run src/sim/career/balanceTable.test.ts`: regenerate `docs/balance-table.md` after a data change
- `npm run science-table`: Science-mode balance spreadsheets. `npm run bundle`: code bundles for Gemini (`docs/gemini-gem.md`)
- **Only after the user agrees:** `npm run golden:update` (re-record every golden record), `npm run flight-check -- --save-baseline`

**Pushing `main` publishes the live game** (GitHub Pages, https://lidabao8.github.io/delta-horizon/).

## How to work

- **Find, then read.** Before changing a system, search the notes for it, with the long lines cut: `grep -n -i "staging" docs/decisions.md docs/handoff.md | cut -c1-300`. Then print only the lines that matter. Never read `docs/decisions.md` or `docs/roadmap.md` whole. `src/app/game.ts`, `flightScene.ts` and `builderScene.ts` are about 2,000 lines each: search them and read ranges.
- **Plan before big changes.** For anything touching more than a few files, describe the plan first and wait for approval. Follow an approved plan step by step without asking again; ask only to depart from it.
- **Small choices are yours.** Where there is an obvious default, take it and say so. Ask when the answer changes flight, balance, saves or scope.
- **Finish the change:** callers, tests, fixtures, both event switches, docs. Then check once (see "Testing") and stop.
- **Stay in scope.** Don't add features nobody asked for.
- **Explain setup plainly.** The user is not a command-line expert. Run commands yourself where you can, and give exact commands when they must.
- **Commit after each working feature** with a clear message, **then push `main` without asking** (the user, 2026-12-21). First `npm run build` and the tests for the change must pass. Three limits: a flight, balance or save change the user has not agreed to stays unpushed until they do; never force-push; if GitHub has newer commits, bring them in first, and ask if they conflict. Say in the reply that it was pushed.
- **Notes:** add each decision as one short dated line at the end of `docs/decisions.md` (two or three sentences at most). When something is built, or a known limit changes, update `docs/handoff.md` in one or two lines; the details go in the milestone's plan. Change this file only when a rule or the "Now" line changes.
- **Plans:** `docs/milestone-*.md` (N to X, 12p, fusion; code comments point there) and `docs/archive/` (older ones, build prompts). All are finished work. Open one only when the task needs it.
- **Advisor:** only a session running on Sonnet consults the `advisor` subagent, once per question, before changing physics, orbit code, the coordinate system or the save format. An Opus session doesn't, unless the user turns it on in that session.

## Testing

- Run the test files for the code being changed, plus `npm run typecheck`. Add small tests for new logic. Run the full `npm test` only when a change spreads across many folders, or when the user asks.
- For new features and visual changes, also look once at the changed screen in the browser pane (dev scenarios, `window.__dh`). One look, not a tour. If you didn't look, say so.
- The physics tests in `npm test` must keep passing: rocket equation, zero-gravity burn, energy conservation, vis-viva, hyperbolic orbits, rails ↔ physics switching, SOI continuity, prediction matching flight, the sim/render boundary, and save round-trips with old-version fixtures.

## Flight impact: never change how rockets fly silently

The user wants to know about **every** change that could alter how a rocket flies, how the career plays, or what an old save does, even a small or accidental one. Hiding or understating one is the worst mistake in this project.

**Flight-sensitive** means any change to:
- `src/sim/flight/`, `src/sim/orbit/`, `src/sim/bodies/`, `src/sim/vessel/` (mass, drag, staging, assembly, Δv), `src/sim/power/`
- `src/sim/world/`, except `scenarios.ts` and readout text
- `data/parts.json`, `data/bodies.json`, `data/tuning.json`, `data/starter-rocket.json`
- `src/sim/save/` (migrations change what old saves load as)

**Balance-sensitive** means `data/career.json`, `data/tech.json` and `src/sim/career/`.

Also count shared helpers in `src/sim/math/`, and refactors of the code above, even "pure" moves. A different order of floating-point operations changes results.

**Rules:**
1. **Before starting**, say in the plan whether the work is flight- or balance-sensitive, and what you expect to change.
2. **Never make an unrequested change** to a constant, default, part stat, limit, rounding, integration step or order of calculation as a side effect. If one seems needed, stop and ask.
3. **After any flight- or balance-sensitive change, run `npm run flight-check`.** It prints which checks changed against the baseline. On the user's Mac it also names 10 checks that differ by rounding only (not a change) and two long Lumen flights where it can't tell a small change; if the work could affect those two, say so in the Flight impact line. A check marked "tiny" did change: report it.
4. **End every task with a "Flight impact" line**, in plain words:
   - **None:** nothing flight- or balance-sensitive was touched.
   - **Checked, no change:** sensitive code was touched and `flight-check` showed no change.
   - **Changed:** list each check that changed, and explain in plain words what a player would notice (for example: "the starter rocket reaches orbit about 40 m/s slower", "old saves keep their larger tanks"). Say whether the change was meant.
5. **Never re-record golden records** (`npm run golden:update`, `UPDATE_GOLDEN=1`) **or save a new baseline** (`--save-baseline`) unless the user agrees in this session, after seeing the report.
6. If `flight-check` cannot run, or a change could matter in a way the checks don't cover (a flight path no check flies), say so in the Flight impact line.
7. The same rules apply to changes that came from Gemini (`docs/gemini-gem.md`) or that you are reviewing.
8. **Ponytail (the "write less code" plugin) never overrides these rules.** Don't simplify, shorten or reorder flight, orbit or save code unless the user asks.

## Design rules

- **Gameplay and fun come before realism.** Use the real formulas (rocket equation, vis-viva, drag), but tune constants, part stats and body sizes for play.
- **The numbers are still the gameplay.** Readouts must agree with what the sim actually does.
- **In the game:** the inner system, the gas giants and their moons, and the stars (fusion, antimatter, relativity). Era 10 and later stay out. One chemical propellant; fusion fuels (D, He-3) and antimatter are separate families. Sandbox is everything unlocked with no money.
- **Left out on purpose:** N-body, wings, fins and lift (no spaceplanes, jets or runway), ullage, joints and flex, signal delay, tides, dust storms, oceans, the Shards, Hearth. Reliability failures are off unless a game's rules switch them on.
- **Career** can't be chosen for a new game, but its code, tests and old career saves stay and must keep working.
- **Text** the player sees uses American spelling; identifiers and saved names do not change.

## Architecture rules

- **Simulation and rendering are separate.** Code under `src/sim/` never imports PixiJS or Three.js and never touches `document` or `window`.
- **Fixed physics timestep:** 60 Hz steps, independent of frame rate. Rendering interpolates.
- **Data-driven content.** Parts, bodies and tech nodes are JSON under `data/`, validated with Zod on load. Gameplay constants live in `data/tuning.json`. No hard-coded part stats in game logic.
- **The sim emits events** (stage separated, landed, destroyed, SOI change). Messages, audio, hints and the tutorial react to them.
- **Input goes through a bindings table.** Keys map to actions, actions become sim commands.
- **Two orbit modes.** Physics mode: RK4 at the fixed step for the active vessel and nearby debris, at 1–16× warp (more steps per tick, never a larger step; engines only up to 4×, except burn warp: engines marked `burnWarp` keep burning at every level, stepped by `world/burnWarp.ts` at rails levels). Rails mode: analytic Kepler propagation for bodies, other vessels, and the active vessel during rails warp (no thrust, above the atmosphere, not touching the ground).
- **A rails orbit is a state vector at an epoch** (`r0`, `v0`, `t0`, parent), propagated with universal variables. Classical elements are for display only. Physics → rails stores the state bit-for-bit.
- **Patched conics, always.** One parent body at a time.
- **One event finder** for rails warp and map prediction (SOI exit/entry, atmosphere entry, impact). Rails warp also stops before a node's burn and at a "warp to" target, compared in one place (`railsTick`). Warp never steps past an event.
- **A vessel is one rigid body** (x, y, θ and rates). Part breakage comes from computed loads, not springs.
- **Every time-dependent system defines its warp catch-up** before it is built.
- **The sim is deterministic and its state is plain serializable data.** Player input reaches it only as commands.
- **Blueprints are part instances with `attachedTo` links.**
- **Saves are versioned JSON.** Formats and migrations are pure code in `src/sim/save/`; IndexedDB and files in `src/app/storage/`. Every format change bumps the version (`*_FORMAT_VERSION`) and adds a migration plus a fixture of the old version. All saves share one design library.
- **The loop tolerates gaps.** The game pauses when its tab is hidden and caps catch-up time.
- **Keep modules small and focused.** Prefer a new small file to growing a large one.

## Physics conventions

- **SI units** in the sim (m, kg, s, N, K, rad). Convert only for display. Name ambiguous values with units: `altitudeM`, `thrustN`, `ispS`.
- **World positions are float64** relative to the parent body. Never Float32Array, never sent to the GPU directly. Render relative to the camera (floating origin).
- **y-up, angles counter-clockwise from +x** in the sim; the 2D renderer flips y.
- **Frames:** vessel state is relative to the parent's center in non-rotating axes. Bodies rotate: landed vessels move with the surface, and drag uses velocity relative to the rotating air.
- **Above 1% of c** (`relativity.thresholdFractionOfC`) motion is relativistic, and each vessel keeps its own clock.
- **Scale:** about 1/10 real size with real surface gravity (low Cradle orbit is about 2.4 km/s). The speed of light is real.
- **Parts are solids of revolution** for mass, volume and drag area (area = π d²/4). No lift: drag only.
- **Engine Isp depends on ambient pressure** (vacuum and sea-level Isp).

## Folder layout

```
data/          bodies, parts, tuning, career, tech, starter-rocket (all .json)
docs/          handoff.md (state), decisions.md (every decision), milestone-*.md, archive/, roadmap.md
scripts/       sprite generator, Gemini bundler, science table, flight-check and its baseline
bench/         speed measurements and the scenario fingerprint
src/sim/       pure TypeScript: math/ data/ bodies/ orbit/ power/ vessel/ flight/ world/ career/ save/
  testing/     test support only; sim code never imports it
src/render/    PixiJS: camera, flight, map and builder views, part art (parts/)
src/render3d/  Three.js: the 3D look and the part models
src/ui/        DOM HUD, menus, settings, panels
src/audio/     Web Audio sound and music
src/app/       main loop, scenes, bindings, storage/, dev tools
```

Tests sit next to the code as `*.test.ts`.
