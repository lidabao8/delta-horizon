# Prompt for the next session

> **Partly used, 2026-11-14.** A planning session did Job 2 (the roadmap, now a proposal in `docs/roadmap.md`, and a proposed next milestone in `docs/milestone-3b.md`) from the documents alone. **Job 1, the code review, has not been done.** The text below is kept as written for whoever does it.

For a new Claude Code session opened in this folder, with the model set to **Fable 5.2** (choose it in the app's model picker before sending). Paste the text below the line.

---

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). This session is **review and planning only: write no game code.** Your two jobs are a code review and a roadmap for everything the game still lacks.

## Read first

In this order: `CLAUDE.md` (rules and decisions log), `docs/handoff.md` (state and hand checks), `docs/design-status.md` (what of `DESIGN.md` is built), `docs/roadmap.md` (the order agreed so far and the `DESIGN.md` review), `DESIGN.md` (the vision; the agreed cuts are already applied), then `docs/milestone-3.md` (the latest milestone: steps 0–7 built, 8–10 set aside). Skim `docs/milestone-1.md` and `docs/milestone-2.md` for the style of a milestone plan.

Then run `npm test` and `npm run build` to confirm a clean start, and run `git log --oneline` to see how the work went.

## Things I can't do yet

I haven't been able to play the game by hand and won't for a while. So:

- **Regression checks:** the scripted mission and career tests (`src/sim/world/mission.test.ts`, `src/sim/career/progression.test.ts`) and the golden regression tests (`src/sim/world/golden.test.ts`) must keep passing in any plan you write.
- **Balance and feel:** plans must not change existing flight feel or balance unless a test shows something is broken. Where a feature has to change balance (heat, for example), say so, and make it a decision for me.
- **Hand checks:** keep the "Waiting for hand checks" list in `docs/handoff.md` in mind. Every plan adds to it. Say where the pile of unchecked work is a risk.

## Job 1: review the code

Look through the code itself, not only the documents, and check the documents against it: they may be out of date. Write `docs/code-review.md` covering:

- **Architecture:** does the code follow the rules in `CLAUDE.md`? Pure sim, fixed step, data-driven content, events, bindings, rails and physics modes, one event finder, versioned saves. Note where it bends them.
- **Correctness risks:** anything that looks wrong or fragile. Cite file and line, and say what input or state would trigger it.
- **Half-finished work:** Milestone 3 steps 8–10, and anything else left partly done.
  - Steps 8–10 cover drawing side parts, legs and booster plumes in flight; the HUD legs indicator and warning; career costs and tech nodes for the new parts; and the scripted booster and legs flights.
- **Technical debt worth paying before more features:** large files, duplicated logic, and tests that check too little. Note whatever will make the next milestones harder.
- **Performance:** what runs every step for every vessel, and what will grow with more parts, vessels and bodies.
- **Tests:** what the suite proves well, and what it misses.

Rank the findings: what to fix first, what can wait, what to leave.

## Job 2: a roadmap for everything not yet built

Rewrite `docs/roadmap.md` to cover all remaining content of `DESIGN.md` within the agreed scope (Eras 0–4, inner planets only, the cuts in `CLAUDE.md`'s design decisions). Include:

- **Finishing Milestone 3 first:** steps 8–10, plus any fixes from your review. Say whether they belong together.
- **The milestones after it:** in order, each with its theme, main additions, what it depends on, whether it changes existing balance, roughly how big it is, and what hand checks it will add. The current order (docking, then heat and structure, then interplanetary) is a starting point, not a rule. Change it if the code shows a better one, and say why.
- **The rest of the game:** everything else `docs/design-status.md` lists as not built, placed in a milestone or explicitly deferred. This covers crew and EVA, contracts and reputation, surface-mounted parts and experiments, comms, ISRU and depots, reusability and booster fly-back, Hardcore reliability, fairings and cargo bays, the remaining tech tree (the agreed target is 30–45 nodes), the remaining SAS modes, RCS, the transfer planner, the other planets, and the extra game modes.
- **Risks and open questions** that need my decisions, each with your recommendation.

Then write a detailed plan for the very next milestone in `docs/milestone-4.md` (or a "Milestone 3b" file if you finish Milestone 3 as its own milestone). Follow the style of `docs/milestone-3.md`:

- numbered steps, each with a "done when" and the tests it needs;
- which steps touch the physics core or the save format;
- golden or fixture records to take before risky changes;
- the hand checks it adds;
- a "Before calling the milestone done" list.

Mark it **proposed, not approved**.

## Finishing

- Record the proposals in `CLAUDE.md`'s decisions log as proposed, not decided.
- Update `docs/handoff.md`'s state.
- Commit with a clear message.
- Show me a short summary: the review's top findings, the roadmap's order with one line per milestone, and the decisions you need from me.
- Wait for my approval before anything gets built.

## How to work

- **Explain plainly.** I'm not a command-line expert: run commands yourself and explain things in plain words.
- **Advisor:** there is an `advisor` subagent in `.claude/agents/advisor.md`. Use it for a second opinion on the riskiest parts of your plan if useful.
- **Be straightforward** about what you couldn't check.
