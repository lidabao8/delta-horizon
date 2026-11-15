# Prompt for the next session: build Milestone 7

Paste everything below the line into a new Claude Code session in the project folder. Set the advisor to Fable first (type `/advisor fable`).

---

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). Your job in this session is to **build all of Milestone 7 (Rendezvous and docking)**, which is approved: first **7a (rendezvous and the parts, steps A0–A10)**, then **7b (collision and docking, steps B0–B8)**. Then **set up the handoff, write the plan for Milestone 5 (Builder: pick up and place) as a proposal, and stop**.

## Read first

In this order:

1. `CLAUDE.md`: the rules, the decisions log (the lines dated 2026-11-15 hold my latest answers), and the short list of things still undecided.
2. `docs/handoff.md`: where things stand, what the code contradicted in the documents, and the hand checks.
3. `docs/milestone-7.md`: the plan you are building. It was written as a proposal, then I answered its questions. **Its section "What the answers change" wins wherever it differs from the rules and steps above it.** The steps were renumbered to match: A0 to A10, then B0 to B8.
4. `docs/milestone-4.md`: the map, node, warp and save-format work Milestone 7 builds on (warp to a point, the warp target, save format 7, the warp records by kind and factor).
5. `docs/milestone-3.md` and `docs/milestone-3b.md`: the attachment tree, feed pools, side columns and separation rules.
6. `docs/roadmap.md`: the "Decisions taken" list, and the entry for Milestone 5 (Builder: pick up and place) in part 3, for the proposal at the end.

Then run `npm install` if needed, `npm test` and `npm run build` to confirm a clean start (797 tests passed at the end of the last session), and `git log --oneline` to see how the work has gone. Tell me if anything fails before you change a thing.

## Job 1: build Milestone 7, 7a then 7b

Follow `docs/milestone-7.md` step by step, in order (A0 to A10, then B0 to B8), without asking me again. For each step: code and tests, `npm test` and `npm run build` passing (run the build before every commit), a look at the game in the browser for anything visible, tick the step, log any decision in `CLAUDE.md`, commit on `main`. Do not push. Satisfy the list "Before calling 7a done" before starting 7b.

Things that must hold throughout:

- **Nothing that flies today changes**, except the one warp change I asked for (A1: no 10× rails level). The golden records (`golden.test.ts`, `goldenSideParts.test.ts`, `goldenWarp.test.ts`, and each new one once recorded), the scripted mission (`mission.test.ts`) and the scripted career (`progression.test.ts`) must pass with their current designs and expected values. Never change an expected value to make new work pass. Where an existing test states a rule I have changed (the list of warp levels, 10× rails, one maneuver node), change it and name it in the commit.
- **Existing golden records and old-format fixtures are never re-recorded.** New records go in their own files, recorded on their own (`UPDATE_GOLDEN=1 npx vitest run <that file>`); check with `git diff` that no older one changed. `npm run golden:update` rewrites the older records, so do not use it.
- **The Milestone 3b design records pin whole objects** (`vesselStats`, `massProps`, `dragProfile`, `contactShape`): new figures go in new functions, never as new fields of those results.
- **A vessel with one maneuver node** predicts, warps and burns bit for bit as before (A3). **A vessel without RCS blocks** has the same torque and feed plan as before (A6). **A blueprint with nothing reversed or docked** assembles to the same objects as before (B2). **Vessels that never touch** fly bit for bit as before (B3).
- **Collision, capture and undocking conserve momentum exactly**, and undocking gives each vessel back exactly what it had (B3, B4, B5).
- **The physics core, the orbit code and the save format** are touched only where the plan says (A1, A2, A3, A6, A8, B1, B2, B3, B4, B5, B6). If any other step turns out to need them, stop, consult the advisor, and ask me.
- **"Stop and report" means stop**, in particular B2: if a side-by-side partner with its own side columns cannot be assembled.
- **Stay in scope.** No builder rework (Milestone 5), no visual effects (Milestone 6), no crew transfer, no autopilots.
- **American spelling** in everything the player reads and in new documents.

When the code contradicts a document, say so and write it down in `docs/handoff.md`; do not quietly follow one or the other.

## Using the advisor

Consult the Fable advisor before A1 (warp levels and the save migration), A2 (save format 8), A3 (chained nodes: the prediction and warp stops), A6 (RCS: forces, torque and feed), A8 (warp targets for vessels not flown), B1 (blueprint format 3, save format 9), B2 (assembly), B3 (collision), B4 (capture), B5 (undocking) and B6 (the control part); before any other step that turns out to touch the physics core, the orbit code or the save format; before you declare 7a done, and before you declare 7b done; and on the draft of the Milestone 5 plan, before you commit it. Give it the question, the files involved and what you have tried. Say in your summary what it changed. If no advisor tool is available, use the `advisor` subagent with the Agent tool; if neither is, tell me and carry on.

## Hand checks

Add Milestone 7's hand checks to `docs/handoff.md` with exact clicks and keys. You cannot do them: they need my hands or my MacBook Air. Looking at the game in the browser pane is worth doing for everything visible, but it is not a hand check. Do not tick any of them. Hand checks 11 and 12 cannot be done by me; do not ask for them. Docking is not tuned by hand: write its starting values down as untested (B8).

## If the session cannot finish

If my usage limit comes near 95%, stop at the end of the current step: commit, update `docs/handoff.md` with exactly where things stand, and rewrite `docs/next-session-prompt.md` as the prompt for a new session that continues from the first unticked step and finishes this job. Then tell me where things stand.

## Job 2: set up the handoff, write the Milestone 5 plan, then stop

Only when the lists "Before calling 7a done" and "Before calling 7b done" are both satisfied:

- Update `docs/handoff.md` (state, findings, hand checks, what Milestone 5 must revisit from Milestone 7), `docs/design-status.md` (the sections the plan names) and `CLAUDE.md` (the current-milestone section and decisions).
- Write `docs/milestone-5.md` (Builder: pick up and place) in the style of `docs/milestone-4.md` and `docs/milestone-7.md`: numbered steps, each with a "done when" and its tests; which steps touch the physics core or the save format; records to take before risky changes; the hand checks it adds; a "Before calling it done" list. Mark it **PROPOSED — NOT APPROVED**. Begin from what the builder code does today (the documents disagree about drag-and-drop versus click-to-add) and from what Milestone 7 left for it (placing docking ports and RCS blocks, showing which way a port faces, aligning side ports). If it runs past about twelve steps, propose a split. Give the draft to the advisor and apply its corrections before you commit.
- Rewrite `docs/next-session-prompt.md` as the prompt for the session that will build Milestone 5 once I approve it.
- Commit, and stop. Do not build Milestone 5.

Give me a short summary: what was built, what the code contradicted in the documents, which existing tests changed and why, what you could not check, the Milestone 5 plan's steps in one line each, what the advisor changed, and the decisions you need from me.

## How to work

- Explain plainly. I am not a command-line expert: run commands yourself and tell me in plain words what they did. When I must do something, give me exact clicks and keys.
- Be straightforward about anything you could not verify, and about anything that did not work.
- If port 5173 is taken by another session, the `dev-alt` entry in `.claude/launch.json` starts a second server on the next free port. The browser pane runs the game slowly while it is hidden; take a screenshot to make it draw, and do not judge timing by it.
