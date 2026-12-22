# Prompt for a cloud session on Milestone I: Interstellar drives and hazards

> Written 2026-12-15 at the end of Milestone A, as its prompt asked. Run on **Opus 5.5** in a **cloud session** on the GitHub repo `lidabao8/delta-horizon`. Milestone I needs Milestone A (antimatter), which needs Milestone R (relativity). As of this writing A is built on the branch `claude/milestone-a` (made from `claude/milestone-r`) and neither is merged into `main`. The session below works either way: it branches from `main` if A has been merged by then, otherwise from `claude/milestone-a`. Paste everything below the line.

---

You are planning and then building Milestone I (Interstellar drives and hazards) of Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user, Terence, is not a command-line expert and wants a complete, playable game. Run commands yourself and explain things plainly.

Where the game stands:

- Milestone N (the Neighborhood) is merged into main: a massless root body holds the stars; paths between stars are straight lines; Cinder and Gloam exist; there are deep warp levels (10⁷× and 10⁸×) and a stellar map.
- Milestone R (Relativity) is built: motion above 1% of c uses proper velocity, every vessel keeps its own clock (`clockLagS`), warp follows the crew, and a relativistic flip-and-burn planner and program fly trips to another star.
- Milestone A (Antimatter) is built: Penning traps that explode when they fail, six accelerator rings (1 ng to 1 t a day, 10 kW to 1 GW), a 250 MW Fusion Power Plant, a 5 MW Antimatter Reactor, the catalyzed fusion drive and the beam-core drive (exhaust 0.6c), two-pool fuel feed, antimatter records, save format 29, and a dev group "Antimatter". Its reference beam-core ship (91 t dry, 779 t full) flies 1 g from Cradle orbit to Cinder's system in 1.33 years of ship time and 1.41 of home time, at up to 0.55c, with a mass ratio of 7.7.

Milestone I adds drives that carry no fuel, and the hazards of flying fast between the stars. It brings in:

- the Bussard ramjet, and the same field used as a magnetic sail to brake
- laser arrays at home and light sails they push
- forward dust shields, and damage to unshielded front parts at high speed
- science between the stars (sampling the interstellar medium, observing from far out)

It is the fourth of the milestones toward interstellar flight. Nothing from T (the Twins, Lantern, the Maw, gravitational time dilation) or X (the final tech-tree pass) is built here.

## You are in a cloud session

- Pick the starting point. Run `git fetch origin`. If main already contains Milestone A (`docs/milestone-a.md` exists on main, or `git log origin/main --oneline | grep "A11"` finds it), branch from `origin/main`. Otherwise branch from `origin/claude/milestone-a`. Either way, name the branch `claude/milestone-i` and tell the user which base you used.
- Run `npm install` first.
- There may be no browser pane. If you can't look at the game, say so plainly for each visual step and list what the user should look at locally. Don't claim you checked something you couldn't see.
- Commit after each step and push your branch so the user can pull it. Never push to main (every push to main publishes the game to GitHub Pages) and never merge.
- Keep CPU use moderate: prefix test runs with `nice` and use `VITEST_MAX_WORKERS=3`. Never run at full CPU.

## Read first

- `CLAUDE.md`, and follow it throughout, above all the Flight impact rules.
- `docs/plan-interstellar.md`:
  - section 1: the numbers, above all which targets rockets cannot reach (the black hole) and why Era 9 needs drives with no fuel
  - section 2: the open questions, above all question 2 (the Maw's distance), question 5 (dust shields while braking) and question 6 (instant comms)
  - milestone I in section 3: the outline for this milestone
- `docs/milestone-a.md`, `docs/milestone-r.md` and `docs/milestone-n.md`, as the model for the detailed plan you will write and for how a milestone is run here. From R, read section 1.1 (the relativistic step) and section 1.4 (ship systems on ship time). From A, read how traps, rings and plants catch up over warp (`world/antimatterCatchUp.ts`) and the reference ship (section 3.2).
- `docs/handoff.md`: the N, R and A entries and their known limits, and the "Flight checks" section (many checks already fail; know which before you start). Two A limits matter here: a ship whose center of mass is off its axis spins in burn warp (build sail and ramjet ships balanced), and A's visuals have never been seen in a browser.
- Search `docs/decisions.md` for "fusion", "scoop", "harvest", "radiator", "waste heat", "reactor", "power", "comms", "link", "relay", "heat", "ablator", "shield", "crash", "debris", "science", "subject", "biome", "records", "Sandbox", "infinite propellant", "tech", "relativ", "Milestone A" and "save format" before changing those systems. Don't read either doc whole.
- The code I builds on, starting with:
  - `data/parts.json` and `src/sim/data/partSchema.ts`: the mag-scoop and atmo-scoop (fusion milestone harvesting), radiators, reactor, the A parts
  - `data/tuning.json` and `src/sim/data/tuningSchema.ts`: `fusion`, `relativity`, `antimatter`
  - `src/sim/flight/relativisticStep.ts`, `src/sim/flight/forces.ts`: where a new force (ramjet thrust, scoop drag, laser push, magnetic-sail drag) would enter
  - `src/sim/world/shipClock.ts`, `world/relPlanner.ts`, `world/relFlipBurn.ts`, `world/burnWarp.ts`, `world/deepWarp.ts`
  - `src/sim/world/antimatterUpkeep.ts`, `world/antimatterCatchUp.ts`, `world/charge.ts`, `src/sim/power/summary.ts`: power, machines and their catch-up
  - the harvesting code from the fusion milestone (search for `harvest` and `scoop` in `src/sim/world/`)
  - `src/sim/world/comms.ts`: links and relays
  - `src/sim/world/advanceVessel.ts`, heat and ablator code: destroying parts, wearing ablative mass
  - `src/sim/career/science.ts`, `data/career.json`, `data/tech.json`, `src/sim/world/records.ts`
  - `src/sim/save/game.ts` (format 29 on A's branch) and `src/sim/save/design.ts`

## Phase 1: write the plan, then stop

There is no detailed plan for I yet. Write `docs/milestone-i.md` in the same shape as `docs/milestone-a.md`, covering:

- how it works
- tables of the new parts with their numbers
- the expected flight and balance impact
- numbered steps I0–I10 (or as many as it needs), with files and tests for each
- risks

The plan must cover these points:

- **Every existing flight stays bit-for-bit the same.** Every existing part keeps its numbers. The new forces and hazards run only when a vessel carries a new part, or flies between the stars above a speed no existing ship reaches without antimatter. Say how you will show that: `npm run flight-check`, and `npm run bench:fingerprint` (R's fingerprint of every scenario; A added four scenarios to it). Dust damage is the risk here: A's beam-core ship already reaches 0.55c, so decide whether dust applies to it and say so plainly, since it changes how A's scenarios fly.
- **The interstellar medium.** A density in `data/tuning.json` (new name), used only between the stars. Real space is about one hydrogen atom per cm³ (1.7×10⁻²¹ kg/m³); say whether you tune it, and why.
- **Bussard ramjet.**
  - A magnetic scoop that collects the medium and fuses it. It needs a minimum speed (the umbrella proposes 3% of c), reached first with another drive; above that, thrust grows with speed and it needs no fuel. It works only between the stars.
  - Mass flow is density × scoop area × speed. State the scoop's radius, the share of the fusion energy that becomes push, and the drag of the gathered gas, and show the net thrust against speed from 3% of c to 0.99c in a small table.
  - The same field brakes against the medium as a **magnetic sail**. Give its drag against speed and the time to slow from 0.5c to 3% of c for a reference ship.
  - Waste heat and radiators, as for fusion engines today.
  - Both work in burn warp between the stars, with R's step rule (a step at most one crew day).
- **Laser arrays and light sails.**
  - A laser array is a giant station part at home, powered by plants or reactors. It pushes any sail vessel in its line of sight with force 2P/c, fading with distance beyond its range as the beam spreads.
  - For scale: 1 g on a 1 t sail needs P = m·g·c/2 ≈ 1.5 TW; on a 10 kg probe, about 15 GW. A's biggest plant gives 250 MW and the Antimatter Reactor 5 MW. Settle the power source and the numbers so a sail is worth building, and say what that costs in plants and fuel.
  - The array is a background vessel: its power use and its push run during warp, on both vessels, in closed form where they can. State the catch-up before it is built.
  - Sails are very light and cannot brake on their own: flyby probes, or a magnetic sail to stop.
- **Forward dust shields** (umbrella question 5).
  - Dust erodes whatever faces forward, and the energy grows steeply with speed. For scale: a 1 µg grain at 0.2c carries about 1.8 MJ (≈ 0.4 kg of TNT).
  - A shield part has ablative mass that wears away; unshielded front parts take damage; above a set speed there are rare large hits, deterministic (seeded from the vessel and time).
  - Question 5: does braking with a running drive pointed forward count as shielded? Recommended: yes, a running antimatter drive's exhaust clears the way.
  - State the catch-up: wear over a 10⁸× tick in closed form, and when warp stops for a large hit or a shield worn through.
- **Comms between the stars** (umbrella question 6). Recommended: keep comms instant, with the data rate falling with distance and Doppler shift. Say how this fits `world/comms.ts` and the relays.
- **Science between the stars:** sampling the medium and observing from far out. New subjects, their situations and multipliers, checked with `npm run science-table`.
- **Records:** for example the fastest speed reached, the first ramjet or sail trip to another star. Say which.
- **Tech nodes** from the umbrella's X table (Interstellar and Deep space branches): Relativistic navigation, Whipple shields, Active dust shields, Bussard ramjet, Laser arrays I and II, Light sails, Magnetic sails, Interstellar probes. Propose the nodes, costs and requirements (after A's top node, Beam-core drive at 2,500) and what each unlocks. Recommended: tune for Science mode and leave Career's economy alone, as A did. Check with `npm run science-table`.
- **What Milestone A left for I:**
  - The Antimatter Reactor powers traps, not accelerator rings (a departure from the umbrella outline). Say whether laser arrays may run on it.
  - Milestone R's arrival when Gloam is on the far side of Cinder (the program stops about 4×10⁸ m out) is still not fixed; A's beam-core scenario is timed to avoid it. It is not I's job unless the user asks; mention it when you present the plan.
  - Lopsided ships spin in burn warp. Sails and ramjets will be long, light and lopsided: say how the plan avoids it.
- **The numbers I's drives must hit** (umbrella section 1):
  - The black hole (the Maw) is out of reach of any rocket: 10.6 ly at 1 g is 12.4 years at home and 4.9 on the ship, 0.988c at the top; 106 ly is 108 years at home and 9.1 on the ship, 0.99984c. The ramjet (or sail plus ramjet) must make at least the near option playable; the far option is umbrella question 2, decided in T.
  - A laser-sail flyby probe to Cinder (0.42 ly) should take a few years of home time, not decades.
  - A magnetic sail should stop a ship from 0.5c within Cinder's reach in a time the player will wait for.
- **Saves:** the save format goes to 30, with a migration and a format 29 fixture. It holds shield wear, part damage from dust and any sail or array state. If blueprints gain params, the designs format goes up too.
- **Scenarios:** a dev group "Interstellar drives":
  - a ramjet ship between the stars at 3% of c, lit
  - a sail probe leaving Halcyon's system with a laser array pushing it
  - a magnetic sail braking into Cinder's system
  - an unshielded ship at 0.2c, to show dust damage, and a shielded one
- Keep modules small: new files for the medium, the ramjet, sails and arrays, dust and shields.
- Every new time-dependent system states its warp catch-up before it is built.

Then ask the user these and wait for answers before building. Give one recommendation for each.

- Dust shields while braking (umbrella question 5): does a running drive pointed forward count as a shield? Umbrella recommendation: yes.
- Instant comms (umbrella question 6): keep comms instant, with the data rate falling with distance and Doppler? Umbrella recommendation: yes.
- The interstellar medium's density: real, or tuned for play?
- Laser array power: what powers a terawatt array, and is that worth the parts and fuel?
- Tech costs: tune for Science mode and leave Career alone?
- Every choice your plan settles that the outline leaves open. For example:
  - the ramjet's minimum speed and scoop radius
  - whether dust applies to A's existing antimatter ships and scenarios
  - which parts a large hit can destroy, and whether it can set off a Penning trap
  - whether laser arrays may run on the Antimatter Reactor

Present the plan briefly in chat (what gets built, in what order, what you expect flight-check to show) and wait for the user's go-ahead. Once they approve, follow the steps in order without asking again. Ask only to depart from the plan.

## Phase 2: build

- **Start (I0):** run `npm run flight-check` and `npm run bench:fingerprint`, and write down the starting results. Many flight checks already fail (`docs/handoff.md`, "Flight checks"); that is known and not yours to fix. Also run the full `npm test` once and save the list of failing tests, so any later full run can be compared with it. Anything not on the list is new.
- After every flight-sensitive or balance-sensitive step, run `npm run flight-check`. If anything changed, stop and report it to the user in plain words before going on.
- Never re-record golden records or save a new baseline without the user's yes in this session.
- Don't change any existing constant, part stat or tuning value as a side effect. New tuning values go in `data/tuning.json` with new names.
- Tests: while working, run only the files you touch (`npx vitest run <path>`) and `npm run typecheck`. Add tests for:
  - the ramjet's net thrust against speed, its minimum speed, and that it does nothing inside a star system
  - the magnetic sail's braking time from 0.5c, against the closed form
  - the laser push (2P/c, the range fade) on a sail, flown and in background warp
  - dust wear over a 10⁸× tick against the closed form, the seeded large hits, and a shield worn through
  - the drives' and hazards' numbers against the targets above
  - science subjects between the stars
  - save round-trips with the format 29 fixture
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
  - `docs/plan-interstellar.md` (mark I built, and mark the questions it answered as decided)
- Tell the user, in plain words:
  - what was built, and the branch name to pull (and its base: main or `claude/milestone-a`)
  - what to try: the dev scenarios in the "Interstellar drives" group
  - what you couldn't look at in the cloud and they should check locally
  - for a ramjet (or sail plus ramjet) ship to the near black hole distance (10.6 ly): ship time and home time, compared with umbrella section 1 (4.9 y and 12.4 y at 1 g)
  - a laser-sail flyby to Cinder: home time and the array power it needed
  - the magnetic sail's braking time from 0.5c
- Write the prompt for the next milestone. The next one is Milestone T (the other targets: the Twins, Lantern the neutron star with tidal loads and a pulsar beam, the Maw with its horizon, disk and lensing, gravitational time dilation; outline in `docs/plan-interstellar.md` section 3).
  - Write it as `docs/archive/milestone-t-prompt.md`, for a cloud session on Opus 5.5, in the same shape as this prompt (`docs/archive/milestone-i-prompt.md`):
    - the starting point (branch from main if I is merged by then, otherwise from `claude/milestone-i`)
    - read first
    - phase 1: write `docs/milestone-t.md` and ask the open questions with a recommendation each
    - phase 2: build
    - the finishing steps
  - Include T's open questions from the umbrella plan (question 2, the Maw's distance), anything Milestone I left for T, and the numbers T's targets must meet (distances, the trips the drives built so far can make).
  - End that prompt with this same instruction: when T is done, write the prompt for the milestone after it (X), so the chain carries on.
  - Commit and push it with the docs, and tell the user it is there.
- End with the Flight impact line as `CLAUDE.md` defines it.
