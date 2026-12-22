# Prompt for a cloud session on Milestone T: the other targets

> Written 2026-12-15 at the end of Milestone I, as its prompt asked. Run on **Opus 5.5** in a **cloud session** on the GitHub repo `lidabao8/delta-horizon`. Milestone T needs Milestone I (interstellar drives), which needs A (antimatter) and R (relativity). As of this writing I is built on the branch `claude/milestone-i` (made from `claude/milestone-a`, made from `claude/milestone-r`) and none of the three is merged into `main`. The session below works either way: it branches from `main` if I has been merged by then, otherwise from `claude/milestone-i`. Paste everything below the line.

---

You are planning and then building Milestone T (the other targets) of Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user, Terence, is not a command-line expert and wants a complete, playable game. Run commands yourself and explain things plainly.

Where the game stands:

- Milestone N (the Neighborhood) is merged into main: a massless root body `neighborhood` (`space: true`) holds the stars at fixed positions; paths between stars are straight lines; Halcyon (home) and Cinder with its planet Gloam exist; deep warp levels (10⁷× and 10⁸×) and a stellar map.
- Milestone R (Relativity) is built: motion above 1% of c uses proper velocity, every vessel keeps its own clock (`clockLagS`), warp follows the crew, and a relativistic flip-and-burn planner and program fly trips to another star. Since Milestone I, the program stops first in a circular orbit of the target star (3 × the target planet's orbit out) and waits until the planet is on its own side before the last leg.
- Milestone A (Antimatter) is built: Penning traps, six accelerator rings, the 250 MW Fusion Power Plant, the Antimatter Reactor, the catalyzed fusion and beam-core drives (exhaust 0.6c). Its reference beam-core ship (now with a Whipple Shield, 96 t dry, 784 t full) flies 1 g from Cradle orbit to Cinder in 1.33 years of ship time and 1.41 of home time.
- Milestone I (Interstellar drives) is built: an interstellar medium between the stars, the Bussard ramjet (above 3% of c), the magnetic sail (at most 2 g of braking), light sails pushed by the Laser Array I (1 GW on four power plants), dust with Whipple Shields above 5% of c and rare large hits above 10% of c, a data rate that falls with speed, 9 tech nodes (32,700 science), save format 30, and a dev group "Interstellar drives". Its plan estimates: a 1,150 t ramjet ship reaches 10.6 ly in about 4 years of ship time and 9–12 at home; a 1 kg laser-sail probe flies past Cinder in about 2.3 years at home at 0.21c; a magnetic sail slows 1,000 t from 0.5c to 3% of c in about 127 days.

Milestone T adds the other targets between the stars:

- **the Twins**, a binary: the second star orbits the first, handled by patched conics as a star whose parent is a star; planets orbit one star or the other
- **Lantern**, a neutron star (a pulsar): a tiny body with enormous gravity, tidal loads that pull ships apart through the existing load-based breakage, a pulsar beam that sweeps round with the spin and heats what it crosses, and measurable gravitational time dilation in low orbit
- **the Maw**, a black hole: an event horizon (crossing it loses the ship), an accretion disk and gravitational lensing drawn with a Pixi filter, and strong time dilation near the horizon (an hour in a tight orbit can be years at home). Orbits stay Newtonian (no precession, no innermost stable orbit), said plainly in its info card.
- **gravitational time dilation** on every vessel's clock, joined to R's ship clock
- science subjects for each target, with multipliers high enough to pay for the expensive nodes

It is the fifth of the milestones toward interstellar flight. Nothing from X (the final tech-tree pass) is built here.

## You are in a cloud session

- Pick the starting point. Run `git fetch origin`. If main already contains Milestone I (`docs/milestone-i.md` exists on main, or `git log origin/main --oneline | grep "I10"` finds it), branch from `origin/main`. Otherwise branch from `origin/claude/milestone-i`. Either way, name the branch `claude/milestone-t` and tell the user which base you used.
- Run `npm install` first.
- There may be no browser pane. If you can't look at the game, say so plainly for each visual step and list what the user should look at locally. Don't claim you checked something you couldn't see.
- Commit after each step and push your branch so the user can pull it. Never push to main (every push to main publishes the game to GitHub Pages) and never merge.
- Keep CPU use moderate: prefix test runs with `nice` and use `VITEST_MAX_WORKERS=3`. Never run at full CPU. When a test run is stopped or times out, check that no vitest worker is left running (`ps aux | grep vitest`) and stop the ones you started.

## Read first

- `CLAUDE.md`, and follow it throughout, above all the Flight impact rules.
- `docs/plan-interstellar.md`:
  - section 1: the numbers (the distances and the trip times at 1 g)
  - section 2: the open questions, above all question 2 (the Maw's distance) and question 7 (names: the Twins' two stars are still to be named)
  - milestone T in section 3: the outline for this milestone; section 4: T is flight-sensitive (bodies) and balance-sensitive (science multipliers), expected flight-check result "no change"
- `docs/milestone-i.md` (above all section 7, "As built"), `docs/milestone-a.md`, `docs/milestone-r.md` and `docs/milestone-n.md`, as the model for the detailed plan you will write and for how a milestone is run here. From N, read how Cinder and Gloam were added (bodies, the stellar layer, the info cards). From R, read section 1.4 (ship systems on ship time) and how `clockLagS` grows.
- `docs/handoff.md`: the N, R, A and I entries and their known limits, and the "Flight checks" section (many checks already fail; know which before you start). Limits that matter here:
  - I's field forces and dust work only while the vessel's parent is the space body; a binary or any new star system has none, as Cinder's has none.
  - Lopsided ships spin in burn warp; build reference ships balanced.
  - Bodies do not block the laser beam.
  - R's `relativity-coasting` and `relativity-braking` scenarios are unshielded and now take dust; the user has not been asked to change them.
  - Nothing from A or I has been seen in a browser.
- Search `docs/decisions.md` for "Neighborhood", "Cinder", "Gloam", "star", "starOf", "space body", "patched", "sphere", "SOI", "load", "joint", "break", "heat", "flux", "clock", "relativ", "lag", "science", "multiplier", "biome", "info card", "lens", "filter", "Milestone I" and "save format" before changing those systems. Don't read either doc whole.
- The code T builds on, starting with:
  - `data/bodies.json` (or wherever Cinder and Gloam are defined) and its schema; `src/sim/bodies/`, `src/sim/orbit/` (patched conics, `spaceEvents.ts`, sphere of influence); how a star's sphere is set
  - `src/sim/world/` helpers `starOf`, `bodyStarStateAt`, `bodyRootStateAt`; `world/relFlipBurn.ts` (the trip program and its new staging step: `stagingM`, `stageGuidance`), `world/relPlanner.ts`, `world/deepWarp.ts`, `world/burnWarp.ts`
  - `src/sim/world/shipClock.ts` and `src/sim/flight/relativisticStep.ts`: where a gravitational factor on the clock would enter
  - structure and loads (`joint` loads that break parts; A's trap load limits use the same acceleration), heat and flux code (where a pulsar beam's heat would enter)
  - `src/render/mapView/stellarLayer.ts`, `mapScale.ts`, `starfield.ts`, `src/render/flightView/farStars.ts`: how stars are drawn; PixiJS filters for the lensing
  - `src/sim/career/science.ts`, `data/career.json` (Cinder's and Gloam's multipliers; I gave the space body 500 low, 900 high, 6× sponsor), `data/tech.json`
  - `src/sim/world/records.ts` (the first star trip, I's first ramjet and sail trips)
  - `src/sim/save/game.ts` (format 30 on I's branch) and `src/sim/save/design.ts`
  - `src/sim/world/scenarios.ts`, `driveScenarios.ts`, `antimatterShips.ts`

## Phase 1: write the plan, then stop

There is no detailed plan for T yet. Write `docs/milestone-t.md` in the same shape as `docs/milestone-i.md`, covering:

- how it works
- tables of the new bodies with their numbers (mass, radius, sphere of influence, position, spin; planets and their orbits)
- the expected flight and balance impact
- numbered steps T0–T10 (or as many as it needs), with files and tests for each
- risks

The plan must cover these points:

- **Every existing flight stays bit-for-bit the same.** No existing body, part or constant changes. New bodies sit far from Halcyon and Cinder, so no existing path enters them. Gravitational time dilation must not change any existing vessel's clock by a measurable amount, or must be gated so it does not: compute the factor at Cradle's surface and in Halcyon's system, and say plainly whether it is applied there. Say how you will show this: `npm run flight-check` and `npm run bench:fingerprint` (every scenario's fingerprint; compare with the start).
- **Distances** (umbrella section 1, at 1/10 of real): the Twins about 0.85 ly, Lantern about 2.1 ly, the Maw 10.6 ly (near) or 106 ly (far). Give each a fixed position in the space body, away from the line Halcyon–Cinder, and check that the existing paths never cross their spheres.
- **Umbrella question 2, the Maw's distance.** Near (10.6 ly) or far (106 ly, 10¹⁸ m). Umbrella recommendation: far, reachable only by ramjet, the strongest "time is a resource" moment. Use I's drives to say what each costs: the near option at 1 g is 12.4 years at home and 4.9 on the ship (I's ramjet plan: about 4 and 9–12); the far option is 108 years at home and 9.1 on the ship at 1 g. Check float64 precision at 10¹⁸ m (about 128 m) against the renderer's floating origin.
- **The Twins.** A star whose parent is a star. Today's stars have the space body as parent; say what in `starOf`, the sphere code, the star light and heat (`bodyStarStateAt`), boil-off and the stellar map assumes one star per system, and how a planet of the second star sees two lights. Name the two stars (umbrella question 7 left them to be named later) and propose planets, with at least one landable.
- **Lantern.**
  - A neutron star: about 1.4 solar masses in a radius of about 10 km (say whether you scale the radius up for play, and why). Its surface gravity and escape speed; where a 1 g ship can orbit.
  - **Tidal loads:** the tidal acceleration across a ship (about 2GM·L/r³) enters the existing joint-load breakage. Give the radius at which a 30 m ship's joints break, and whether A's traps (load limits 15, 10, 6 g) set off.
  - **Pulsar beam:** a beam that sweeps round with the spin and heats what it crosses, through the existing heat code. Its period, width, heat flux and reach; the catch-up over warp in closed form (time in the beam per spin).
  - Gravitational time dilation in low orbit: give the factor at a few radii.
- **The Maw.**
  - Its mass and Schwarzschild radius. The event horizon: a vessel that crosses it is lost (as a crash, with a clear message); say how the check runs on rails and in deep warp (an exact line or conic against a sphere, as N's `spaceEvents.ts` does).
  - The accretion disk (drawn; does it heat ships?) and gravitational lensing drawn with a Pixi filter in the flight view and the map. Say what is drawn and what is not.
  - Time dilation near the horizon: give ship time against home time for an hour in a few tight orbits.
  - Orbits stay Newtonian; the info card says so plainly.
- **Gravitational time dilation on the ship clock.** The factor √(1 − 2GM/(rc²)), joined with R's velocity factor (state the combined rule you use, for example the weak-field sum, and where it breaks down near the Maw). Every vessel, flown or on rails, on its own clock; the catch-up over a warp tick in closed form or with a step rule. Warp follows the crew, as R decided.
- **Science:** subjects for each target (near, low orbit, surface where there is one), with multipliers well above Cinder's and Gloam's, so the expensive nodes can be paid for. Check with `npm run science-table`.
- **Records:** for example the first visit to each target, the closest approach to the Maw, the largest time-dilation gap between a crew and home. Say which.
- **Reference trips:** with the drives built so far (A's beam-core, I's ramjet, sail and magnetic sail), the trips to the Twins, Lantern and the Maw: ship time, home time, top speed and mass, as a small table. Which drive reaches which target.
- **What Milestone I left for T:**
  - R's arrival staging stops at 3 × the target planet's orbit. Say whether it works for planets of the Twins and for orbits round Lantern and the Maw (tight orbits, huge gravity); a target with no stage inside half the star's sphere flies straight in.
  - The interstellar medium, field drives and dust work only in the space body. Say whether a binary's or the Maw's system has a medium (an accretion disk is dense).
  - The laser beam is not blocked by bodies; say whether that matters near the new targets.
  - R's two unshielded interstellar scenarios take dust; leave them unless the user says otherwise.
- **Saves:** the save format goes to 31 if anything new is saved (for example a lost-in-the-horizon state or new records), with a migration and a format 30 fixture.
- **Scenarios:** a dev group "Other targets":
  - a ship arriving at the Twins
  - a ship in low orbit round Lantern, its clock against home's
  - a ship diving toward Lantern until the tides break it
  - a ship in the pulsar beam
  - a ship in a tight orbit round the Maw, and one crossing the horizon
- Keep modules small: new files for the new bodies' data, tides, the pulsar beam, the horizon, gravitational dilation and the lensing filter.
- Every new time-dependent system states its warp catch-up before it is built.

Then ask the user these and wait for answers before building. Give one recommendation for each.

- The Maw's distance (umbrella question 2): near (10.6 ly) or far (106 ly)? Umbrella recommendation: far.
- The Twins' names, and their planets.
- Lantern's radius: real (about 10 km) or scaled up for play?
- Gravitational time dilation everywhere, or only near Lantern and the Maw (where it is large)?
- Do tidal loads set off Penning traps?
- Every choice your plan settles that the outline leaves open (for example the pulsar beam's heat, the disk's heat, the science multipliers, and whether the medium exists in the new systems).

Present the plan briefly in chat (what gets built, in what order, what you expect flight-check to show) and wait for the user's go-ahead. Once they approve, follow the steps in order without asking again. Ask only to depart from the plan.

## Phase 2: build

- **Start (T0):** run `npm run flight-check` and `npm run bench:fingerprint`, and write down the starting results. Many flight checks already fail (`docs/handoff.md`, "Flight checks"); that is known and not yours to fix. Also run the full `npm test` once and save the list of failing tests, so any later full run can be compared with it. Anything not on the list is new.
- After every flight-sensitive or balance-sensitive step, run `npm run flight-check`. If anything changed, stop and report it to the user in plain words before going on.
- Never re-record golden records or save a new baseline without the user's yes in this session.
- Don't change any existing constant, part stat, body or tuning value as a side effect. New tuning values go in `data/tuning.json` with new names.
- Tests: while working, run only the files you touch (`npx vitest run <path>`) and `npm run typecheck`. Add tests for:
  - the new bodies' positions, spheres and that no existing path enters them
  - a binary: a planet's orbit round the second star, and the second star's orbit round the first, on rails and in physics
  - tidal acceleration against the closed form, and the radius where a reference ship breaks
  - the pulsar beam's heat over a warp tick against the closed form
  - the horizon: a vessel crossing it is lost, on rails, in physics and in deep warp
  - gravitational time dilation against the closed form, combined with velocity dilation, and that no existing scenario's clock changes
  - science subjects for the new targets
  - save round-trips with the format 30 fixture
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
  - `docs/plan-interstellar.md` (mark T built, and mark the questions it answered as decided)
- Tell the user, in plain words:
  - what was built, and the branch name to pull (and its base: main or `claude/milestone-i`)
  - what to try: the dev scenarios in the "Other targets" group
  - what you couldn't look at in the cloud and they should check locally (above all the lensing filter and the disk)
  - the reference trips to each target: ship time and home time, and which drive
  - the time-dilation numbers near Lantern and the Maw
- Write the prompt for the next milestone. The next one is Milestone X (the bigger tech tree: the final pass over the Fusion era, Deep space, Antimatter and Interstellar branches; outline in `docs/plan-interstellar.md` section 3, the X table, and umbrella question 9 on tech costs).
  - Write it as `docs/archive/milestone-x-prompt.md`, for a cloud session on Opus 5.5, in the same shape as this prompt (`docs/archive/milestone-t-prompt.md`):
    - the starting point (branch from main if T is merged by then, otherwise from `claude/milestone-t`)
    - read first
    - phase 1: write `docs/milestone-x.md` and ask the open questions with a recommendation each
    - phase 2: build
    - the finishing steps
  - Include X's open questions from the umbrella plan (question 9, tech costs and Career), what A, I and T left for X (A's 11 nodes, I's 9 nodes, T's science multipliers), and the balance numbers X must meet (X is the one milestone expected to change the balance audit and balance table).
  - End that prompt with this same instruction: when X is done, write the prompt for whatever the user wants next, or say plainly that the interstellar plan is finished, so the chain ends cleanly.
  - Commit and push it with the docs, and tell the user it is there.
- End with the Flight impact line as `CLAUDE.md` defines it.
