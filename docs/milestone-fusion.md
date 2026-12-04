# Milestone F: fusion drives, the outer giants and burn warp

**Status:** design, written 2026-12-04. **The simplest working version of every step is built (2026-12-04); what is left is in `docs/fusion-gemini-jobs.md`.** Not built yet: engine ignition and standby, the thrust path, the Inflatable Sphere's rules, records, the Sandbox option, art, panels and text. Claude builds the skeleton (steps F1–F7), then Gemini fills in the content (the "Gemini jobs" section), then Claude connects it all.

**What it adds:**
- low-thrust fusion engines that keep thrusting during fast time warp ("burn warp")
- three gas giants further out than Rust, each with a different fusion fuel
- a fusion fuel system kept fully separate from chemical propellant, with cylinder, spherical and inflatable spherical tanks
- harvesting fuel from the giants
- reasons to thrust the whole way rather than coast on a Hohmann transfer

**Lifted restrictions.** The user lifted three earlier decisions for this milestone: one generic propellant, no boil-off, and inner system only. The flight-impact rules in `CLAUDE.md` still apply. Every step below states what it may change.

**Hard rule:** existing chemical rockets must fly **bit-for-bit the same**. Every existing tank defaults to chemical propellant, and every existing engine burns it. The new code paths do nothing unless a part, body or warp mode from this milestone is in use. `npm run flight-check` must show no change after F1–F4.

---

## 1. Two fuel families

| Family | Resources | Tanks | Burned by | Boils off |
|---|---|---|---|---|
| **Chemical** | `propellant` (today's single propellant; id unchanged) | `tank`, solid motors (unchanged) | every existing engine, RCS, fuel cell | no |
| **Fusion** | `deuterium` (D), `helium3` (He-3) | the new cryo tanks only | fusion engines only | yes (section 5) |

The two families never mix. A chemical tank can't hold fusion fuel, a fusion tank can't hold chemical propellant, and pumping only moves fuel between tanks of the same resource.

**New data file `data/resources.json`** (Zod-validated):

| id | Name | Density (kg/m³) | Boil-off per day at Cradle's distance | Where it comes from |
|---|---|---|---|---|
| `propellant` | Propellant | 1000 (as today) | none | launch pad, ISRU |
| `deuterium` | Deuterium (D) | 160 | 0.5% | Tempest (lean), Titanus (rich) |
| `helium3` | Helium-3 | 60 | 1.0% | Aster |

Both fusion fuels have low density, so a tonne of fuel needs a lot of volume. Tank shape matters for that reason, which is where spheres come in.

**One fuel per fusion tank.** Each fusion tank holds either D or He-3, chosen in the builder (part param `fuel`, default `deuterium`). In flight, an **empty** tank can be switched to the other fuel. The vessel state stores that switch in `tankFuel`.

### Fusion tanks

| Part | Shape and size | Dry mass (of the full fuel mass) | Insulation (boil-off ×) | Notes |
|---|---|---|---|---|
| **Cryo Tank** | cylinder, sized like `tank` (0.5–4 m wide, 0.375–9.5 m long) | 12% | ×1 | stacks like a normal tank |
| **Sphere Tank** | sphere, 1–6 m across (one size slider) | 7% | ×1 | best mass for its volume; height = diameter; top and bottom nodes, and it can mount on a side |
| **Inflatable Sphere** | launches packed (1.25 m wide, 1.0 m tall); inflated size set in the builder, 4–14 m | 2.5% of its inflated full mass | ×3 | see below |

Dry mass is computed against D's density for both fuels. A tank's dry mass stays the same when it holds He-3, so the same tank holds about 38% as much He-3 by mass.

**Inflatable Sphere rules:**
- It inflates by stage or action group, reusing the inflatable heat shield's `params.inflated` mechanism.
- It is refused inside an atmosphere, or above 50 Pa dynamic pressure.
- Once inflated, it can't be packed again. It holds fuel only while inflated.
- Inflated, it has max Q of 300 Pa, a crash tolerance of 3 m/s and a sphere drag coefficient of about 0.5.
- **Where it can mount:** only on a stack end (the top of the stack, or the bottom of a stack with no engine below it), or radially on a side mount. Nothing can attach to an inflated sphere's other node.
- **Builder:** draws a dashed outline of the inflated sphere. The overlap check uses the inflated outline, so a sphere can't be placed where it would swell into other parts or a plume.
- A 14 m sphere holds about 230 t of D or 86 t of He-3 for about 5.7 t of dry mass. It's the cheap way to carry a lot of fuel, at the cost of fast boil-off and fragility.

### Code changes for the fuel system (step F1)
- `partSchema.ts`:
  - `tank.resource` (default `'propellant'`) and `tank.shape: 'cylinder' | 'sphere'` (default cylinder)
  - `tank.insulation` (default 1)
  - `engine.fuel: 'propellant' | 'fusion'` (default `'propellant'`)
  - `engine.burnWarp` (default false)
- `blueprintSchema.ts`: optional params `fuel` and `inflatedDiameterM`. Designs format goes from 5 to 6, with a trivial migration and a fixture, because the format changed even though old designs need no change.
- `sizing.ts`: a sphere's volume is πd³/6, and its height equals its diameter.
- `feed.ts`: an engine's reach keeps only the tanks whose resource it burns. A fusion engine reads only tanks of its selected fuel. For chemical engines and chemical tanks the filter keeps every tank, so the feed plan stays the same.
- `pump.ts` and refueling: only between tanks of the same resource. The pump panel lists fuels separately.
- RCS: chemical only. This is already true in effect, since RCS reaches by the same walk; with the filter it is explicit.
- `deltaV.ts` and the engineer panel: Δv per stage is computed per fuel. A fusion stage shows its D and He-3 Δv. Readouts must match what the sim burns.
- `massProps`: give spheres the solid-sphere inertia. Cylinders keep today's formula unchanged.

## 2. Fusion engines

| Part | Mass | On D: thrust / Isp | On He-3: thrust / Isp | Waste heat | Electric power while hot | Notes |
|---|---|---|---|---|---|---|
| **Fusion Drive** | 8 t | 6 kN / 20,000 s | 4 kN / 50,000 s | 6 MW (2 radiators) | 30 kW | the main deep-space engine |
| **Fusion Torch** | 25 t | 60 kN / 12,000 s | 45 kN / 30,000 s | 30 MW (10 radiators) | 100 kW | heavy ships, and holding a dip at Tempest |

Sea-level Isp is very low (about 1,000 s), so these engines are useless at the launch pad. Both have `burnWarp: true` and gimbal 1°.

**Fuel selector.** A part action toggles each fusion engine between D and He-3. The vessel state stores it in `engineFuel`, default D. The engine draws only from tanks holding that fuel.

**Engine states (part of feature 5):**
- **Cold:** off, uses nothing.
- **Igniting:** costs 25 kg of fuel and 1 MJ from batteries, then thrust ramps up over 30 s. The ramp is flown in physics and can't be warped through.
- **Hot:** a hot engine at zero throttle still burns 4% of its full-throttle fuel flow to keep the plasma lit (*standby*). It makes electric power while hot.
- **Shut down:** a hot engine can be shut down to cold, and must go through ignition again to restart.

A hot ship wastes fuel by idling, and a cold restart costs a lump. Once lit, it pays to keep thrusting.

**Waste heat:** this reuses the reactor rule in `power/summary.ts`. If the radiators can reject only part of the engine's waste heat, the engine's maximum throttle is limited to that share. The readout shows "throttle limited by radiators".

**Vessel state (save format 20 → 21, with a migration and a v20 fixture):**
- `engineFuel`: engine id → fuel
- `fusion`: engine id → cold, igniting with an end time, or hot
- `tankFuel`: tank id → fuel, overriding the blueprint

Every field defaults to empty, so every old save loads unchanged.

## 3. Burn warp: thrust during fast time warp

### What the player sees
While a vessel thrusts **only with engines marked `burnWarp`** (both fusion engines, and the ion engine if the user agrees; see question 1), the warp keys go past 4×. Each level runs at its own factor: 8, 16, 100, 1,000, 10,000 or 100,000×. The top rails level (1,000,000×) is capped at 100,000× while thrusting. The HUD shows "BURN WARP". The ship holds its SAS mode: hold, prograde, retrograde, radial, target, anti-target or maneuver. With SAS off it holds its current direction.

If any engine without the flag is burning, the old rule stands: warp above 4× is refused. **Chemical flight is unchanged.**

### How it works (step F4)
- **Whose orbit it moves:** the flown vessel keeps its physics state vector, but each tick moves it with a new function, `burnAdvance(vessel, durationS, sim)`, instead of `stepPhysics`. Other vessels and nearby debris go on rails, exactly as rails warp does today.
- **What it models:** the vessel moves as a point mass. Its angle is set straight from the SAS mode at each step, with no turning dynamics. On leaving burn warp, its spin rate is set to 0.
- **Integrator:** RK4, with thrust, gravity and mass loss across each step (mass treated as linear within a step). In an atmosphere it adds drag from the vessel's drag area at that attitude, with velocity measured relative to the rotating air.
- **Step size** is a pure function of the state, so the game stays deterministic. It is the smallest of:
  - `k·√(r³/μ)` with `k = 0.005`, which is about 1/1,250 of a circular orbit's period at the current radius
  - 0.2 × (distance to the nearest child body's SOI edge) ÷ relative speed, so the edge of a small moon's SOI can't be skipped
  - 0.25 s inside an atmosphere
  - the time left in the tick (the last step is shortened so it lands on the tick's end)
- **Step cap:** at most 4,000 steps per tick. If a level needs more, the effective warp drops, and the HUD shows "burn warp limited". In low Cradle orbit, 100,000× needs about 1,150 steps per tick, which is fine.
- **Events** are checked after each step. A crossing is found by bisecting inside the step, then the same code as today runs (`changeBody`, sim events):
  - leaving the SOI
  - entering a child's SOI
  - crossing the top of an atmosphere, which drops to the atmosphere cap below
  - an impact within the tuned time, or crossing a gas giant's crush floor
  - fuel running out
  - the node's Δv delivered (with SAS set to Maneuver)
  - the warp-to time
  - an ignition still under way, which drops to 4×
- **Blockers** (burn warp refused, falling back to 4×):
  - landed
  - parachute open
  - any non-`burnWarp` engine or RCS firing
  - radiators unable to reject the waste heat
  - inside an atmosphere with dynamic pressure above 2 kPa
  - heat flux above 50% of what the hottest-limited part tolerates
  - In an atmosphere where burn warp is allowed (the dip, section 4), warp is capped at 100×.
- **Catch-up during burn warp**, done for each step: battery charge (the existing `catchUpCharge`), boil-off, fusion standby use, and harvesting. Engine heat and structural loads are skipped, since accelerations are low. Burn warp is refused whenever the heat check says they matter.

### The path the map shows
While thrusting, the map draws a **thrust path** as well as the coasting orbit. It runs ahead up to 60 days, or until the fuel runs out or an event, assuming the current throttle and SAS mode. It calls **the same `burnAdvance` in the same tick-sized slices** as the current warp level, so it matches the flight exactly while the warp level is unchanged. A test checks that.

### Tests in F4
- burn warp at 8× compared with physics at 1× over a 1-hour ion or fusion burn: positions agree within tolerance
- the same burn split into different tick lengths gives the same result within tolerance, and the same slicing gives an identical result
- the thrust path matches flight exactly
- SOI exit and entry under thrust, including a small moon (Pip)
- each blocker refuses burn warp
- fuel running out ends burn warp

**Tests that change:** none for chemical flight. If the ion engine gets `burnWarp`, the `fastWarp.test` cases that refuse warp while an ion engine burns change on purpose. They'll be listed in the Flight impact line.

## 4. The outer giants and harvesting

### Bodies (step F5)
The names come from `DESIGN.md`, which already describes Titanus as a ringed giant and Aster as the place to skim He-3. Tempest is new. All three orbit Halcyon clockwise, like the other planets.

| | **Tempest** (Jupiter-like, much closer) | **Titanus** (Saturn-like, ringed) | **Aster** (ice giant) |
|---|---|---|---|
| Orbit radius | 40 Gm (Rust is 22.8; a real Jupiter at this scale would be 78) | 110 Gm | 190 Gm |
| Eccentricity | 0.03 | 0.04 | 0.02 |
| Radius (1-bar level) | 5,000 km | 4,200 km | 2,500 km |
| Surface gravity, μ | 18 m/s², 4.5e14 | 11 m/s², 1.94e14 | 9 m/s², 5.6e13 |
| SOI radius | about 1.6 Gm | about 3.2 Gm | about 3.4 Gm |
| Rotation period | 10 h | 10.5 h | 17 h |
| Atmosphere (density and pressure at 1 bar, scale height, top) | 0.16 kg/m³, 100 kPa, 22 km, 350 km | 0.19 kg/m³, 100 kPa, 40 km, 600 km | 0.42 kg/m³, 100 kPa, 30 km, 450 km |
| Low orbit speed just above the atmosphere | 9.2 km/s | 6.4 km/s | 4.4 km/s |
| Fuel | D, **lean** | D, **rich** | **He-3** |
| Dip yield (fuel per kg of air scooped) | 0.15 | 0.40 | 0.15 |
| Passive yield per magnetic scoop at the cloud tops | 40 kg/day | 100 kg/day | 30 kg/day |
| Hohmann transfer from Cradle | about 144 days, about 3.4 km/s around Halcyon | about 490 days, 4.8 km/s | about 1,040 days, 5.0 km/s |

Yields this high aren't realistic. They are tuned so dipping pays, which puts fun before realism. All the numbers live in `bodies.json` under `harvest` and `atmosphere`, so tuning them later is a data change.

**No surface.** A giant has `gasGiant: true` and no terrain.
- **Air below the 1-bar level:** the air keeps getting denser below altitude 0. Today `atmosphere.ts` stops at altitude 0, so the change is gated on `gasGiant` and leaves the other bodies unchanged.
- **Crush floor:** the altitude where pressure reaches 5 MPa. Nothing survives below it. Impact prediction, the event finder and the ground checks in `fastWarp` treat the floor as the surface. Halcyon already has no terrain, so this follows its code path.
- **Breakup:** a vessel breaks up through the existing `maxAmbientPressurePa` check long before it reaches the floor. It can never be in the landed state there.
- **Rendering** draws cloud bands, plus rings for Titanus (Gemini art).

**Things to check when adding them:**
- Comms: dishes reach 80 Gm and the station 1e12 m. Check that a relay dish can still reach Cradle from Aster (about 205 Gm away at its farthest), and that the small antennas can't.
- Map zoom: the minimum (2e-9 pixels per meter) already fits 400 Gm.
- Transfer planner: `planetWindow` samples 200 times over one synodic period. Cradle's synodic periods with the giants are 120–150 days, so that should still be enough. Check it.
- Tests that loop over every body: `bodies.test`, `innerSystem.test`, `otherWorlds`, `transferToPlanets`, science subjects, `scienceExport` and the balance table. New science subjects are balance-sensitive.
- Moons for the giants come later, not in this milestone.

### Harvesting (step F6)

| Part | Mass | What it does |
|---|---|---|
| **Atmospheric Scoop** | 1.2 t | 3 m² intake facing forward. Collects `air density × air speed × 3 m² × the body's dip yield`, up to a **processor cap of 0.03 kg/s (2.6 t/day)**. It adds drag. |
| **Magnetic Scoop** | 600 kg, uses 2 kW | Passive. Collects `the body's passive yield × (R/r)²` anywhere within 10 radii of the giant, with no drag. Works in every warp mode. |

Collected fuel goes into tanks set to the giant's fuel and spreads across them. Once every tank of that fuel is full, collection stops.

**Passive catch-up during rails warp is exact.** Integrating `(R/r)²` over time along a Kepler orbit gives `R²·Δθ/h`, where `Δθ` is the true anomaly swept and `h` is the specific angular momentum. The result doesn't depend on tick size.

**Does dipping pay?** To hold a dip you thrust against drag, so the fuel burned is drag ÷ exhaust speed. That makes:

    fuel collected ÷ fuel burned = 2 · yield · exhaust speed · scoop area ÷ (orbit speed · Cd · frontal area)

For a reference ship (one scoop of 3 m², 4 m wide, Cd 1, Fusion Drive), dipping at the height where the scoop just reaches its cap:

| Giant | Drag at that height | Collected ÷ burned, engine on D | Collected ÷ burned, engine on He-3 | Net gain per day (engine on D) |
|---|---|---|---|---|
| Tempest (lean D) | 3.9 kN (barely within the Drive's 6 kN on D) | **1.5×** | 3.8× | about 0.9 t D |
| Titanus (rich D) | 1.0 kN | **5.9×** | 14.7× | about 2.2 t D |
| Aster (He-3) | 1.8 kN | 3.2× | **8.0×** | about 1.8 t He-3 (2.3 t with the engine on He-3) |

The passive magnetic scoop gives 30–100 kg/day, 20–70 times slower than dipping but needing no attention. Near a giant, boil-off from uncooled rigid tanks is about 0.13%/day, roughly 25 kg/day on 20 t of D. Passive collection only gets ahead of boil-off with a cryo-cooler. That tension is intended.

## 5. Why thrust all the way (feature 5)

Fusion makes Δv cheap, so time has to be what costs something. The levers, in order:

1. **Boil-off (core).** Fusion fuel boils off at `the fuel's rate × the tank's insulation × the sunlight factor`, where the sunlight factor is `max(0.25, (15 Gm ÷ distance from Halcyon)²)`. The 0.25 floor stands for internal heat. Boil-off is exponential, so the catch-up `m·e^(−kΔt)` is exact for any warp.
   - **Cryo-Cooler** (300 kg, 3 kW): stops boil-off for up to 300 m³ of fusion tanks. Needs power, which the hot engine provides.
   - Example, Cradle to Titanus with D in rigid tanks:
     - Hohmann, about 490 days: about half the fuel is lost.
     - Thrusting all the way with a Fusion Drive at 0.1 m/s², about 23 days: about 3–4% is lost.
2. **Engine standby and ignition cost** (section 2): coasting with a hot engine wastes fuel, and relighting costs fuel and battery energy.
3. **Fastest-trip records** (extends `world/records.ts`): "Cradle → Tempest: 11 d 4 h". Shown in Sandbox and Science. Cheap to build and gives a goal.
4. *Later, optional:* comets that are reachable for only a short time, crew supplies by the day, radiation belts at Tempest, and science that's worth less the longer a mission takes.

**Brachistochrone trips with constant thrust,** for a sense of the numbers (60 t ship, Fusion Drive, straight-line distance, flipping at the midpoint):

| To | Distance | Time at 0.1 m/s² | Δv | Fuel used on D | Fuel used on He-3* | Real time at 100,000× |
|---|---|---|---|---|---|---|
| Tempest | 25 Gm | about 12 days | about 100 km/s | 40% of the ship | 18% | about 10 s |
| Titanus | 95 Gm | about 23 days | about 195 km/s | 63% | 33% | about 20 s |
| Aster | 175 Gm | about 31 days | about 265 km/s | 74% | 42% | about 26 s |

\* On He-3 the thrust is lower (0.067 m/s²), so trips take about 20% longer than the times shown.

He-3 is what makes the furthest giant practical. That is the point of Aster.

## 6. Modes

- **Sandbox:** every part unlocked. The new game option **"Fusion tanks start full"** is on by default in Sandbox and off in Science.
- **Science:** fusion tanks launch empty. The first fuel has to be harvested, for example by bringing a Fusion Drive, a scoop and tanks to Tempest on a nuclear or chemical stage: about 1.5 km/s to leave Cradle, then a cheap capture into a high orbit. Three or four new tech nodes (fusion tanks, Fusion Drive, scoops, then Torch and inflatables) are balance-sensitive and will appear in the science table.
- **Career:** paused, as decided. The parts get prices, but no career work is done.

## 7. Build order

### Claude's skeleton (one visit; F1–F7 in order, a commit after each)

| Step | What | Main files | Expected flight impact |
|---|---|---|---|
| F1 | Resources, the fuel filter in the feed, fuel-aware pumping and Δv, Cryo Tank and Sphere Tank, designs format 6 | `data/resources.json`, `partSchema`, `blueprintSchema`, `sizing`, `feed`, `pump`, `deltaV`, `massProps`, `parts.json` | **None expected.** The feed filter is a no-op for chemical tanks. flight-check must confirm. |
| F2 | Inflatable Sphere: inflation, mount rules, the builder's inflated-outline overlap check | `sizing`, `commands`, `overlap`, `builderWarnings` | None (new part only) |
| F3 | Fusion engines: fuel selector, cold, igniting, hot, standby, power output, radiator throttle limit; save format 21 | `advanceVessel`, `engine`, `power/summary`, `charge`, `save/game` + fixture | None for existing rockets. Old saves load unchanged (empty defaults). |
| F4 | Burn warp: `burnAdvance`, step rule, events, blockers, catch-up, thrust path, HUD tag | new `world/burnWarp.ts`, `warp.ts`, `fastWarp.ts`, map prediction | None for chemical. **A deliberate change for the ion engine** if the user agrees to question 1. |
| F5 | Tempest, Titanus and Aster: gas giant air below 1 bar, crush floor, comms and planner checks, science subjects | `bodies.json`, `bodySchema`, `atmosphere`, `terrain`/`flightPlanning`, `comms` | Halcyon gains three children. Interplanetary checks may shift if the event finder's loop over bodies changes. **The science table changes.** |
| F6 | Scoops, dip collection, exact passive catch-up | new `world/harvest.ts`, `bodies.json` `harvest` | None for existing rockets |
| F7 | Boil-off, Cryo-Cooler, fastest-trip records, the "tanks start full" option, Science tech nodes | new `world/boilOff.ts`, `records`, game options, `tech.json` | Balance-sensitive (new tech nodes) |

The new part stats in F1–F7 are **placeholders taken from this document**, marked for tuning.

### Gemini jobs (after re-bundling; recipe 7, new files only, each ending with "Wiring for Claude")
1. Art for the three giants: cloud bands, Titanus's rings, the map icons.
2. Part art: the Cryo Tank (frosted), the Sphere Tank, the Inflatable Sphere packed and inflated, both fusion engines and their plumes, both scoops, the Cryo-Cooler.
3. Sounds: the fusion hum, the ignition spool-up, the scoop rumble during a dip, the inflation.
4. Panels and HUD: fuel by type in the engineer panel, a harvest panel showing collection rate, net gain and boil-off, the BURN WARP tag, the "throttle limited by radiators" note.
5. Text: part descriptions, hints ("Your engine is hot and idle: it uses fuel"), tutorial lines for the first dip.
6. Balance: after `npm run science-table`, recipe 9 with the new nodes and bodies.

Then Claude connects the Gemini work, and the user playtests with recipe 8.

## 8. Later (not in this milestone)
- Depots: storing fuel at a station or on a planet and using it later.
- A space station built from captured asteroids moved to geostationary orbit, used as an orbital builder, and a place to dock and recover.
- Moons for the giants, a torch autopilot (a brachistochrone to a moving target), comets, radiation belts.

## 9. Questions for the user (answer before F4)
1. **The ion engine in burn warp.** Should the ion engine get burn warp too? Ion burns would become far less tedious. Warping above 4× with an ion engine burning, which is refused today, would then be allowed. Recommended: yes.
2. **Sandbox:** should fusion tanks start full by default? Recommended: yes in Sandbox, no in Science.
3. **Placeholder numbers:** are these good starting points (engine stats, yields, boil-off rates, orbit radii)? All of them are data and can change later.
