# Prompt for the next session

For a new Claude Code session opened in this folder.

- **Model:** Opus (choose Opus 5.5 in the app's model picker before sending).
- **Advisor:** Fable. Turn the advisor on with the `/advisor` command and choose Fable (it was switched off with `/advisor off` at the end of the planning session). The project also has its own `advisor` subagent, which runs on Fable.

Paste the text below the line. (The earlier prompt in this file asked for a code review and a roadmap; the roadmap was written, the code review was not. That prompt is in git history, commit `a938310`.)

---

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). Your job in this session is to **build Milestone 3b**, which finishes Milestone 3, and then to **write the plan for Milestone 4 and stop**.

## Read first

In this order:

1. `CLAUDE.md`: the rules, the decisions log, and the short list of things still undecided.
2. `docs/handoff.md`: where things stand and the hand checks that wait for me.
3. `docs/milestone-3b.md`: the plan you are building. It is approved.
4. `docs/milestone-3.md`: the rules for every part and system 3b touches. They are not repeated in 3b.
5. `docs/roadmap.md`: the "Decisions taken" list at the top, part 2 (why 3b), and the entry for Milestone 4 in part 3. Skim the rest.

Then run `npm install` if needed, `npm test` and `npm run build` to confirm a clean start, and `git log --oneline` to see how the work has gone. Tell me if anything fails before you change a thing.

## Job 1: build Milestone 3b

Follow `docs/milestone-3b.md` step by step, in order, without asking me again. For each step: code and tests, `npm test` and `npm run build` passing, a look at the game in the browser for anything visible, tick the step, log any decision in `CLAUDE.md`, commit.

Things that must hold throughout:

- **Nothing that flies today changes.** The golden regression tests (`src/sim/world/golden.test.ts`), the scripted mission (`src/sim/world/mission.test.ts`) and the scripted career (`src/sim/career/progression.test.ts`) must pass with their current designs and expected values. Never change an expected value to make new work pass.
- **Existing golden records and old-format fixtures are never re-recorded.** Step 0 only adds records. Check with `git diff` that none changed.
- **No step is expected to touch the physics core or the save format.** If one turns out to need either, stop, consult the advisor, and ask me.
- **"Stop and report" means stop.** Step 1 (does a booster make a Lumen flyby possible on the 9 t launchpad?) and step 2 (does a boosted rocket really carry more than a stack?) may find something about the game's balance. Report it to me with a recommendation. Do not change a part, a limit or an existing tech node to make a check pass.
- **Stay in scope.** No particles, engine shrouds, new HUD widgets or builder rework: those belong to later milestones (`docs/milestone-3b.md`, "Out").

The plan was written from the documents alone, without reading the code. Step 0 therefore begins by looking at what already exists. **When the code contradicts a document, say so and write it down** in `docs/handoff.md` under "Planning state"; do not quietly follow one or the other. A full code review was never done, so these notes are the nearest thing to it.

## Job 2: write the Milestone 4 plan, then stop

Only when everything in 3b's "Before calling the milestone done" list is satisfied.

Write `docs/milestone-4.md` (Flight interface, map and time warp) in the style of `docs/milestone-3.md`: numbered steps, each with a "done when" and its tests; which steps touch the physics core or the save format; golden or fixture records to take before risky changes; the hand checks it adds; a "Before calling the milestone done" list. Mark it **PROPOSED — NOT APPROVED**.

It must contain what I have already decided (the "Decisions taken" list in `docs/roadmap.md`):

- A clickable SAS mode menu beside the attitude indicator; an atmosphere bar (blue to black, with an arrow for the rocket); a time-warp indicator in the KSP style.
- Better maneuver node creating, moving, fine editing and deleting. Still one node per vessel.
- Warp to a point: to the node, to a clicked point on the orbit, to the next apoapsis, periapsis or change of sphere of influence. It goes through the shared event finder, so warp still never passes an earlier event.
- **Faster physics warp, by the rules I approved:** more fixed steps per frame and never a larger step; the highest level set by measuring a step's cost, not chosen in advance; engines off above 4×; an automatic drop near the ground and when the parachute opens; the indicator never claims a speed the game is not delivering. Plan the measuring as its own step, and say what cannot be measured without my MacBook Air.
- Δv left in the stage and in the vessel, shown during flight; time to impact and the latest moment to start a braking burn.
- A flight report when a flight ends (graphs of altitude, speed and propellant against time, with events marked) and a record of what the flight achieved, in every mode.
- A small Lumen transfer helper: the map marks the next window and can place the node.
- A short pause between touchdown and the landed screen.
- User-facing "programme" becomes "program".

That is a lot for one milestone. If the plan runs past about twelve steps, propose splitting it in two (the flight screen first, the map and warp second) and say so.

Ask me, in your summary, the questions the plan depends on: whether all user-facing text should move to American spelling (the game also says "centre" and "colour"), and which of the hand checks in `docs/handoff.md` I have done.

**Do not build Milestone 4.** Stop and wait for my approval.

## Using the advisor

Consult the Fable advisor at these points, and say in your summary what it changed:

- before step 1 of 3b settles the two tech node costs;
- before any step that turns out to touch the physics core, the orbit code or the save format;
- before you declare Milestone 3b done;
- on the faster-warp and warp-to-a-point steps of the Milestone 4 plan, before you finish writing them.

Give it the question, the files involved and what you have tried. If no advisor tool is available in the session, use the `advisor` subagent with the Agent tool; if neither is available, tell me and carry on.

## Hand checks

Thirteen checks in `docs/handoff.md` wait for a person, and 3b adds three. You cannot do them: they need my hands, my ears or my MacBook Air. Looking at the game in the browser pane is worth doing for everything visible, but it is not a hand check, and tests are not one either. Do not tick any of them. Add 3b's new checks to the list with exact clicks and keys.

## Finishing

- Update `docs/handoff.md` (state, hand checks, anything the code contradicted), `docs/milestone-3.md` (tick steps 8–10 with a pointer to 3b), `docs/design-status.md` (§2 and §9, as 3b's step 6 says) and `CLAUDE.md` (the current-milestone section and any decisions). Do not edit `DESIGN.md` without asking me.
- Commit after each step with a clear message, on `main` as the earlier steps were. Do not push.
- Give me a short summary: what was built, what each "stop and report" check found, what the code contradicted in the documents, what you could not check, the Milestone 4 plan's steps in one line each, and the decisions you need from me.

## How to work

- **Explain plainly.** I am not a command-line expert: run commands yourself and tell me in plain words what they did. When I must do something, give me exact clicks and keys.
- **Be straightforward** about anything you could not verify, and about anything that did not work.
