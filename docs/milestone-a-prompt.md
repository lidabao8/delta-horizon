# Prompt for a cloud session on Milestone A: Antimatter

> Written 2026-12-15 at the user's request. Run on **Opus 5.5** in a **cloud session** on the GitHub repo `lidabao8/delta-horizon`. Milestone A needs Milestone R (relativity). R is built on the branch `claude/milestone-r` but is **not merged into `main`** as of this writing. The session below works either way: it branches from `main` if R has been merged by then, otherwise from `claude/milestone-r`. Paste everything below the line.

---

You are planning and then building **Milestone A (Antimatter)** of Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user, Terence, is not a command-line expert and wants a complete, playable game. Run commands yourself and explain things plainly.

**Where the game stands:**
- **Milestone N (the Neighborhood)** is merged into `main`: a massless root body holds the stars; paths between stars are straight lines; Cinder and Gloam exist; there are deep warp levels and a stellar map.
- **Milestone R (Relativity)** is built: motion above 1% of c uses proper velocity, every vessel keeps its own clock (save format 28), warp follows the crew, and a relativistic flip-and-burn planner and program fly trips to another star. Its trips so far use the Sandbox rule **infinite propellant**, because no real engine can reach 1% of c.

**Milestone A adds the first engines that can.** It brings in:
- antimatter as a resource, stored in Penning traps that explode if they fail
- particle-accelerator rings that make antimatter from power
- antimatter reactors
- the antimatter-catalyzed fusion drive
- the beam-core drive

It is the third of the milestones toward interstellar flight. Nothing from I (ramjets, sails, dust), T (the Twins, Lantern, the Maw, gravitational time dilation) or X (the final tech-tree pass) is built here.

## You are in a cloud session
- **Pick the starting point.** Run `git fetch origin`. If `main` already contains Milestone R (`git log origin/main --oneline | grep "R10"` finds it, or `docs/milestone-r.md` exists on `main`), branch from `origin/main`. Otherwise branch from `origin/claude/milestone-r`. Either way, name the branch `claude/milestone-a` and tell the user which base you used.
- Run `npm install` first.
- There may be no browser pane. If you can't look at the game, say so plainly for each visual step and list what the user should look at locally. Don't claim you checked something you couldn't see.
- **Commit after each step and push your branch** so the user can pull it. Never push to `main` (every push to `main` publishes the game to GitHub Pages) and never merge.
- Keep CPU use moderate: prefix test runs with `nice` and use `VITEST_MAX_WORKERS=3`. Never run at full CPU.

## Read first
1. `CLAUDE.md`, and follow it throughout, above all the **Flight impact** rules.
2. `docs/plan-interstellar.md`:
   - section 1: the numbers, including the mass ratios at 0.33c and 0.6c
   - section 2: the open questions
   - **milestone A in section 3**: the outline for this milestone
3. `docs/milestone-r.md` and `docs/milestone-n.md`, as the model for the detailed plan you will write and for how a milestone is run here. Also read R's section 1.1 (the relativistic step: the propellant drains on the ship's clock) and section 1.4 (ship systems on ship time).
4. `docs/milestone-fusion.md`. The fusion milestone is the closest model: a separate fuel family, new tanks and engines, waste heat and radiators, burn warp. Antimatter should fit the same patterns.
5. `docs/handoff.md`: the N and R entries and their known limits, and the "Flight checks" section (many checks already fail; know which before you start).
6. Search `docs/decisions.md` for "fusion", "fuel", "boil-off", "reactor", "radiator", "waste heat", "pump", "refuel", "crash", "explosion", "records", "Sandbox", "infinite propellant", "tech", "relativ" and "save format" before changing those systems. Don't read either doc whole.
7. The code A builds on, starting with:
   - `data/parts.json` and `src/sim/data/partSchema.ts`: the fusion engine block, the cryo tanks, `reactor`, radiators, `cryoCooler`
   - `data/tuning.json` and `src/sim/data/tuningSchema.ts`: `fusion.fuels`, the boil-off floors, `relativity`
   - `src/sim/vessel/feed.ts`, `vessel/deltaV.ts`, `vessel/sizing.ts`: fuel families, reach and Δv per fuel
   - `src/sim/world/fusionEngine.ts`, `world/fusionIgnition.ts`, `world/fuelUpkeep.ts`, `world/charge.ts`: fusion engines, per-step and per-tick upkeep, batteries
   - `src/sim/power/summary.ts`: power and waste heat
   - `src/sim/flight/relativisticStep.ts`, `world/shipClock.ts`, `world/relPlanner.ts`, `world/relFlipBurn.ts`, `world/burnWarp.ts`, `world/deepWarp.ts`
   - `src/sim/world/advanceVessel.ts`: crash breakup and destroying parts
   - `src/sim/world/dock.ts` and the pump commands: moving fuel between docked vessels
   - `src/sim/world/records.ts`, `src/sim/career/tech.ts`, `data/tech.json`
   - `src/sim/save/game.ts` (format 28 on R's branch) and `src/sim/save/design.ts`

## Phase 1: write the plan, then stop
There is no detailed plan for A yet. Write **`docs/milestone-a.md`** in the same shape as `docs/milestone-r.md`, covering:
- how it works
- tables of the new parts with their numbers
- the expected flight and balance impact
- numbered steps A0–A10 (or as many as it needs), with files and tests for each
- risks

**The plan must cover these points:**

- **Every existing flight stays bit-for-bit the same.** Every existing tank, engine and reactor keeps its fuel and its numbers. The new code paths run only when a vessel carries an antimatter part. Say how you will show that: `npm run flight-check`, and `npm run bench:fingerprint` (R's fingerprint of every scenario).

- **Antimatter as a resource.** It is a third fuel family beside chemical and fusion, and never mixes with them. Settle these:
  - **Storage:** it is held only in Penning traps, by mass (kg in the state; the display runs from ng up to t). Traps hold mass, not volume. Choose the trap mass per kg held so the ships in plan section 1 can be built.
  - **Moving it:** between vessels through docking ports, like fuel today, and only between traps.
  - **The Sandbox rule infinite propellant:** say whether it covers antimatter.

- **Penning traps.**
  - Each trap needs power every second; give the rule for the draw (fixed, or per kg held).
  - **It fails** when:
    - its power runs out
    - its loads pass a limit (a crash, a hard hit, a decoupler's kick)
    - the part is destroyed
  - **A failure is an explosion** scaled by the mass held, with a blast radius capped for play. Settle:
    - what it destroys: the vessel, other vessels within the radius, and debris
    - how it is drawn, with a matching sim event
    - its sound
  - **Warp catch-up:**
    - **flown vessel:** the event finder stops warp before its traps' power runs out (the "one event finder" rule in `CLAUDE.md`; compared in `railsTick`)
    - **background vessels:** each tick works out the moment their power runs out, in closed form, and the trap fails at that moment, with an event and a message
  - Traps run on **ship time** like every other ship system (R section 1.4).

- **Production.**
  - Particle-accelerator rings are big station parts that turn power into antimatter at a rate set by their tier. The rate grows by about 1,000× per tier (umbrella question 3), and the power needed grows with it.
  - Production runs on flown and background vessels alike, over warp, in closed form: output = rate × the time the power lasts.
  - It can only fill traps on the same vessel, and stops when they are full. Say what happens to the surplus.

- **Power for production** (umbrella question 4). The recommended answer is that the big power plants burn fusion fuel, so antimatter costs a supply chain rather than free time in warp.
  - Settle which parts make the power: a fusion reactor part, or the antimatter reactor.
  - State the catch-up for their fuel use, and what stops production when the fuel runs out.

- **Antimatter reactor:** steady power from a trickle of antimatter. It needs its traps powered too: say how it starts, for example from batteries.

- **Engines.**
  - **Antimatter-catalyzed fusion drive:** grams of antimatter plus deuterium or helium-3, with high thrust and Isp well above the Fusion Torch. It bridges the fusion and antimatter eras and is good inside a star system.
  - **Beam-core drive:** antimatter annihilated with an equal mass of matter, exhaust at 0.33c or 0.6c (umbrella question 1).
    - Settle where the matter half comes from. The recommendation is deuterium tanks, the fusion family's hydrogen; say what you choose.
    - Both drives make large waste heat, held to what the radiators reject, as fusion engines are today.
    - Both are `burnWarp` engines.
  - **The rocket equation must be right at exhaust speeds near c.**
    - R's relativistic step drains propellant on the ship's clock. With thrust T and effective exhaust speed v_e, the rest-mass drain is T/v_e per unit of ship time. That gives the exact relativistic rocket equation Δ(rapidity) = (v_e/c)·ln(m₀/m₁).
    - Check that the step does this for v_e = 0.6c (Isp ≈ 1.83×10⁷ s), not only for today's slow exhausts. Plan a test against plan section 1: a 1 g flip-and-burn to Cinder at 0.6c needs a mass ratio of about 8.7, and about 51 at 0.33c.
    - R's planner and the Δv readouts must show the same numbers the step burns.

- **Records:** the first nanogram, gram and tonne made, and the first trip to another star by a real (not infinite-propellant) ship. Antimatter itself gives no science.

- **Tech nodes.** The umbrella's X table lists the antimatter branch:
  - Antimatter physics (first trap, nanogram ring)
  - Penning traps II and III
  - Production tiers (µg, mg, g, kg, t)
  - Antimatter reactors
  - Catalyzed fusion drive
  - Beam-core drive

  Propose the nodes, their costs and requirements (after Fusion, today the top node at 1,200 science) and what each unlocks. This is **balance-sensitive.** Recommended (umbrella question 9): tune the costs for Science mode and leave Career's economy alone. Check with `npm run science-table`.

- **Saves:** the save format goes to 29, with a migration and a format 28 fixture. It holds each trap's contents and any production or reactor state. If blueprints gain params, the designs format goes up too.

- **Scenarios:** a dev group "Antimatter":
  - a production station in orbit round Cradle
  - a beam-core ship leaving Halcyon's system for Cinder with **real** propellant, flown by the relativistic flip-and-burn
  - a catalyzed-fusion ship on an inner-system trip
  - a trap about to run out of power, to show the failure

- **Keep modules small:** new files for traps, production, the antimatter reactor and the drives.
- **Every new time-dependent system states its warp catch-up** before it is built.

**Then ask the user these and wait for answers before building.** Give one recommendation for each.
1. **Beam-core exhaust speed** (umbrella question 1): the real 0.33c, or the tuned 0.6c? *Umbrella recommendation: 0.6c.*
2. **Production tiers** (umbrella question 3): tiers that each make about 1,000× more, from ng to t per day, each a tech node?
3. **Power for production** (umbrella question 4): big power plants that burn fusion fuel?
4. **Tech costs** (umbrella question 9): tune for Science mode and leave Career alone?
5. Every choice your plan settles that the outline leaves open. For example:
   - the trap power rule and blast radius
   - what a blast destroys
   - where the beam-core's matter comes from
   - whether infinite propellant covers antimatter
   - the trap mass per kg

Present the plan briefly in chat (what gets built, in what order, what you expect `flight-check` to show) and wait for the user's go-ahead. Once they approve, follow the steps in order without asking again. Ask only to depart from the plan.

## Phase 2: build
- **Start (A0):** run `npm run flight-check` and `npm run bench:fingerprint`, and write down the starting results. Many flight checks already fail (`docs/handoff.md`, "Flight checks"); that is known and not yours to fix. Also run the full `npm test` once and save the list of failing tests, so any later full run can be compared with it. Anything not on the list is new.
- After every flight-sensitive or balance-sensitive step, run `npm run flight-check`. If anything changed, stop and report it to the user in plain words before going on.
- Never re-record golden records or save a new baseline without the user's yes in this session.
- **Don't change any existing constant, part stat or tuning value** as a side effect. New tuning values go in `data/tuning.json` with new names.
- **Tests:** while working, run only the files you touch (`npx vitest run <path>`) and `npm run typecheck`. Add tests for:
  - traps: power draw, failure on power loss and on loads, and the explosion's reach
  - warp catch-up: production, reactor fuel and trap power over a 10⁸× tick, flown and background, compared with the closed form
  - the relativistic rocket equation at 0.6c and 0.33c against plan section 1
  - the planner's propellant matching what the step burns
  - feed and pump rules keeping the three fuel families apart
  - save round-trips with the format 28 fixture

  Run the full `npm test` and `npm run build` in the last step.
- **Commit after each step** once its tests pass and it type-checks, with a clear message that gives the flight-check result. Push the branch.
- The advisor subagent is off for Opus sessions unless the user turns it on.
- User-facing text uses American spelling; ids stay as they are.

## If something turns out wrong
If a step doesn't fit the code (a caller the plan missed, or a design that would change existing flights), stop there. Tell the user what you found and your proposed change, and wait for their answer. Small details inside a step (file and helper names) are yours to settle; say what you chose.

## When you finish
- Update:
  - `docs/handoff.md`
  - `docs/decisions.md` (one short dated line per decision)
  - `CLAUDE.md` ("Current state", and the scope line if it lists what is built)
  - `docs/plan-interstellar.md` (mark A built, and mark the questions it answered as decided)
- Tell the user, in plain words:
  - what was built, and the branch name to pull (and its base: `main` or `claude/milestone-r`)
  - what to try: the dev scenarios in the "Antimatter" group
  - what you couldn't look at in the cloud and they should check locally
  - for a real beam-core ship on a 1 g trip to Cinder: ship time, home time and the mass ratio it needed, compared with plan section 1 (1.26 y, 1.35 y, and about 8.7 at 0.6c or 51 at 0.33c)
  - how long it takes to make enough antimatter for that ship at each production tier
- **Write the prompt for the next milestone.** The next one is **Milestone I** (interstellar drives and hazards: Bussard ramjets and magnetic-sail braking, laser arrays and light sails, forward dust shields, science between the stars; outline in `docs/plan-interstellar.md` section 3).
  - Write it as `docs/milestone-i-prompt.md`, for a cloud session on Opus 5.5, in the same shape as this prompt (`docs/milestone-a-prompt.md`):
    - the starting point (branch from `main` if A is merged by then, otherwise from `claude/milestone-a`)
    - read first
    - phase 1: write `docs/milestone-i.md` and ask the open questions with a recommendation each
    - phase 2: build
    - the finishing steps
  - Include I's open questions from the umbrella plan (question 5, dust shields while braking, and question 6, instant comms), anything Milestone A left for I, and the numbers I's drives must hit.
  - **End that prompt with this same instruction:** when I is done, write the prompt for the milestone after it (T, then X), so the chain carries on.
  - Commit and push it with the docs, and tell the user it is there.
- End with the **Flight impact** line as `CLAUDE.md` defines it.
