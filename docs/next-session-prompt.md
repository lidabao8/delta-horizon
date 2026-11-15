# Prompt for the next session: build Milestone 7a

Paste everything below the line into a new Claude Code session in the project folder. Set the advisor to Fable first (type `/advisor fable`).

---

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). Your job in this session is to **build Milestone 7a (rendezvous and the parts)**, the first half of Milestone 7 (Rendezvous and docking), which is approved, and then to **set up the handoff and write the prompt for a new session that builds Milestone 7b (collision and docking)**, and stop.

## Read first

In this order:

1. `CLAUDE.md`: the rules, the decisions log (the lines dated 2026-11-15 hold my latest answers), and the short list of things still undecided.
2. `docs/handoff.md`: where things stand, what the code contradicted in the documents, and the hand checks.
3. `docs/milestone-7.md`: the plan you are building. It was written as a proposal, then I answered its questions. **Its section "What the answers change" wins wherever it differs from the rules and steps above it.** The steps were renumbered to match: 7a is A0 to A10.
4. `docs/milestone-4.md`: the map, node, warp and save-format work 7a builds on (warp to a point, the warp target, save format 7, the warp records by kind and factor).
5. `docs/milestone-3.md` and `docs/milestone-3b.md`: the attachment tree, feed pools and separation rules.

Then run `npm install` if needed, `npm test` and `npm run build` to confirm a clean start (797 tests passed at the end of the last session), and `git log --oneline` to see how the work has gone. Tell me if anything fails before you change a thing.

## Job 1: build Milestone 7a

Follow `docs/milestone-7.md` step by step, in order (A0 to A10), without asking me again. For each step: code and tests, `npm test` and `npm run build` passing (run the build before every commit), a look at the game in the browser for anything visible, tick the step, log any decision in `CLAUDE.md`, commit on `main`. Do not push.

Things that must hold throughout:

- **Nothing that flies today changes**, except the one warp change I asked for (A1: no 10× rails level). The golden records (`golden.test.ts`, `goldenSideParts.test.ts`, `goldenWarp.test.ts`), the scripted mission (`mission.test.ts`) and the scripted career (`progression.test.ts`) must pass with their current designs and expected values. Never change an expected value to make new work pass. Where an existing test states a rule I have changed (the list of warp levels, 10× rails), change it and name it in the commit.
- **Existing golden records and old-format fixtures are never re-recorded.** New records go in their own files, recorded on their own (`UPDATE_GOLDEN=1 npx vitest run <that file>`); check with `git diff` that no older one changed. `npm run golden:update` rewrites the older records, so do not use it.
- **The Milestone 3b design records pin whole objects** (`vesselStats`, `massProps`, `dragProfile`, `contactShape`): new figures go in new functions, never as new fields of those results.
- **A vessel with one maneuver node** predicts, warps and burns bit for bit as before (A3). **A vessel without RCS blocks** has the same torque and feed plan as before (A6).
- **The physics core, the orbit code and the save format** are touched only where the plan says (A1, A2, A3, A6, A8). If any other step turns out to need them, stop, consult the advisor, and ask me.
- **"Stop and report" means stop.**
- **Stay in scope.** No docking, capture or vessel collision (that is 7b), no builder rework (Milestone 5), no visual effects (Milestone 6), no autopilots.
- **American spelling** in everything the player reads and in new documents.

When the code contradicts a document, say so and write it down in `docs/handoff.md`; do not quietly follow one or the other.

## Using the advisor

Consult the Fable advisor before A1 (warp levels and the save migration), A2 (save format 8), A3 (chained nodes: the prediction and warp stops), A6 (RCS: forces and feed) and A8 (warp targets for vessels not flown), before any other step that turns out to touch the physics core, the orbit code or the save format, and before you declare 7a done. Give it the question, the files involved and what you have tried. Say in your summary what it changed. If no advisor tool is available, use the `advisor` subagent with the Agent tool; if neither is, tell me and carry on.

## Hand checks

Add 7a's hand checks to `docs/handoff.md` with exact clicks and keys. You cannot do them: they need my hands or my MacBook Air. Looking at the game in the browser pane is worth doing for everything visible, but it is not a hand check. Do not tick any of them. Hand checks 11 and 12 cannot be done by me; do not ask for them.

## Job 2: set up the handoff, write the prompt for 7b, then stop

Only when the list "Before calling 7a done" in `docs/milestone-7.md` is satisfied:

- Update `docs/handoff.md` (state, findings, hand checks, anything the code contradicted), `docs/design-status.md` (the sections the plan names) and `CLAUDE.md` (the current-milestone section, so it says 7b is next, and the decisions).
- Rewrite `docs/next-session-prompt.md` as the prompt for a new session that builds **Milestone 7b** (steps B0 to B8) and finishes Milestone 7. Write it in the style of this prompt: what to read first, the rules that must hold (with 7b's: records first in B0, momentum conserved exactly in collision, capture and undocking, stop and report if a side-by-side partner with its own side columns cannot be assembled), when to consult the advisor (B1, B2, B3, B4, B5, B6, and before declaring 7b done), the hand checks, and a final job: update `docs/handoff.md`, `docs/design-status.md` and `CLAUDE.md` for the end of Milestone 7, then write a proposal for the next milestone in `docs/roadmap.md`'s order after Milestone 7 (Milestone 5: Builder, pick up and place) as `docs/milestone-5.md` marked **PROPOSED — NOT APPROVED**, give it to the advisor, and stop for my approval.
- Commit, and stop. Do not start 7b.

Give me a short summary: what was built, what the code contradicted in the documents, which existing tests changed and why, what you could not check, what the advisor changed, and any decisions you need from me.

## How to work

- Explain plainly. I am not a command-line expert: run commands yourself and tell me in plain words what they did. When I must do something, give me exact clicks and keys.
- Be straightforward about anything you could not verify, and about anything that did not work.
- If my usage limit comes near 95%, stop at the end of the current step, commit, and tell me where things stand.
- If port 5173 is taken by another session, the `dev-alt` entry in `.claude/launch.json` starts a second server on the next free port. The browser pane runs the game slowly while it is hidden; take a screenshot to make it draw, and do not judge timing by it.
