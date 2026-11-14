# Handoff: where things stand

Updated on 2026-11-13. Milestone 1 is built (step 18 waits for the user's hand-flown mission). Milestone 2, career and tech tree, is built as described in `docs/milestone-2.md` and waits for the user to play a career by hand. Read `CLAUDE.md` first (the rules and decisions log), then this file, then the parts of `docs/milestone-1.md` you need. `git log --oneline` shows one commit per step.

## State

Steps 1 to 17 are ticked; step 18 is built and committed but left unticked until the user has flown the mission by hand. `npm test` and `npm run build` pass. What is left is the user's: the checks that need a person's ears and hands, listed below, and choosing the next milestone.

Ticked with a caveat, or not yet ticked:

- **Step 14:** export and import are covered by `src/app/storage/storage.test.ts` against an in-memory IndexedDB, not yet tried with real files in a browser.
- **Step 15:** a rebound key in flight after a reload is unit-tested only. UI scale was looked at in the browser at 75% and 200% (the scale in use is capped to fit the window).
- **Step 16:** every sound but the torn parachute was triggered in the dev browser and measured there (`__dh.audio`), not heard. An armed parachute only opens below its safe speed, so tearing one is rare; its sound is covered by `src/audio/audio.test.ts`.
- **Step 17:** the tutorial was played in the browser with real clicks and key presses, with waiting time fast-forwarded by script; `src/app/tutorial.test.ts` also plays it against the real sim.
- **Step 18 is left unticked** until the user has flown the whole mission by hand and checked the frame rate on the reference machine (the `crowd` dev scenario has 12 vessels). Everything else in it is done: `src/sim/world/mission.test.ts` flies the whole mission end to end.
- **Watch for in the hand-flight:** hovering the lander on Lumen. Its engine at 10% gives 40 kN, so hovering takes about 10–17% throttle, and throttle moves 50% per second: a fifth of a second of Shift. If that proves twitchy, a lower thrust limit on the lander is the likely fix.

## Milestone 2 in the code

- `src/sim/career/`: the career's state, research rules (`tech.ts`), costs, science situations, milestones, the per-tick update (`update.ts`, run at the end of `tickWorld`; recovery is paid in `fleet.removeVessel`) and launching (`launch.ts`: `launchRefusal`, `launchDesign`, the funds floor, research and the launchpad).
- Numbers: `data/career.json` and `data/tech.json`. Balance is checked by `src/sim/career/progression.test.ts`, which plays a career with the scripted pilot in `src/sim/testing/flights.ts`.
- UI: `src/ui/careerScreens.ts` (Research, Mission control); the builder's locks and cost line; the mode choice in the main menu.
- The dev menu's "Career: first hop" scenario starts a career with a sounding rocket on the pad.

## How the game is put together

- `src/app/game.ts` is the shell. It owns the mode (`menu`, `spaceCentre`, `builder`, `flight`, `tracking`), the overlays, saving, settings, audio, hints and the tutorial. Start reading here.
- `src/app/flightScene.ts` owns the world while flying or tracking: it steps it with `tickWorld`, builds the flight frame and the map frame, and holds the revert point.
- `src/app/builderScene.ts` owns the design being edited and its undo history.
- `src/sim/world/` is the sim's top level: `state.ts`, `commands.ts`, `step.ts` (one physics step), `advanceVessel.ts` (forces, parachute, steering limit, touchdown), `warp.ts`, `fleet.ts`, `soi.ts`, `rails.ts`, `readouts.ts`, `scenarios.ts`.
- The sim reports what happened as `SimEvent`s (`src/sim/world/events.ts`). Messages (`src/ui/eventMessages.ts`), sounds (`src/audio/eventSounds.ts`), hints and the tutorial all react to them in `onEvents` in `game.ts`. Both switches are exhaustive, so a new event type must be handled in both.
- `src/audio/`: `mix.ts` (pure level curves), `eventSounds.ts` (pure event → sound), `music.ts` (pure phrase composer), `musicPlayer.ts`, `synth.ts` and `audioEngine.ts` (Web Audio).
- `src/app/hints.ts` and `src/app/tutorial.ts` are pure; `src/ui/guide.ts` draws their cards and the highlight ring. Controls the tutorial can point at are tagged with `guideTarget`.

## Checking the game in the browser

- Start it with the `dev` entry in `.claude/launch.json` (the preview tool). It serves http://localhost:5173.
- The dev build exposes `window.__dh`: `world`, `readouts`, `audio` (context state, bus gains, levels and recent sounds), `dispatch(command)`, `loadScenario(id)` (`pad`, `low-orbit`, `falling`, `transfer`, `crowd`) and `advance(steps, heldActions)`.
- **The game only steps when the page animates.** When the browser pane is hidden it runs at about one frame a second. Use `advance` to move time, real key presses for keys, and real clicks to start audio (a DOM `click()` does not count as a user gesture).
- Scope DOM button lookups to `.overlay` or the card in question: the hidden main menu has buttons with the same names.

## The advisor

`.claude/agents/advisor.md` defines an `advisor` subagent on Fable. Consult it before changing the physics core, orbit code, coordinate system or save format, before settling a balance change, and before declaring a milestone done.

## Conventions that are easy to miss

- Every step ends the same way: tests pass, build passes, a look in the browser for anything visible, tick the step in the milestone file, add any decision to the log in `CLAUDE.md`, commit.
- A change to what is saved needs a new `SAVE_FORMAT_VERSION` (now 5), a migration in `src/sim/save/game.ts` and a fixture of the old version (`src/sim/save/fixtures/`). A new field on `VesselState` or `WorldState` is such a change and must also go in `src/sim/save/worldSchema.ts`.
- New tuning constants go in `data/tuning.json`, `src/sim/data/tuningSchema.ts` and the table in `docs/milestone-1.md`.
- The user is not a command-line expert. Explain setup plainly and run commands yourself.
