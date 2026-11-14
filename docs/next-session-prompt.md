# Prompt for the next session

For a new Claude Code session opened in this folder, to build Milestone 4.

- **Model:** Opus (choose Opus 5.5 in the app's model picker before sending).
- **Advisor:** Fable. Turn it on with the `/advisor` command and choose Fable. The project also has its own `advisor` subagent (`.claude/agents/advisor.md`), which runs on Fable.
- **Browser pane:** keep it visible while the session works. A hidden pane draws about one frame a second, which makes visual checks slow and frame rates meaningless.

Paste the text below the line. (Earlier prompts are in git history: the Milestone 3b one in commit `c157c8a`.)

---

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). Your job in this session is to **build Milestone 4** (flight interface, map and time warp), which is approved and split into **4a (the flight screen)** and **4b (map, nodes and time warp)**, and then to **write the plan for Milestone 5 as a proposal and stop**.

## Read first

In this order:

1. `CLAUDE.md`: the rules, the decisions log (the block "After Milestone 3b" holds my latest answers), and the short list of things still undecided.
2. `docs/handoff.md`: where things stand, what the code contradicted in the documents, and the hand checks.
3. `docs/milestone-4.md`: the plan you are building, with my answers at the end. It is approved.
4. `docs/milestone-3.md` and `docs/milestone-3b.md`: the rules for the parts and systems the new screens show. They are not repeated.
5. `docs/roadmap.md`: the "Decisions taken" list at the top, and the entry for Milestone 5 (Builder: pick up and place) in part 3, for the proposal at the end.

Then run `npm install` if needed, `npm test` and `npm run build` to confirm a clean start (685 tests passed at the end of the last session), and `git log --oneline` to see how the work has gone. Tell me if anything fails before you change a thing.

## Job 1: build Milestone 4a, then 4b

Follow `docs/milestone-4.md` step by step, in order (A0 to A8, then B0 to B8), without asking me again. For each step: code and tests, `npm test` and `npm run build` passing, a look at the game in the browser for anything visible, tick the step, log any decision in `CLAUDE.md`, commit on `main`. Do not push.

Things that must hold throughout:

- **Nothing that flies today changes.** The golden records (`src/sim/world/golden.test.ts`, `src/sim/world/goldenSideParts.test.ts`), the scripted mission (`src/sim/world/mission.test.ts`) and the scripted career (`src/sim/career/progression.test.ts`) must pass with their current designs and expected values. Never change an expected value to make new work pass.
- **Existing golden records and old-format fixtures are never re-recorded.** New records go in their own files (step B0), recorded on their own; check with `git diff` that no older one changed. `npm run golden:update` rewrites every record, so do not use it for new ones.
- **The Milestone 3b design records pin whole objects** (`vesselStats`, `massProps`, `dragProfile`, `contactShape`). New figures go in new functions or new readout fields, never as new fields of those results (see the plan's "Hard constraints").
- **The physics core, the orbit code and the save format** are touched only where the plan says (B3: rails warp and save format 7; B5: the tick and the loop). If any other step turns out to need them, stop, consult the advisor, and ask me.
- **"Stop and report" means stop.** B4 stops if 16× does not fit the frame.
- **Stay in scope.** No particles, shading or new visual effects (Milestone 6), no builder rework (Milestone 5), no autopilots, still one maneuver node.
- **Spelling:** all user-facing text becomes American (step A1). Write new documentation in American spelling too; do not rewrite old documents just for spelling.

When the code contradicts a document, say so and write it down in `docs/handoff.md`; do not quietly follow one or the other.

## Using the advisor

Consult the Fable advisor at these points, and say in your summary what it changed:

- before step B3 (warp to a point: rails warp and save format 7);
- before step B5 (faster physics warp: the tick and the loop);
- before any other step that turns out to touch the physics core, the orbit code or the save format;
- before you declare 4a done, and before you declare 4b done.

Give it the question, the files involved and what you have tried. If no advisor tool is available, use the `advisor` subagent with the Agent tool; if neither is available, tell me and carry on.

## Hand checks

The plan adds nine hand checks (five for 4a, four for 4b). Add them to `docs/handoff.md` with exact clicks and keys. You cannot do them: they need my hands or my MacBook Air. Looking at the game in the browser pane is worth doing for everything visible, but it is not a hand check, and tests are not one either. Do not tick any of them.

## Job 2: write the Milestone 5 plan, then stop

Only when both halves' "Before calling it done" lists are satisfied.

Write `docs/milestone-5.md` (Builder: pick up and place) in the style of `docs/milestone-4.md`: numbered steps, each with a "done when" and its tests; which steps touch the physics core or the save format; records to take before risky changes; the hand checks it adds; a "Before calling it done" list. Mark it **PROPOSED — NOT APPROVED**. Begin from what the builder code does today (the documents disagree about drag-and-drop versus click-to-add). Ask me, in your summary, the questions the plan depends on.

Do not build Milestone 5. Stop and wait for my approval.

## Finishing

- Update `docs/handoff.md` (state, hand checks, anything the code contradicted), `docs/design-status.md` (the sections the plan names) and `CLAUDE.md` (the current-milestone section and decisions). Do not edit `DESIGN.md` without asking me.
- Give me a short summary: what was built, what B4 measured, what the code contradicted in the documents, what you could not check, the Milestone 5 plan's steps in one line each, and the decisions you need from me.

## How to work

- Explain plainly. I am not a command-line expert: run commands yourself and tell me in plain words what they did. When I must do something, give me exact clicks and keys.
- Be straightforward about anything you could not verify, and about anything that did not work.
- If port 5173 is taken by another session, the `dev-alt` entry in `.claude/launch.json` starts a second server on the next free port.
