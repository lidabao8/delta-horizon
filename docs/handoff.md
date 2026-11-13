# Handoff: where Milestone 1 stands

Written on 2026-11-13 for a new session. Read `CLAUDE.md` first (the rules), then this file, then the parts of `docs/milestone-1.md` you need. `git log --oneline` shows one commit per step.

## State

Steps 1 to 15 are built, tested and committed. `npm test` passes (454 tests) and `npm run build` passes. Three steps remain: 16 (audio), 17 (tutorial and hints) and 18 (balance and full playthrough), then the "Before calling the milestone done" list in `docs/milestone-1.md`.

Things ticked with a caveat:

- **Step 12:** the hand-flown flight from the pad to a landing on Lumen has not been done. Scripted flights in `src/sim/world/mission.test.ts` cover pad to orbit and the powered landing on Lumen. The hand-flown check belongs to step 18.
- **Step 14:** export and import are covered by `src/app/storage/storage.test.ts` against an in-memory IndexedDB. They have not been tried with real files in the browser, because a download needs the user's permission.
- **Step 15:** rebinding, the conflict warning, UI scale and the colour-safe palette were checked in the browser. Not checked: that the whole UI is usable at 75% and 200%, and a rebound key in flight after a reload (the round trip is unit-tested).

## How the game is put together

- `src/app/game.ts` is the shell. It owns the mode (`menu`, `spaceCentre`, `builder`, `flight`, `tracking`), the overlays, saving, and settings. Start reading here.
- `src/app/flightScene.ts` owns the world while flying or tracking: it steps it with `tickWorld`, builds the flight frame and the map frame, and holds the revert point.
- `src/app/builderScene.ts` owns the design being edited and its undo history.
- `src/sim/world/` is the sim's top level: `state.ts`, `commands.ts`, `step.ts` (one physics step), `warp.ts` (`tickWorld`, rails warp), `fleet.ts`, `soi.ts`, `rails.ts`, `readouts.ts`, `scenarios.ts`.
- The sim reports what happened as `SimEvent`s (`src/sim/world/events.ts`). `src/ui/eventMessages.ts` turns them into on-screen messages. Audio (step 16) and hints (step 17) should react to the same events in the same way: in `onEvents` in `game.ts`.
- Settings are in `src/app/settings.ts` (pure, tested) and `src/app/storage/settingsStore.ts`. `applySettings` in `game.ts` is where a setting takes effect.

## Checking the game in the browser

- Start it with the `dev` entry in `.claude/launch.json` (the preview tool), not with a shell command. It serves http://localhost:5173.
- The dev build exposes `window.__dh`: `world`, `readouts`, `dispatch(command)`, `loadScenario(id)` (`pad`, `low-orbit`, `falling`, `transfer`) and `advance(steps, heldActions)`. `advance` runs fixed steps at once, which is how to fast-forward a flight.
- **The game only steps when the page animates.** When the browser pane is in the background it runs at about one frame a second, so scripted waits are unreliable. Use `advance` to move time, real key presses from the browser tool for keys, and DOM `click()` for buttons.
- Screenshots are scaled: the page is 1024 × 768 CSS pixels shown as 800 × 600. Pointer events dispatched from JavaScript need client coordinates (multiply screenshot coordinates by `window.innerWidth / 800`).
- A game must be started from the main menu before saves work. Dev scenarios run with no current game, so nothing is saved.
- The dev menu sits on top of overlays in the top-left corner. It is dev-only; the backquote key hides it.

## Step 16: audio

Plan text is in `docs/milestone-1.md`. Notes:

- Put it in `src/audio/`. Nothing under `src/sim/` may know about it.
- Volumes already exist in settings (`settings.audio.master`, `effects`, `music`) with sliders in the settings screen; they are stored but drive nothing yet. Hook them up in `applySettings`.
- Continuous sounds need state every frame: `flightReadouts` already gives `throttle`, `thrusting`, `thrustN`, `airDensityKgM3` and `dynamicPressurePa`. One-shot sounds come from `SimEvent`s.
- The audio context must start on the first user input. Stop sound when paused (`pauseMenuOpen`), on the main menu as appropriate, and when the tab is hidden.
- Music has three moods: menu, builder, flight. `setMode` in `game.ts` is where the mood changes.
- "Done when" needs every listed sound heard at the right moment. A session cannot hear; say so plainly, check what can be checked (nodes created, gains following settings, no console errors) and ask the user to listen.

## Step 17: tutorial and hints

- Settings already hold `tutorial`, `hints` and `hintsSeen`, with switches and a reset button in the settings screen.
- The hint triggers should be a pure function of sim events and readouts, so the required test ("hint triggers fire once for the right sim events; a reset makes them fire again") can run without a browser.
- The guided first launch is offered on a new game (`startNewGame` in `game.ts`). It walks through the builder with the starter rocket, launch, staging, the parachute and landing, highlighting the control or panel for each step.
- The tutorial's hop must suit the game as it is: a lander that has been high falls too fast for the parachute unless it is turned side-on (see "Balance" below). Teach a low hop, or teach turning side-on.

## Step 18: balance and full playthrough

Open questions collected while building (also listed under step 18 in `docs/milestone-1.md`):

- **Parachute and re-entry.** Drag depends on shape and attitude (user decision). The starter lander with full tanks, falling tail-first from 20 km, passes 2 km at about 375 m/s and loses its parachute (safe speed 350 m/s). Side-on it passes at about 245 m/s. Parachute values are 800 m² and 350 m/s.
- **Steering.** A bare capsule has 5,000 N·m against about 170 kg·m² and spins up far too fast; the full starter rocket turns at about 1°/s². Consider a cap on angular acceleration, or torque that scales.
- **Ascent.** `mission.test.ts` reaches a 76 × 87 km orbit with stage 2 partly full when the push east after lift-off is 300 steps of steering; a push of 60 steps wastes most of the rocket. The turn is slow to start because of the weak torque.
- **Parachute descents from high up take many minutes at 1×.**
- **Lumen's start position** (mean anomaly 0) was never tuned for a convenient first transfer.
- **Map clutter:** on a near-circular orbit the apoapsis and periapsis labels of the current and planned orbits overlap.
- **Performance** has only been spot-checked (about 60 fps with one or two vessels). The plan asks for a check with several vessels in flight.

The full mission must be flown by hand in the browser, from a new game to standing on Lumen, using only what the game teaches. A session can script it through `window.__dh` as a second-best check, but should tell the user that it was scripted and ask them to fly it.

When values change, update the tables in `docs/milestone-1.md` in the same commit.

## The advisor

`.claude/agents/advisor.md` defines an `advisor` subagent that runs on Fable. `CLAUDE.md` says when to consult it: before changing the physics core, orbit code, coordinate system or save format, and before declaring a milestone done. It is also worth asking before settling a balance change in step 18. Give it the question, the files and what has been tried; it reads code and runs tests but does not edit.

## Conventions that are easy to miss

- Every step ends the same way: tests pass, build passes, a look in the browser for anything visible, tick the step in `docs/milestone-1.md`, add any decision to the log in `CLAUDE.md`, commit.
- A change to what is saved needs a new `SAVE_FORMAT_VERSION`, a migration in `src/sim/save/game.ts` and a fixture of the old version. A new field on `VesselState` or `WorldState` is such a change, and must also be added to `src/sim/save/worldSchema.ts`.
- New `SimEvent` types must be handled in `src/ui/eventMessages.ts` (the switch is exhaustive).
- New tuning constants go in `data/tuning.json` and `src/sim/data/tuningSchema.ts`, and in the table in `docs/milestone-1.md`.
- The user is not a command-line expert. Explain setup plainly and run commands yourself.
