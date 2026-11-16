# Prompt for the next session: build Milestone 5 (Builder: pick up and place), once approved

> Written 2026-11-16 by the session that built Milestone 7 (7a and 7b) and wrote the Milestone 5 proposal. **Use this only after the user has approved `docs/milestone-5.md`** (it is marked PROPOSED and ends with five questions; the answers go into it first, in a section "What the answers change", which then wins). Run this session on **Opus**, and use the **Fable advisor**: the `advisor` subagent (`.claude/agents/advisor.md`), called with the Agent tool. If it cannot be started, say so and carry on.

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). Your job is to build Milestone 5, Builder: pick up and place, as approved: 5a (the builder's interactions, steps A0–A9), then 5b (free placement, steps B0–B6) if the user approved both for this session. Then set up the handoff, and stop.

## Read first

1. `CLAUDE.md`: the rules, the decisions log (the lines dated 2026-11-15 and 2026-11-16 for Milestone 7), and "Proposed, not decided".
2. `docs/handoff.md`: "The user's requests for Milestone 5, the builder" (eight requests, and gimbal), and the Milestone 7 sections for what the code now does (merged docked vessels, the part menu in flight, save format 10).
3. `docs/milestone-5.md`: the plan, with the user's answers.
4. `docs/milestone-3.md` (the attachment tree, columns and side columns, the builder's tree operations) and `docs/milestone-7.md` ("Changed during 7b": docked vessels, the splitter, the part menu) as far as the step in hand needs them.

Then run `npm install` if needed, `npm test` and `npm run build` (975 tests passed when Milestone 7 was finished), and `git log --oneline`. Tell the user if anything fails before you change a thing.

## How to work

- Follow `docs/milestone-5.md` step by step, in order, without asking again; ask only to depart from it or where a step says "stop and report". For each step: code and tests, `npm test` and `npm run build` passing (the build before every commit), a look at the game in the browser for anything visible, tick the step with a short "Built" note, log decisions in `CLAUDE.md`, commit on `main`. Do not push.
- **Nothing that flies today changes.** Every golden record (`golden.test.ts`, `goldenSideParts.test.ts`, `goldenWarp.test.ts`, `goldenRendezvous.test.ts`, `goldenDocking.test.ts`), `mission.test.ts` and `progression.test.ts` pass unchanged. Never change an expected value to make new work pass; where a test states a rule the user changed, change it and name it in the commit. Existing records and fixtures are never re-recorded; new ones go in their own files, recorded alone (`UPDATE_GOLDEN=1 npx vitest run <that file>`), checked with `git status`. `npm run golden:update` rewrites older records: do not use it.
- The Milestone 3b design records pin whole objects (`vesselStats`, `massProps`, `dragProfile`, `contactShape`): new figures go in new functions.
- Every reader of a flying vessel's parts uses `vesselAssembly(vessel, catalog)`; a guard test enforces it. The builder works on designs and uses `assemble`.
- **Consult the advisor** before every step the plan marks (format changes, physics core), before declaring 5a and 5b done, and when something turns out to touch the physics core or a save format unexpectedly (then also ask the user).
- Hand checks: write them in `docs/handoff.md` with exact clicks and keys; you cannot do them. Looking at the game in the browser pane is not a hand check.
- Stay in scope: no gimbal (unless the user's answer to question 5 put it here), no visual effects (Milestone 6), no sprites (S). American spelling in everything the player reads.
- If you run short of usage, stop at the end of a step: commit, update `docs/handoff.md` with exactly where things stand, and rewrite this file as the prompt to continue.
- The game runs from the `dev` entry in `.claude/launch.json` (`dev-alt` on port 5174 if 5173 is taken). The dev build exposes `window.__dh` (`loadScenario(id)`, `advance(steps, heldActions)`, `dispatch(command)`, `world`). The browser pane runs slowly while hidden: take a screenshot before reading a result. Put any scratch test under `src/` and delete it; `console.log` from tests is not shown, so throw an error with the value instead.
- Explain plainly; the user is not a command-line expert. Give exact clicks and keys when they must do something.

## At the end

Update `docs/handoff.md`, `docs/design-status.md` and `CLAUDE.md`; rewrite this file for whatever comes next (the roadmap's next milestone is 6, Visual effects, which needs its own plan and approval); commit; and give the user a short summary: what was built, what the code contradicted in the documents, which existing tests changed and why, what you could not check, what the advisor changed, and the decisions you need from them.
