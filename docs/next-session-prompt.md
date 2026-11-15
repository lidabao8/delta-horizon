# Prompt for the next session: finish Milestone 7 (from step A4), then propose Milestone 5

> Written 2026-11-15 by the session that built steps A0–A3 of Milestone 7a and was then asked to stop. Run this session on **Opus**, and use the **Fable advisor**: the `advisor` subagent (`.claude/agents/advisor.md`, model Fable), called with the Agent tool.

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). Your job is to finish Milestone 7 (Rendezvous and docking), which is approved: the rest of 7a (**steps A4 to A10; A0–A3 are built**), then 7b (steps B0–B8). Then set up the handoff, write the plan for Milestone 5 (Builder: pick up and place) as a proposal, and stop.

## Read first

In this order:

1. `CLAUDE.md`: the rules, the decisions log (the lines dated 2026-11-15, including "(7a, A0–A1)", "(7a, A2)" and "(7a, A3)"), and the short list of things still undecided.
2. `docs/handoff.md`: its first section, "Milestone 7a ... (in progress)", says exactly where things stand, what is decided for the coming steps, what the advisor changed, and what the code contradicted.
3. `docs/milestone-7.md`: the plan. Its section "What the answers change" wins wherever it differs from the rules and steps above it. Steps A0–A3 have "Built" notes: read them, they describe the code you build on (save format 8, targets, the chain of maneuver nodes).
4. `docs/milestone-4.md` (map, node, warp, save format 7) and `docs/milestone-3.md` / `docs/milestone-3b.md` (attachment tree, feed pools, side columns, separation), as far as the step in hand needs them.
5. `docs/roadmap.md`: the "Decisions taken" list, and the entry for Milestone 5 in part 3, for the proposal at the end.

Then run `npm install` if needed, `npm test` and `npm run build` to confirm a clean start (846 tests passed when the last session stopped), and `git log --oneline` to see how the work has gone. Tell me if anything fails before you change a thing.

## Job 1: finish Milestone 7

Follow `docs/milestone-7.md` step by step, in order (A4 to A10, then B0 to B8), without asking me again. **A4 is started:** `src/sim/orbit/approach.ts` and its test exist; `docs/handoff.md` lists what is left of it. For each step: code and tests, `npm test` and `npm run build` passing (run the build before every commit), a look at the game in the browser for anything visible, tick the step and add a short "Built" note under it, log any decision in `CLAUDE.md`, commit on `main`. Do not push. Satisfy the list "Before calling 7a done" before starting 7b.

Things that must hold throughout:

* Nothing that flies today changes. The golden records (`golden.test.ts`, `goldenSideParts.test.ts`, `goldenWarp.test.ts`, `goldenRendezvous.test.ts`, and each new one once recorded), the scripted mission (`mission.test.ts`) and the scripted career (`progression.test.ts`) must pass with their current designs and expected values. Never change an expected value to make new work pass. Where an existing test states a rule I have changed, change it and name it in the commit.
* Existing golden records and old-format fixtures are never re-recorded. New records go in their own files, recorded on their own (`UPDATE_GOLDEN=1 npx vitest run <that file>`); check with `git status` and `git diff` that no older one changed. `npm run golden:update` rewrites the older records, so do not use it.
* The Milestone 3b design records pin whole objects (`vesselStats`, `massProps`, `dragProfile`, `contactShape`): new figures go in new functions, never as new fields of those results.
* **Save format 8 is frozen** (see `docs/handoff.md`): steps A4–A9 must not change what is saved. 7b's format 9 is defined in B1.
* A vessel without RCS blocks has the same torque and feed plan as before (A6). A blueprint with nothing reversed or docked assembles to the same objects as before (B2). Vessels that never touch fly bit for bit as before (B3).
* Collision, capture and undocking conserve momentum exactly, and undocking gives each vessel back exactly what it had (B3, B4, B5).
* The physics core, the orbit code and the save format are touched only where the plan says (A6, A8, B1, B2, B3, B4, B5, B6). If any other step turns out to need them, stop, consult the advisor, and ask me.
* "Stop and report" means stop, in particular B2: if a side-by-side partner with its own side columns cannot be assembled.
* Stay in scope. No builder rework (Milestone 5), no visual effects (Milestone 6), no crew transfer, no autopilots.
* American spelling in everything the player reads and in new documents.

When the code contradicts a document, say so and write it down in `docs/handoff.md`; do not quietly follow one or the other.

## Using the advisor

Consult the Fable advisor (the `advisor` subagent, with the Agent tool) before A6 (RCS: forces, torque and feed; see the open question about the torque clamp in `docs/handoff.md`), A8 (warp targets for vessels not flown), B1 (blueprint format 3, save format 9), B2 (assembly), B3 (collision), B4 (capture), B5 (undocking) and B6 (the control part); before any other step that turns out to touch the physics core, the orbit code or the save format; before you declare 7a done, and before you declare 7b done; and on the draft of the Milestone 5 plan, before you commit it. Give it the question, the files involved and your proposed design; it runs in the background for several minutes, so do not edit the files it is reading while it works. Say in your summary what it changed. If the subagent is not available, tell me and carry on.

## Hand checks

Add Milestone 7's hand checks to `docs/handoff.md` with exact clicks and keys (A10 for 7a, B8 for 7b). You cannot do them: they need my hands or my MacBook Air. Looking at the game in the browser pane is worth doing for everything visible, but it is not a hand check. Do not tick any of them. Hand checks 11 and 12 cannot be done by me; do not ask for them. Docking is not tuned by hand: write its starting values down as untested (B8).

## Usage

Check usage from time to time. **At 80% of my usage limit, stop at the end of the current step:** commit, update `docs/handoff.md` with exactly where things stand, and rewrite this file as the prompt for a new session that continues from the first unticked step. Then tell me where things stand.

## Job 2: set up the handoff, write the Milestone 5 plan, then stop

Only when the lists "Before calling 7a done" and "Before calling 7b done" are both satisfied:

* Update `docs/handoff.md` (state, findings, hand checks, what Milestone 5 must revisit from Milestone 7), `docs/design-status.md` (the sections the plan names) and `CLAUDE.md` (the current-milestone section and decisions).
* Write `docs/milestone-5.md` (Builder: pick up and place) in the style of `docs/milestone-4.md` and `docs/milestone-7.md`: numbered steps, each with a "done when" and its tests; which steps touch the physics core or the save format; records to take before risky changes; the hand checks it adds; a "Before calling it done" list. Mark it PROPOSED — NOT APPROVED. Begin from what the builder code does today (the documents disagree about drag-and-drop versus click-to-add) and from what Milestone 7 left for it (placing docking ports and RCS blocks, showing which way a port faces, aligning side ports). If it runs past about twelve steps, propose a split. Give the draft to the advisor and apply its corrections before you commit.
* Rewrite this file as the prompt for the session that will build Milestone 5 once I approve it.
* Commit, and stop. Do not build Milestone 5.

Give me a short summary: what was built, what the code contradicted in the documents, which existing tests changed and why, what you could not check, the Milestone 5 plan's steps in one line each, what the advisor changed, and the decisions you need from me.

## How to work

* Explain plainly. I am not a command-line expert: run commands yourself and tell me in plain words what they did. When I must do something, give me exact clicks and keys.
* Be straightforward about anything you could not verify, and about anything that did not work.
* The game runs from the `dev` entry in `.claude/launch.json`; if port 5173 is taken, `dev-alt` starts a second server. The dev build exposes `window.__dh` (`loadScenario('rendezvous')` gives two vessels 2 km apart in orbit; `advance(steps)` moves time). The browser pane runs the game slowly while it is hidden: a key press or a button click often shows only on the next screenshot, so take one before reading the result, and do not judge timing by it.
* Do not put a scratch test outside the project or run vitest with another root (it scans the whole disk); put a temporary `*.test.ts` under `src/` and delete it. Test output from `console.log` is not shown; throw an error with the value instead. A variable named `window` or `document` under `src/sim/` fails the boundary test.
