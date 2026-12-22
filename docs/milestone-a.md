# Milestone A: Antimatter

> **Built, and merged into `main` by 2026-12-16.** The status, branch and test figures below are from when it was written.

**Status:** approved by the user on 2026-12-15 (all recommended answers in section 6); being built. Detailed plan written 2026-12-15 from the umbrella plan `docs/plan-interstellar.md` (milestone A) and the build prompt (`docs/archive/milestone-a-prompt.md`). Built on branch `claude/milestone-a`, **based on `claude/milestone-r`** (Milestone R is not merged into `main` as of 2026-12-15; `docs/milestone-r.md` is absent from `main`). The branch `claude/atmosphere-science` (gas giant flying and orbit science, two commits on top of R) is **not** in this base; section 4.4 says what that changes.

**What it adds:**
- antimatter, a third fuel family beside chemical propellant and fusion fuel, held only in **Penning traps** (by mass, in kg)
- traps that need power all the time and explode when they fail
- **particle-accelerator rings** that make antimatter from power, in six tiers (ng to t per day)
- the **Fusion Power Plant** (burns deuterium or helium-3 for the rings) and the **Antimatter Reactor** (a trickle of antimatter for steady power)
- the **antimatter-catalyzed fusion drive** and the **beam-core drive**, both burn-warp engines
- records for the first nanogram, gram and tonne made, and the first trip to another star with real propellant
- an "Antimatter" branch of 11 tech nodes, tuned for Science mode
- save format 29

**What it does not add:** ramjets, sails, dust and shields (Milestone I); the Twins, Lantern, the Maw and gravitational time dilation (Milestone T); the final tech-tree pass (Milestone X). The fix for R's arrival when Gloam is on the far side of Cinder is not part of A unless the user asks (section 7).

**Already decided:**
- the hard rule: every flight that exists today stays **bit-for-bit the same**
- relativity (Milestone R): proper velocity above 1% of c, every vessel keeps its own clock, ship systems run on ship time, propellant drains on the ship's clock
- the speed of light is real and star distances are 1/10 of real

---

## 1. How it works

### 1.1 Antimatter as a resource
- **A third fuel family.** `FuelKind` gains `'antimatter'`. A trap is a tank part with a `trap` block; `fuelOf` gives it `'antimatter'`. Because the feed walk, pumping and refueling already match on `fuelOf`, chemical and fusion engines can never reach a trap and a trap can never pump into a fuel tank. Tests check every pair of families in feed, pump and refuel.
- **Stored by mass.** What a trap holds lives in the vessel's existing `propellant` record (kg per part id), so mass, saving, docking and splitting already carry it. The display picks the unit: ng, µg, mg, g, kg, t (one shared formatter, `ui/format`).
- **Capacity by size.** A trap is sized like a tank (diameter and length in the builder), and its capacity is its volume times a design figure (the tank block's `propellantDensityKgM3`, which for a trap is "kg it can hold per m³"). Traps I and II are fixed sizes; Trap III is resizable. The density is a figure of the trap technology, not of antimatter.
- **Moving it.** Between vessels through docking ports, as fuel is today, and only trap to trap (the pump's existing `otherFuel` refusal). The pump panel lists antimatter on its own line.
- **Launch fill.** Traps follow the existing "fusion tanks at launch" rule (`fusionTanksFull`): full in Sandbox by default, empty in Science and Career. No new rule field, so no rules change in saves. The New game dialog's label becomes "Fusion tanks and traps at launch".
- **Infinite propellant (Sandbox rule).** *Recommended (C4):* it covers what the engines burn, antimatter included (a trap feeding an engine does not drain), exactly as it covers chemical and fusion fuel today. It does **not** cover reactors, power plants or trap power: traps still need power and can still explode.

### 1.2 Penning traps

| Part | Node | Size | Holds | Dry mass | Power while holding | Load limit | Crash tolerance |
|---|---|---|---|---|---|---|---|
| **Penning Trap I** | Antimatter physics | 0.625 × 0.75 m, fixed | 10 g | 400 kg | 100 W | 15 g | 4 m/s |
| **Penning Trap II** | Penning traps II | 1.25 × 1.5 m, fixed | 10 kg | 2 t | 1 kW | 10 g | 4 m/s |
| **Penning Trap III** | Penning traps III | 1–5 m wide, 1–10 m long | 1,000 kg per m³ (a 5 × 10 m trap holds 196 t) | **5% of what it holds** (50 kg per tonne) | 5 kW | 6 g | 3 m/s |

- **Why 5%:** the plan's 1 g trip to Cinder at 0.6c needs a mass ratio of 8.7. With traps at 5% and Inflatable Spheres for the deuterium at 2.5%, a ship with 58 t of engine, crew module, reactor and radiators comes to about 82 t dry and 710 t full (314 t of antimatter, 314 t of deuterium), so it can be built (section 3.2). At 10% it would weigh about 25% more; at 20% the 1 g trip would barely close.
- **Power rule (C1).** *Recommended:* a fixed draw per trap while it holds anything (the table above), none when empty. It runs on the vessel's existing power bus (batteries, solar, RTG, reactors, fuel cell), on **ship time** like every other ship system (R section 1.4).
- **A trap fails when:**
  - **its power runs out:** the vessel's charge reaches 0 while the draw is more than what is made; every trap on the vessel that holds anything fails at that moment
  - **its loads pass the limit:** the vessel's acceleration over a physics step passes the trap's load limit (this includes a decoupler's kick, a hard hit and a crash below the crash tolerance), or its part's joint breaks through the existing structure check
  - **its part is destroyed** for any reason (crash above its tolerance, heat, structure, another blast)
- **The explosion (C2).** *Recommended:* blast radius R = 10 km × (kg held)^(1/3), capped at 20 km (new tuning values). So 1 ng gives 1 m (the trap and what touches it), 1 µg 10 m, 1 mg 100 m, 1 g 1 km, 1 kg 10 km, 8 kg and up 20 km.
  - **What it destroys (C3):** every part of the same vessel whose center lies within R of the trap (if that is every part, the vessel is destroyed; otherwise the rest breaks into pieces by today's split code); every other vessel and piece of debris whose center lies within R at that moment (on rails or in physics, any parent). Other traps caught in the blast fail at the same moment and their antimatter adds to the blast (R is worked out again until no more traps join).
  - **Sim event** `trapFailed` (vessel, part, kg, radius, cause `power` / `load` / `destroyed`, position), followed by the usual `destroyed` and `partLost` events. Handled in `ui/eventMessages.ts` ("Penning trap failed: 3.2 g of antimatter annihilated") and `audio/eventSounds.ts`.
  - **Drawn:** a white flash with a violet edge that grows to R over about 1.5 s of real time, and a brief screen flash when it is in view; on the map, a ring of radius R at the spot that fades. `render/effects/annihilation.ts`.
  - **Sound:** a sharp high crack (filtered noise burst) over a deep falling boom with a long tail, synthesized in Web Audio like the other sounds.
- **Warp catch-up.**
  - **Flown vessel:** the "power runs out" moment is found in closed form (section 1.5) and compared in `railsTick` with the other events; warp stops `warpStopBeforeEventS` before it, with the message "Trap power runs out in …". The same check runs for deep warp and burn warp. In physics the failure happens in the step where the charge reaches 0.
  - **Background vessels:** each tick works out the moment their power runs out in closed form; if it falls inside the tick, the traps fail at that moment (event and message, "… on [vessel]"), and other vessels within R are found at that moment from their rails positions.
  - **Ship time:** draws and failure times are in the vessel's own ship time; the moment is turned into home time through its clock rate.

### 1.3 Production: accelerator rings

| Ring | Node | Makes per day | Draws | Mass | Diameter × height |
|---|---|---|---|---|---|
| Accelerator Ring I | Antimatter physics | 1 ng | 10 kW | 20 t | 8 × 1 m |
| Accelerator Ring II | Production: micrograms | 1 µg | 100 kW | 50 t | 12 × 1.5 m |
| Accelerator Ring III | Production: milligrams | 1 mg | 1 MW | 120 t | 18 × 2 m |
| Accelerator Ring IV | Production: grams | 1 g | 10 MW | 300 t | 25 × 2.5 m |
| Accelerator Ring V | Production: kilograms | 1 kg | 100 MW | 800 t | 40 × 3 m |
| Accelerator Ring VI | Production: tonnes | 1 t | 1 GW | 2,000 t | 60 × 4 m |

- Each tier makes 1,000× more than the last and needs 10× more power, so higher tiers cost far less fuel per gram (umbrella question 3). "Per day" is 86,400 s of the vessel's ship time.
- **Rings run only on plant power (C5, a departure from the outline):** fission reactors and Fusion Power Plants. Not batteries, solar panels, RTGs or Antimatter Reactors. A ring runs at full rate when the plant power not already taken by bigger rings covers its whole draw, and not at all otherwise (largest ring first). This keeps every rate constant between events, so the catch-up stays closed form, and it means antimatter always costs fusion fuel (umbrella question 4). Without the rule, an Antimatter Reactor feeding a ring would make antimatter from nothing.
- **Where it goes:** only into traps on the same vessel (docked partners count, as they are one vessel), spread across traps in proportion to their free room. **When every trap is full**, the rings stop and their power is no longer drawn; nothing is made and nothing is lost after that. Event `productionStopped` (reason `trapsFull`, `noPower` or `noFuel`), message "Traps full: production stopped".
- **Catch-up:** output = rate × the time the rings run, where that time ends at the first of: the tick's end, every trap full, a power plant's fuel running out, the trap power failing. Each of those moments is closed form (constant rates between them), so a tick is cut into at most a few pieces (section 1.5). The same code runs for the flown vessel in physics steps and for every vessel in warp.

### 1.4 Power: the Fusion Power Plant and the Antimatter Reactor

| Part | Node | Output | Fuel | Waste heat | Mass | Notes |
|---|---|---|---|---|---|---|
| **Fusion Power Plant** | Antimatter physics | 250 MW | deuterium 62.5 kg/day, or helium-3 31 kg/day (0.25 t of D per GW-day) | 25 MW (9 radiators) | 60 t | switched on and off by a part action; its fuel set like a fusion engine's |
| **Antimatter Reactor** | Antimatter reactors | 5 MW | antimatter 0.48 g/day (1% of mc²) | 2 MW | 15 t | starts from the batteries (1 MJ); its own traps must stay powered |

- **The power plant (C6, umbrella question 4):** *Recommended:* the big power plants burn fusion fuel. It burns at its full rate while switched on and fueled, drawing evenly from the vessel's fusion tanks of its fuel (vessel-wide, docked partners included, like the fuel cell). Its output is scaled by the share of its waste heat the radiators can reject, as the fission reactor's is today. It feeds the power bus; rings may use it.
- **Fuel catch-up:** constant flow while on, so fuel used = rate × time; the moment its fuel runs out is closed form and ends that piece of the tick (the plant stops, event `productionStopped` reason `noFuel` if rings were running, and "Power plant out of fuel").
- **The Antimatter Reactor:** steady power from a trickle of antimatter, drawn evenly from the vessel's traps. It switches on only with at least 1 MJ in the batteries (spent on the start), then feeds the bus, which powers its own traps. If its antimatter runs out it stops; the traps then live on the batteries, and the "power runs out" moment is found as above. Its antimatter use is closed form like the plant's fuel. It cannot run a ring (section 1.3).
- **Mixed ship power:** the existing charge model (`world/charge.ts`) stays as it is for every vessel without an antimatter part. A vessel with a trap, ring, plant or Antimatter Reactor is advanced by the new `world/antimatterUpkeep.ts`, which cuts the span at each event and calls today's `advanceCharge` for each piece with that piece's constant generation and draw. `catchUpCharge` skips those vessels so nothing is counted twice.

### 1.5 One timeline for every new time-dependent system
`world/antimatterUpkeep.ts` gives, for one vessel from a time over a span (in home time, using the vessel's clock rate for ship time), a list of pieces in which every rate is constant: plant fuel flow, reactor antimatter flow, ring output, trap draw, net power. A piece ends at the first of:
1. a plant's fuel running out
2. a reactor's antimatter running out
3. every trap full
4. the charge reaching 0 with traps holding antimatter (the failure)
5. the end of the span

Each moment is a division (amount ÷ rate), so the result is the same for any tick length: a test runs one span as 1, 10 and 10,000 ticks and checks the amounts agree to rounding. **This is the warp catch-up for traps, production, plant fuel and the reactor**, flown and background, at every warp level including 10⁸×. `railsTick` asks the same function for the failure moment of the flown vessel (the one event finder rule). Solar power, where a vessel has panels, is taken at its mean over the span as `advanceCharge` does today; the moment the charge reaches 0 uses that same mean, so the stop and the charge agree.

### 1.6 Engines

| Engine | Node | Mass | Thrust / Isp on D | Thrust / Isp on He-3 | Antimatter share of the flow | Waste heat | Power while lit | Notes |
|---|---|---|---|---|---|---|---|---|
| **Catalyzed Fusion Drive** | Catalyzed fusion drive | 30 t | 2 MN / 60,000 s | 1.5 MN / 120,000 s | 10⁻⁸ (10 mg per tonne of fuel) | 20 MW (7 radiators) | 100 kW | fuel selector, ignition and spool like the fusion engines |
| **Beam-Core Drive** | Beam-core drive | 40 t | 8 MN / 1.834×10⁷ s at 0.6c (1.009×10⁷ s at 0.33c) | none (deuterium only) | 0.5 (equal masses) | 40 MW (14 radiators) | none | spools in 10 s, no ignition cost |

- Sea-level Isp is very low (1,000 s for both), so neither is any use near the ground. Both have `burnWarp: true` and gimbal 1°. Both make waste heat held to what the radiators reject, by the fusion engines' existing rule (throttle limited by radiators).
- **The catalyzed drive** bridges the eras: a 300 t ship pushes at about 0.7 g, and 200 t of deuterium needs only 2 g of antimatter. Its exhaust (0.2% to 0.4% of c) is below the relativity threshold, so inside a system it flies by today's Newtonian rules.
- **The beam-core drive's matter (C7):** *Recommended:* deuterium from the fusion family's tanks (as the outline suggests). The engine reaches the deuterium tanks and the traps by the same walk as any engine.
- **Two-pool engines.** A new engine block `antimatter: { share }` makes the engine draw from two pools: its matter pool (fusion tanks of its fuel) and its antimatter pool (traps), split by `share` of its total mass flow T/v_e. The feed plan gives such an engine a second pool index; it burns only when both pools hold something; when either runs dry the segment stops there (the integrator already stops at the first pool to run dry) and the engine stops. **This is the one change inside `forces.ts`:** `poolFlowsKgS` and `flightDerivative` add the antimatter share of an engine's flow to its second pool when, and only when, the engine has one. For every other engine the same additions run in the same order, so the results are bit-for-bit today's (checked with `Object.is` on random states, flight-check and the fingerprint).
- **The rocket equation near c.** R's relativistic step drains the pools at flow/γ in home time, that is flow T/v_e per unit of ship time, which gives the exact relativistic rocket equation Δ(rapidity) = (v_e/c)·ln(m₀/m₁) for any v_e. A6 tests it at v_e = 0.6c and 0.33c, burning a ship from rest to dry: the final rapidity must match to 10⁻⁶. It also tests the 1 g Cinder trip's mass ratio against plan section 1 (8.71 at 0.6c, 51.1 at 0.33c).
- **Δv readouts (engineer panel, HUD).** For a stage whose exhaust is at least 1% of c, the panel shows the **speed from rest** c·tanh((v_e/c)·ln(m₀/m₁)) instead of v_e·ln(m₀/m₁) (which would pass c), and the planner uses the same `massRatioFor`. A two-pool stage's burnable mass is limited by whichever pool runs dry first. Every existing engine's exhaust is under 0.2% of c, so every existing readout is unchanged.

### 1.7 The planner and the flip-and-burn program
- `relPlanner.ts` already computes the propellant from the relativistic rocket equation with the engines' real exhaust speed. For two-pool engines, "have" becomes the burnable mass given the share (min of matter ÷ (1 − share) and antimatter ÷ share), so the planner's "enough / short" matches what the step can burn. A7 tests that the planner's propellant for a trip equals what a flown trip burns on its two interstellar legs, within 1%.
- With real propellant the program throttles to hold the chosen push as the ship gets lighter (it already tracks a push in g).

### 1.8 Records
- **Antimatter made:** a running total of antimatter produced (kg) in the game's records; the first time it passes 1 ng, 1 g and 1 t, the record stores the game time and the flight report and records panel show "First nanogram of antimatter: day …".
- **First trip to another star with real propellant:** when a flown vessel enters another star's sphere in a game without infinite propellant (rules are fixed at creation), the record stores its ship time and home time since launch.
- Antimatter gives no science.

### 1.9 Tech nodes (balance-sensitive)
Science mode today: the 35 nodes cost 7,343 science in total, and every subject in the game is worth 35,441 (`npm run science-table`, this base). Gloam and Cinder (6,012) need the trip itself, so about 22,000 is available before the first star trip. The branch below costs **20,000** in all, so it fits with a little to spare (C8, a departure from the umbrella's "~1,500 to ~25,000 a node", which was for the whole Milestone X tree and later targets).

| Node | Cost | Requires | Unlocks |
|---|---|---|---|
| Antimatter physics | 1,500 | Fusion propulsion | Penning Trap I, Accelerator Ring I, Fusion Power Plant |
| Production: micrograms | 1,000 | Antimatter physics | Ring II |
| Penning traps II | 1,500 | Antimatter physics | Trap II |
| Production: milligrams | 1,500 | Production: micrograms | Ring III |
| Catalyzed fusion drive | 2,000 | Production: milligrams, Penning traps II | Catalyzed Fusion Drive |
| Production: grams | 1,800 | Production: milligrams | Ring IV |
| Antimatter reactors | 1,800 | Production: grams, Penning traps II | Antimatter Reactor |
| Penning traps III | 2,200 | Penning traps II, Production: grams | Trap III |
| Production: kilograms | 2,200 | Production: grams | Ring V |
| Beam-core drive | 2,500 | Penning traps III, Production: kilograms | Beam-Core Drive |
| Production: tonnes | 2,000 | Production: kilograms | Ring VI |

Career shares the tree, so these nodes appear there too at the same science cost; parts get `costFunds` placeholders; Career's economy (`data/career.json`) is not touched (C9, umbrella question 9). The Sandbox has everything.

### 1.10 Saves
- **Save format 29.** New optional vessel fields: `machines` (part id → on/off for rings, plants and reactors) and `plantFuel` (part id → D or He-3); new optional record fields (`antimatterMadeKg`, the three "first" times, the first star trip). Trap contents already ride in `propellant`. The migration from 28 adds nothing (absent means off and zero), following "bump, not widen". Fixture `save-v28-*.json` (a current save with a fusion ship coasting between the stars) and round-trip tests: format 28 loads with nothing switched on; a format 29 save with a production station (traps part full, a ring and plant on) round-trips exactly.
- **Designs format:** unchanged. Trap III uses the tank's existing size params and the plant uses the existing `fuel` param, so blueprints gain no new params. If the build finds a need for one, the designs format goes up with a migration and fixture.

---

## 2. Flight and balance impact (expected)

| Area | Change | Expected |
|---|---|---|
| `vessel/assemble.ts`, `feed.ts`, `pump.ts` | `'antimatter'` fuel kind; two-pool engines get a second pool | no change: no existing part is a trap or two-pool engine, and the walk matches on `fuelOf` as now |
| `flight/forces.ts` | antimatter share added to an engine's second pool | no change: the branch runs only for engines that have one |
| `power/summary.ts`, `world/charge.ts` | plants, rings, reactors, trap draw; vessels with antimatter parts advanced by the new upkeep | no change: vessels without those parts take today's path |
| `world/warp.ts` (`railsTick`), `deepWarp.ts`, `burnWarp.ts` | trap power stop added to the event comparison | no change: no vessel has traps |
| `world/advanceVessel.ts` | trap load check, explosions | no change: only vessels with traps |
| `world/relPlanner.ts` | two-pool "have" | no change for one-pool engines |
| `data/parts.json`, `data/tuning.json` | 13 new parts; a new `antimatter` tuning block | no existing value changes |
| `data/tech.json` | 11 new nodes | **balance-sensitive:** new rows in the balance table and science table; existing rows unchanged |
| `src/sim/save/` | format 29, empty migration | old saves load as before |

**Expected `npm run flight-check` after every step: no change.** **Expected `npm run bench:fingerprint`: identical for every scenario** (R's fingerprint, compared at A0 and after each flight-sensitive step). The balance table (`docs/balance-table.md`) is regenerated in A9 with the new parts and nodes added and every existing row the same; that is the one doc that changes on purpose.

**What changes on purpose:** nothing that flies today. Sandbox games gain the new parts at once (Sandbox has everything).

## 3. The numbers to check

### 3.1 Plan section 1 against the formulas
1 g flip and burn to Cinder (4×10¹⁵ m), no coast: top speed 0.571c, ship time 1.258 y, home time 1.348 y (Julian years), mass ratio **8.71 at 0.6c** and **51.1 at 0.33c**. At 0.33c the same trip at 0.3 g needs 8.86.

### 3.2 A reference beam-core ship (0.6c, 1 g)
- Fixed parts about 58 t (Beam-Core Drive 40 t, crew module, Antimatter Reactor, radiators, structure), Trap III at 5%, Inflatable Spheres at 2.5%: about **82 t dry, 314 t antimatter, 314 t deuterium, 710 t at departure**. The Beam-Core Drive's 8 MN gives 1.15 g at departure.
- Antimatter for that ship (314 t) at each tier, and the deuterium the power plants burn for it (0.25 t per GW-day):

| Tier | Time | Plant deuterium |
|---|---|---|
| t per day (Ring VI, 1 GW) | 314 days | about 79 t |
| kg per day (Ring V, 100 MW) | 314,000 days (about 860 years) | about 7,900 t |
| g per day and below | millions of years | out of reach |

  So a real interstellar ship needs the top tier (or several tier-V rings). At 10⁶× warp, 314 days is about half a minute of real time; the cost is the supply chain, as intended.
- At 0.33c the 1 g trip needs a mass ratio of 51, which these traps and tanks cannot build (their dry mass alone passes the budget); the trip must be flown at about 0.3 g (2.4 y home time).

## 4. Steps

Each step ends with its tests passing (`nice env VITEST_MAX_WORKERS=3 npx vitest run <files>`), `npm run typecheck`, a commit whose message gives the flight-check result, and a push of `claude/milestone-a`. Flight-sensitive and balance-sensitive steps also run `npm run flight-check` (and `npm run bench:fingerprint` where flight code moved); any change is reported to the user before going on.

**A0. Start**
- Branch `claude/milestone-a` from `origin/claude/milestone-r`; `npm install`.
- `npm run flight-check`, `npm run bench:fingerprint` and one full `npm test`; write the starting results down and save the failing test list as `docs/archive/milestone-a-test-failures.txt`.

**A1. The numbers and the data**
- `sim/math/antimatter.ts`: blast radius, mass formatting units, closed-form helpers (time until an amount runs out at a rate).
- `data/tuning.json` and schema: new `antimatter` block (blast radius per cube root of kg, cap, plant fuel per joule, reactor joules per kg, reactor start energy).
- `partSchema.ts`: `tank.trap` (`powerW`, `maxLoadG`), `engine.antimatter` (`share`, optional fixed fuel), `accelerator` (`kgPerDay`, `drawW`), `powerPlant` (`watts`, `wasteW`, `kgPerJ` per fuel), `antimatterReactor` (`watts`, `wasteW`).
- The 13 new parts in `data/parts.json` (no node yet; Sandbox sees them).
- **Tests:** schema accepts the new parts; blast radius at 1 ng, 1 g, 1 kg and the cap; the units formatter.
- *Flight-sensitive (data files).* flight-check: expected no change.

**A2. Traps as tanks**
- `'antimatter'` in `FuelKind`/`fuelOf`, trap capacity from size, pump and refuel rules, launch fill rule, the pump panel's antimatter line.
- **Tests:** feed, pump and refuel keep the three families apart (every pair); a trap's mass counts; traps launch full in Sandbox and empty in Science.
- *Flight-sensitive (vessel).* flight-check and fingerprint.

**A3. Trap power and failure**
- Trap draw on the bus; failure on power, load and destruction; the explosion (`world/annihilation.ts`): radius, chain, parts, vessels and debris within R; `trapFailed` event wired into messages and sounds (placeholder sound until A10).
- Check how a decoupler's kick shows up in a step's acceleration, and set the load check so a normal decoupling below the limit is safe.
- **Tests:** draw and its time to empty; failure on power loss, on a hard hit, on a crash; the blast's reach (a vessel 900 m away survives a 0.5 g blast and one 700 m away does not); the chain.
- *Flight-sensitive (world).* flight-check and fingerprint.

**A4. Plants, rings and the reactor (physics steps)**
- `power/summary.ts` gains plants, rings and reactors (gated on their presence); part actions to switch them; `world/antimatterUpkeep.ts` with the timeline of section 1.5, run on the flown vessel's physics steps.
- **Tests:** a ring with enough plant power makes its rate; not enough power makes nothing; traps full stops it; plant fuel runs out on time; an Antimatter Reactor cannot run a ring; the reactor starts only with 1 MJ.
- *Flight-sensitive (power).* flight-check.

**A5. Warp catch-up**
- Background and flown vessels through rails, deep and burn warp; failure at the computed moment; `railsTick` stop before trap power runs out; ship time.
- **Tests:** production, plant fuel, reactor antimatter and trap power over a 10⁸× tick, flown and background, against the closed form; one span as 1, 10 and 10,000 ticks agrees; a background station's traps fail at the right moment and a vessel within R is destroyed; flown warp stops before the failure.
- *Flight-sensitive (warp).* flight-check and fingerprint.

**A6. The engines**
- Two-pool engines in `feed.ts` and `forces.ts`; the Catalyzed Fusion Drive (fuel selector, ignition) and the Beam-Core Drive; waste heat; burn warp; Δv readouts near c.
- **Tests:** below 1% of c, `flightDerivative` and `poolFlowsKgS` give `Object.is`-identical results for one-pool engines; the relativistic rocket equation at 0.6c and 0.33c to 10⁻⁶ in rapidity; a two-pool engine stops when either pool runs dry; the readout matches the step.
- *Flight-sensitive (flight core).* flight-check and fingerprint.

**A7. Planner and program with real propellant**
- Two-pool "have" in `relPlanner.ts`; the 1 g Cinder mass ratio test (8.71 at 0.6c; 51.1 at 0.33c, shown as not possible with a built ship); a flown trip from Cradle orbit to Gloam with real propellant, checked against the planner within 1% on the interstellar legs.
- *Flight-sensitive.* flight-check.

**A8. Saves and records**
- Format 29, migration, `save-v28-*.json` fixture, round trips; the records of section 1.8 and their place in the flight report and records panel.
- *Flight-sensitive (save).* flight-check.

**A9. Tech nodes**
- The 11 nodes in `data/tech.json`; `npm run science-table`; regenerate the balance table.
- *Balance-sensitive.* flight-check: expected no change except the balance table's new rows.

**A10. Panels, the look and the sound**
- Trap panel (contents, power draw, time until power runs out), production readout (rate, time to fill, plant fuel left), part actions, the blast drawing, the sound, mass units in the HUD and pump panel. Simple part drawings from the existing kit (trap: a banded cylinder with coils; ring: a wide flat torus edge-on; plant and reactor: boxes with radiator fins), for Gemini to polish later if the user wants.
- No browser in the cloud session: each visual item goes on the "look at locally" list.

**A11. Scenarios and finish**
- Dev group "Antimatter" in `world/scenarios.ts`:
  - "Production station": in orbit round Cradle, Ring IV, two power plants, traps, ready to switch on
  - "Beam-core to Cinder": the reference ship of section 3.2 in low Cradle orbit, real propellant, the relativistic flip and burn to Gloam set up (timed so Gloam is on the near side of Cinder at arrival)
  - "Catalyzed fusion to Rust": a catalyzed ship ready for an inner-system flip and burn
  - "Trap losing power": a trap with 1 g and a battery minutes from empty
- Full `npm test` (against `docs/archive/milestone-a-test-failures.txt`), `npm run build`, `npm run flight-check`, `npm run bench:fingerprint`.
- Update `docs/handoff.md`, `docs/decisions.md`, `CLAUDE.md` and `docs/plan-interstellar.md`; write `docs/archive/milestone-i-prompt.md`.
- Report the flown beam-core trip (ship time, home time, mass ratio) against section 3, the production times per tier, and the Flight impact line.

## 5. Optional Gemini jobs (after A11, if the user wants them)
- part art for the traps, rings, plant, reactor and both drives, and their plumes
- the blast's look and sound
- panel layout and text

## 6. Questions for the user (asked before building)

**From the umbrella plan:**
- **Q1. Beam-core exhaust speed.** *Recommended: 0.6c.* At 0.33c the 1 g trip to Cinder needs a mass ratio of 51, which no ship built from these parts can reach; it would have to go at about 0.3 g (2.4 years at home instead of 1.35).
- **Q3. Production tiers.** *Recommended:* six rings from 1 ng to 1 t per day, each 1,000× more than the last and needing 10× more power, each its own tech node.
- **Q4. Power for production.** *Recommended:* the Fusion Power Plant burns deuterium or helium-3 (0.25 t of D per GW-day), so the reference ship's 314 t of antimatter costs about 79 t of deuterium at the top tier.
- **Q9. Tech costs.** *Recommended:* tune for Science mode (the branch costs 20,000 in all, which fits the ~22,000 science available before the first star trip) and leave Career's economy alone.

**Choices this plan settles that the outline leaves open:**
- **C1. Trap power:** a fixed draw per trap while it holds anything (100 W, 1 kW, 5 kW).
- **C2. Blast radius:** 10 km × (kg)^(1/3), capped at 20 km.
- **C3. What a blast destroys:** parts of its own vessel within the radius, every other vessel and debris within it, and other traps in it join the blast.
- **C4. Infinite propellant** covers antimatter the engines burn, not reactors, plants or trap power.
- **C5. Rings run only on fission reactors and Fusion Power Plants** (a departure: the outline has the Antimatter Reactor powering rings, which would make antimatter from nothing).
- **C6. The Fusion Power Plant** (a new part) makes production power; it burns at full rate while switched on.
- **C7. The beam-core's matter** is deuterium from the fusion tanks.
- **C8. Trap mass:** Trap III weighs 5% of what it holds; Traps I and II are small fixed parts for the catalyzed drive and reactors.
- **C9. Node costs** 1,000 to 2,500 each (a departure from the umbrella's rough range, which was for the whole later tree).
- **C10. Traps follow the existing "fusion tanks at launch" rule** (full in Sandbox, empty in Science) rather than a new rule.

## 7. Risks and open points
- **The two-pool change in `forces.ts`** is the only edit to the flight core. The `Object.is` test, flight-check and the fingerprint are the safety net.
- **The decoupler kick as a load:** separation may be applied as an instant change of velocity; A3 checks how it shows in a step and sets the limit so ordinary decoupling does not set off a trap by accident.
- **Charge with solar panels:** the failure moment uses the mean light over the span, as the charge catch-up does. A station in Cradle's shadow could reach 0 a little earlier within an orbit than the mean says. Stations that hold antimatter should run on plants or reactors; the trap panel says so.
- **Numbers span 18 orders of magnitude** (1 ng to 2,000 t parts). Amounts are kept in kg as float64 (fine from 10⁻¹² up); the display picks units.
- **R's arrival issue:** when Gloam is on the far side of Cinder the last leg of R's program can end about 4×10⁸ m from Cinder as "engines too weak". With real propellant that would strand a ship. The scenario is timed for the near side; the fix itself is still the user's call (it was asked on 2026-12-14 and not yet answered).
- **The atmosphere-science branch** (gas giant flying and orbit science) is not in this base. If it is merged later, Science mode gains more science than section 1.9 counts, which only makes the branch easier to pay for.
- **Size:** about the fusion milestone's size again, plus the part drawings. Nothing here has been seen in a browser by the cloud session.
