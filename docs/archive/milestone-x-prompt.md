# Prompt for a cloud session on Milestone X: the bigger tech tree

> Written 2026-12-15 at the end of Milestone T, as its prompt asked. Run on **Opus 5.5** in a **cloud session** on the GitHub repo `lidabao8/delta-horizon`. Milestone X needs Milestone T (the other targets), which needs I (interstellar drives), A (antimatter) and R (relativity). As of this writing T is built on the branch `claude/milestone-t` (made from `claude/milestone-i`, made from `claude/milestone-a`, made from `claude/milestone-r`) and none of the four is merged into `main`. The session below works either way: it branches from `main` if T has been merged by then, otherwise from `claude/milestone-t`. Paste everything below the line.

---

You are planning and then building Milestone X (the bigger tech tree) of Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user, Terence, is not a command-line expert and wants a complete, playable game. Run commands yourself and explain things plainly.

Where the game stands:

- Milestone N (the Neighborhood) is merged into main: a massless root body `neighborhood` (`space: true`) holds the stars at fixed positions; Halcyon (home) and Cinder with its planet Gloam; deep warp; a stellar map.
- Milestone R (Relativity): motion above 1% of c uses proper velocity, every vessel keeps its own clock (`clockLagS`), a relativistic flip-and-burn planner and program fly trips to another star.
- Milestone A (Antimatter): Penning traps, six accelerator rings, the Fusion Power Plant, the Antimatter Reactor, the catalyzed fusion and beam-core drives. **11 tech nodes, 20,000 science in all** (the user's choice, 2026-12-15).
- Milestone I (Interstellar drives): the interstellar medium, the Bussard ramjet, magnetic and light sails with the Laser Array I, dust and Whipple Shields, the comms data rate. **9 tech nodes, 32,700 science**, Science mode only.
- Milestone T (the other targets): the Twins (Kindle and Spark, planets Tinder and Soot, 0.85 ly), Lantern (a neutron star with a pulsar beam, 2.1 ly), the Maw (a black hole, 106 ly), gravitational time dilation near those two; save format 31. T added no tech nodes. **T's science multipliers** (`data/career.json`): Kindle and Spark 6× sponsor, low space 30, high space 15; Tinder 12×, landed 40, flying 25/25, space 25/18; Soot 12×, landed 45, space 28/18; Lantern 15×, low space 1,500 (below 2,000 km, inside the beams' danger zone), high space 1,100; the Maw 20×, low space 4,000 (below 10 horizon radii), high space 1,800.

Milestone X is the final pass over the tech tree (umbrella plan section 3, the X table): it splits today's single Fusion node into a Fusion era branch (Fusion drives, Fusion reactors, Droplet radiators, Zero boil-off cryo), adds a Deep space branch (Deep space network, Stellar cartography, and places I's Magnetic sails and Interstellar probes where they belong), and sets the costs of every node from the start to the last interstellar one so the whole tree paces well in Science mode. It is the one milestone expected to change the balance audit and the balance table.

It is the last of the planned milestones toward interstellar flight.

## You are in a cloud session

- Pick the starting point. Run `git fetch origin`. If main already contains Milestone T (`docs/milestone-t.md` exists on main, or `git log origin/main --oneline | grep "T10"` finds it), branch from `origin/main`. Otherwise branch from `origin/claude/milestone-t`. Either way, name the branch `claude/milestone-x` and tell the user which base you used.
- Run `npm install` first.
- There may be no browser pane. If you can't look at the game, say so plainly for each visual step (above all the tech tree screen) and list what the user should look at locally. Don't claim you checked something you couldn't see.
- Commit after each step and push your branch so the user can pull it. Never push to main (every push to main publishes the game to GitHub Pages) and never merge.
- Keep CPU use moderate: prefix test runs with `nice` and use `VITEST_MAX_WORKERS=3`. Never run at full CPU. When a test run is stopped or times out, check that no vitest worker is left running (`ps aux | grep vitest`) and stop the ones you started.

## Read first

- `CLAUDE.md`, and follow it throughout, above all the Flight impact rules and the current focus (Science and Sandbox modes; no career work unless the user says so).
- `docs/plan-interstellar.md`:
  - section 2, question 9 (tech costs, and that new nodes also appear in Career, which is on hold; recommended: tune costs for Science mode and leave Career's economy alone; decided for A's 11 nodes only)
  - milestone X in section 3 (the branch table); section 4: X is balance-sensitive, not flight-sensitive; expected result "balance audit and balance table change; Career's failing checks stay as they are"
- `docs/milestone-t.md` section 7 ("As built"), `docs/milestone-i.md` sections 1.7 and 7, `docs/milestone-a.md` (its tech section): how the 20 interstellar nodes were placed and priced.
- `docs/balance-audit.md` (findings F1–F12, proposals P1–P8 and five open questions, still waiting for the user) and `docs/balance-table.md` (regenerated with `UPDATE_BALANCE_TABLE=1`).
- `docs/handoff.md`: the N, R, A, I and T entries and the "Flight checks" section. On `claude/milestone-t`, 74 of 107 flight checks fail (75 in the baseline file: `treePacing` started passing when T added science; no baseline was saved).
- Search `docs/decisions.md` for "tech", "node", "science", "Science mode", "Career", "balance", "treePacing", "multiplier", "launchpad", "Milestone A" and "Milestone I" before changing those systems. Don't read either doc whole.
- The code X builds on, starting with:
  - `data/tech.json` (55 nodes, `costScience`, `requires`, `requiresMilestones`, `requiresAnyMilestone`, `unlocks`; `retired`) and its schema; which parts each node unlocks
  - `data/career.json` (science multipliers, rule presets), `src/sim/career/` (science, tech, Science mode, the audits in `src/sim/career/audit/`, above all `treePacing.test.ts`), `src/sim/career/experiments.test.ts` (it has only a floor: the whole game must hold more than 1.25 × the tree; there is no upper cap, and the user removed the rule of one on 2026-12-15)
  - `scripts/science-table.mjs` (`npm run science-table`) and `src/sim/career/balanceTable.test.ts`
  - the tech tree screen in `src/ui/` (layout of branches, how many nodes it can show)
  - `src/sim/save/game.ts` (format 31): what a save holds for researched nodes, and what happens to a researched node that is split or renamed

## The balance numbers today (from `npm run science-table` on `claude/milestone-t`)

- The tree: 55 nodes, 60,043 science. Before A: 35 nodes, 7,343 (the Fusion node 1,200 is the top). A: 11 nodes, 20,000. I: 9 nodes, 32,700.
- Science on offer (caps of every subject): about 370,000 in all. Halcyon's system (planets, moons and gas giants) 29,400; between the stars (the space body) 43,200; Cinder and Gloam 6,000; the Twins 12,200; Lantern 84,800; the Maw 194,400.
- So today: the pre-A tree is 0.25 of Halcyon's system; A's branch is paid well before the first star trip; A and I together (52,700) are paid by Halcyon's system plus the space between the stars (72,600); Lantern and the Maw then hold far more than the whole tree.

The numbers X must meet (put them in the plan as tests, and change them only with the user's yes):

1. Every era's nodes can be bought with the science reachable before that era's first trip needs them: the Fusion era from Halcyon's system; antimatter before the first star trip; I's drives before the trips to Lantern and the Maw, which need them.
2. The whole tree costs less than the whole game offers (`experiments.test.ts`, more than 1.25 × the tree). There is no upper limit (the user, 2026-12-15).
3. `treePacing` keeps passing; the other career audits that fail today stay as they are (Career is on hold).
4. No part, body, constant or multiplier changes as a side effect. If the plan needs a multiplier changed (for example Lantern's or the Maw's, which are now very large), ask the user first.

## Phase 1: write the plan, then stop

Write `docs/milestone-x.md` in the same shape as `docs/milestone-t.md`, covering:

- the tree as it is and as proposed: every node with its cost, its branch, what it needs and what it unlocks, as tables by branch
- the Fusion era split: which parts move from today's single Fusion node to which new node; what a save that already researched Fusion gets (all four, most likely)
- the Deep space branch: what Deep space network and Stellar cartography unlock (umbrella: long-range dishes; star targets on the map), and whether I's Magnetic sails and Interstellar probes move into it
- costs, checked with `npm run science-table` against the numbers above; a pacing table (science reachable at each stage against the nodes due by then)
- Career: whether the new nodes show there (Career is on hold; umbrella recommendation: tune for Science mode, leave Career's economy alone)
- the expected flight and balance impact: flight-check should show no change from the 74/107 of T's branch; the balance table and audit regenerate
- numbered steps X0–X(n), with files and tests for each
- risks (above all: old saves with researched nodes that move or split)

Then ask the user these and wait for answers before building. Give one recommendation for each.

- Umbrella question 9: tune costs for Science mode only, or for Career too? (Recommended there: Science mode only.)
- Do A's 11 nodes keep their 20,000 and I's 9 nodes their 32,700, or are they re-priced with the rest?
- The Fusion era split: four nodes as the umbrella lists, and their costs.
- The Deep space branch: its nodes, and whether Magnetic sails and Interstellar probes move into it.
- Whether Lantern's and the Maw's science should stay as large as it is (it now pays for the whole tree several times over).
- Every choice your plan settles that the outline leaves open (for example node names, the tree screen layout, and what an old save that researched a split node gets).

Present the plan briefly in chat (what changes, in what order, what you expect flight-check and the balance table to show) and wait for the user's go-ahead. Once they approve, follow the steps in order without asking again. Ask only to depart from the plan.

## Phase 2: build

- **Start (X0):** run `npm run flight-check` and `npm run bench:fingerprint`, and write down the starting results. Many flight checks already fail (`docs/handoff.md`, "Flight checks"); that is known and not yours to fix. Also run the full `npm test` once and save the list of failing tests (as `docs/archive/milestone-x-test-failures.txt`), so any later full run can be compared with it. Anything not on the list is new.
- After every balance-sensitive step, run `npm run flight-check` and `npm run science-table`. If a flight check changes, stop and report it to the user in plain words before going on.
- Never re-record golden records or save a new baseline without the user's yes in this session. Regenerating `docs/balance-table.md` with `UPDATE_BALANCE_TABLE=1` is expected in X; say in the step's commit what changed in it.
- Don't change any existing constant, part stat, body or tuning value as a side effect.
- Tests: while working, run only the files you touch (`npx vitest run <path>`) and `npm run typecheck`. Add tests for:
  - the pacing numbers above (each era payable from what is reachable before it)
  - every part still unlocked by exactly one node, and every node reachable from the start
  - an old save (format 31 fixture) that researched today's Fusion node, and any other node that moves
  - the tree screen lays out every branch without overlap
- Run the full `npm test` and `npm run build` in the last step.
- Commit after each step once its tests pass and it type-checks, with a clear message that gives the flight-check result. Push the branch.
- The advisor subagent is off for Opus sessions unless the user turns it on.
- User-facing text uses American spelling; ids stay as they are.

## If something turns out wrong

If a step doesn't fit the code (a caller the plan missed, or a design that would change existing flights), stop there. Tell the user what you found and your proposed change, and wait for their answer. Small details inside a step (file and helper names) are yours to settle; say what you chose.

## When you finish

- Update:
  - `docs/handoff.md`
  - `docs/decisions.md` (one short dated line per decision)
  - `CLAUDE.md` ("Current state", and the scope line if it lists what is built)
  - `docs/plan-interstellar.md` (mark X built, and mark the questions it answered as decided)
  - `docs/balance-audit.md` if a finding or proposal is settled by X
- Tell the user, in plain words:
  - what was built, and the branch name to pull (and its base: main or `claude/milestone-t`)
  - what to try: a new Science-mode game, the tech tree screen, and the pacing (what can be bought after each first trip)
  - what you couldn't look at in the cloud and they should check locally (above all the tree screen)
  - the pacing table: science on offer at each stage against what the tree costs by then
- When X is done, write the prompt for whatever the user wants next, or say plainly that the interstellar plan is finished, so the chain ends cleanly. Ask the user which; don't pick.
- End with the Flight impact line as `CLAUDE.md` defines it.
