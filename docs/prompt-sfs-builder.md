# Prompt for a new session: the Spaceflight Simulator style builder (free adjacency and rotation)

> Written 2026-11-17 at the end of the session that built Milestone 5. The user asked for the builder to behave **exactly like Spaceflight Simulator's (SFS)**: parts placed anywhere on a grid, joined by touching (adjacency), and rotatable. That is a rewrite of how rockets are stored and flown, not a builder tweak, so it was left for a fresh session with a plan and the user's approval. `docs/next-session-prompt.md` (Milestone 8, science) is a separate task; do this one when the user says which comes first. Run on **Opus**; for reviews use the `advisor` subagent with `model: "opus"` if the Fable one is out of usage credits (say so in `docs/handoff.md`).

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user is not a command-line expert: run setup yourself, explain plainly, give exact clicks and keys when they must do something.

## Read first

1. `CLAUDE.md` (rules), `docs/decisions.md` (the decisions log; the 2026-11-16 and 2026-11-17 lines for Milestone 5) and `docs/handoff.md` ("Milestone 5: the builder", known limits, hand checks 40–48).
2. `docs/milestone-5.md`: what the builder does now: the workbench with loose pieces, drag and click to carry, sections (`src/sim/vessel/sections.ts`), grid snapping, free placement on sides (`alongM`) and off-axis on faces (`acrossM`), formats 3 and 11.
3. The code that assumes a tree of axial stacks, which is what this changes: `src/sim/vessel/assemble.ts` (core column, side columns, `placeColumnAt`), `tree.ts`, `builder.ts`, `sections.ts`, `feed.ts` (an engine fires when last in its column; tank reach by walking the tree), `staging.ts` and `src/sim/world/separation.ts`/`split.ts` (separation by subtree), `massProps.ts` (contact rectangles, mass, inertia), `drag.ts` (end-on drag by column), `merged.ts` (docking), `src/sim/world/advanceVessel.ts` and `src/sim/flight/` (thrust is along the vessel's axis, with a signed across offset giving torque), `src/render/builderView/`, `src/app/builderScene.ts`.

Then `npm install` if needed, `npm test` and `npm run build` (about 1,066 tests pass), `git log --oneline | head`. Tell the user if anything fails first.

## What SFS does (the target)

Parts are free objects with a position and a rotation on a grid. Any part can go anywhere; two parts are connected when their faces touch (adjacency), and a connected set is one rocket; a part touching nothing is not part of it. Parts can be rotated (in steps, and freely) and flipped; a tank on its side is a tank on its side; engines can point sideways or backward, so a rocket can have thrust in any direction. Select, drag, rotate and delete are direct. Staging and separation work on the connection graph.

## The hard parts (put these to the user in the plan)

- **The sim is a stack model.** Parts are solids of revolution on an axis (`acrossM`, column order); thrust is along the vessel's axis; mass, drag area, contact and feed all use columns. Rotation means a part's axis need not be the vessel's, so mass properties (2D moments are fine), **thrust vectors** (x and y components, torque from the line of action), drag (area facing the airflow), contact shape and the engine-fires/feed rules all need a general form. Decide how far to go: full rotation by any angle, or 90° steps first.
- **Adjacency replaces the attachment tree.** Connection by touching can make loops and ambiguous roots; staging, separation (`splitAtDecouplers`), `autoStage`, `Pilot.stageDue`, docking merge and the engineer's panel all walk the tree today. A connection graph with a root (the capsule) and decouplers as cut points is the natural replacement.
- **Nothing that flies today may change.** Every golden record, `mission.test.ts`, `progression.test.ts` and every save fixture must pass unchanged. A sound way: a new blueprint format with explicit transforms (position, rotation) per part, where a legacy design migrates by reading its current assembly's positions exactly, and the stack assembly stays as a special case that gives bit-for-bit identical figures; the general code path is used only by designs that need it. The user must approve the format, the migration and the new records.
- **Saves and the builder's workbench** (loose pieces, undo, `upgradeBlueprint`) all read blueprints; a new format needs migrations, fixtures and load-and-continue tests (see how formats 3 and 11 were done in `docs/milestone-5.md`).

## How to work

- **Plan first.** Write `docs/milestone-sfs.md` in the style of the other milestone files (goal, rules with starting values, numbered steps with "done when", what touches the physics core and the save format and where the advisor is consulted, records first, hand checks, before-calling-it-done list, questions for the user), and **wait for the user's approval** before building. Ask about: rotation granularity (90° steps, 15°, free), how far "exactly like SFS" goes (flipping, snapping rules and node markers, connection by touching only, copy/paste of assemblies), whether the old stack designs keep their staging and numbers, and the order (builder first on stack-equivalent designs, then rotation, then flight support).
- Then follow the plan step by step without asking again; chain `npm test && npm run build && git commit` so a failure stops the commit; look at the game in the browser pane for anything visible (it runs slowly while hidden: wait, then screenshot; the page's CSS size can differ from the screenshot's); tick steps with a short "Built" note; log decisions in `docs/decisions.md`; commit on `main`, do not push.
- Existing records and fixtures are never re-recorded; new ones go in their own files (`UPDATE_GOLDEN=1 npx vitest run <that file>`), checked with `git status`. Do not use `npm run golden:update`.
- Every reader of a flying vessel's parts uses `vesselAssembly(vessel, catalog)` (guard test `mergedAssembly.test.ts`).
- Consult the advisor before the format, before each change to the physics core (mass, thrust, drag, contact, feed, separation), and before declaring done.
- Hand checks go in `docs/handoff.md` with exact clicks and keys; you cannot do them.
- American spelling in everything the player reads. Stay in scope (no science, comms, heat).
- If you run short of usage, stop at the end of a step, commit, update `docs/handoff.md` and rewrite this file as the prompt to continue.

## At the end

Update `docs/handoff.md`, `docs/design-status.md`, `CLAUDE.md`; rewrite this file; commit; and summarize for the user: what was built, what the code contradicted in the documents, which existing tests changed and why, what you could not check, what the advisor changed, and the decisions you need.
