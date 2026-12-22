# Milestone I: Interstellar drives and hazards

> **Built, and merged into `main` by 2026-12-16.** The status, branch and test figures below are from when it was written.

**Status:** approved by the user on 2026-12-15 (all ten recommended answers in section 6, and "fix Gloam"). Built on branch `claude/milestone-i`, **based on `claude/milestone-a`** (A and R are not merged into `main` as of 2026-12-15: `docs/milestone-a.md` is absent from `main`). Plan written from `docs/archive/milestone-i-prompt.md` and `docs/plan-interstellar.md` (milestone I).

**What it adds:**
- the **interstellar medium**: a gas density used only between the stars (`isSpace` body)
- the **Bussard ramjet**: a magnetic scoop that gathers the medium and fuses it; no fuel, works above 3% of c, only between the stars
- the **magnetic sail**: the same kind of field, braking against the medium
- **laser arrays** (station parts at home, powered like accelerator rings) and **light sails** they push
- **dust**: forward wear on whatever faces the motion above 5% of c between the stars, **Whipple shields** (ablative) and **active dust shields** (powered), damage to unshielded front parts, rare seeded **large hits** above 10% of c
- comms **data rate** that falls with distance and Doppler shift (links stay instant)
- science between the stars (two new subjects), records (fastest speed; first ramjet and first sail trip to another star), 9 tech nodes (Science mode)
- save format 30
- the fix for R's arrival at Gloam when Gloam is on the far side of Cinder (asked for by the user on 2026-12-15)

**What it does not add:** the Twins, Lantern, the Maw, gravitational time dilation (Milestone T); the final tech-tree pass (X).

---

## 1. How it works

### 1.1 The interstellar medium
- `tuning.interstellar.mediumDensityKgM3 = 1.7e-21` (one hydrogen atom per cm³, the real value: question 3, answered "real"). The scoop size makes it playable instead of the density.
- `tuning.interstellar.dustToGasRatio = 0.01` (dust density 1.7×10⁻²³ kg/m³, the real ratio).
- Used only while a vessel's parent body is the space body (`isSpace`). Inside a star's system there is no medium: ramjet, magnetic sail and dust do nothing there.

### 1.2 Forces in the flight step
- `FlightParams.field` (new, optional). Absent for every vessel without a switched-on field part, a laser beam on it, so every existing flight takes exactly the code path it takes today.
- `flight/fieldForces.ts` adds the push felt on board: the relativistic step already splits it along and across the motion (R section 1.1). It is computed from the speed inside each RK4 stage.
- **Ramjet** (ship frame; per unit rest mass of gas gathered, in units of c): gas arrives with energy γ and momentum γβ; fusion turns ε = 0.007 of its rest mass to energy, of which η = 0.9 leaves in the exhaust (`ramjetPushShare`, approved as "half", changed to 0.9 after the check in section 3.1: at 0.5 the ramjet stops pushing at 0.87c); the rest is waste heat. Exhaust energy E = γ − (1−η)ε, rest mass 1−ε, momentum √(E² − (1−ε)²). Gathered rest mass per ship second: γρAβc. Thrust = γρAβc · (√(E² − (1−ε)²) − γβ) · c, along the nose. Off below `ramjetMinSpeedFraction = 0.03`, and outside the space body.
- **Magnetic sail**: drag against the motion, F = γ²ρAv² (all the gas's momentum, ship frame), capped so the braking is at most `magSailMaxBrakeG = 2` g.
- **Light sail**: F = 2P′/c along the line from the array to the sail, with P′ = P·(1−β_r)/(1+β_r) (β_r: the sail's speed away from the array) times (R₀/d)² beyond the array's range R₀.

### 1.3 Parts

| Part | Node | Size | Mass | What it does | Power |
|---|---|---|---|---|---|
| **Bussard Ramjet** | Bussard ramjet | 5 × 6 m | 40 t | scoop field radius 2,000 km; thrust above 3% of c | 2 MW field (from the bus) |
| **Ramjet Field Coil** (small) | Bussard ramjet | 2.5 × 3 m | 8 t | scoop radius 500 km | 500 kW |
| **Magnetic Sail Coil** | Magnetic sails | 3.75 × 2 m | 12 t | brake field radius 2,000 km, at most 2 g | 1 MW |
| **Light Sail** | Light sails | 0.625 × 0.2 m folded | 0.5 kg | sail for a laser array; reflects (2P/c) | none |
| **Light Sail L** | Light sails | 1.25 × 0.3 m folded | 8 kg | larger sail (same physics, mass only) | none |
| **Laser Array I** | Laser arrays I | 10 × 12 m | 600 t | 1 GW beam, range 2×10¹⁴ m | draws 1 GW, plant and reactor power, as a ring |
| **Laser Array II** | Laser arrays II | 15 × 15 m | 4,000 t | 10 GW, range 5×10¹⁴ m | 10 GW |
| **Whipple Shield** | Whipple shields | 1.25–5 m wide, resizable | 50 kg/m² of face + 1,000 kg/m² ablator | ablates dust at the front | none |
| **Active Dust Shield** | Active dust shields | 2.5 × 1 m | 3 t | turns away 99% of the dust | 500 kW |
| **Interstellar Probe Core** | Interstellar probes | 0.625 × 0.3 m | 0.4 kg | a probe core light enough for a sail | RTG-free; tiny battery |

- The field parts and laser arrays are **machines** (A's `vessel.machines`), switched on and off from the part menu. A machine that loses power switches itself off, as A's rings do.
- Laser arrays run like accelerator rings, largest first, on reactor and plant power (fission reactors, RTGs, Fusion Power Plants) **and the Antimatter Reactor** (question 4 / C4: allowed; it is small).

### 1.4 Laser push and its catch-up
- **On the array's vessel** the array is a machine: its draw and the plants' fuel run in A's machine step and A's background catch-up (`antimatterCatchUp.ts`), unchanged in kind.
- **On the sail**: each step of the flown vessel (physics and burn warp), and each physics step of any vessel near it, the world finds every array vessel whose array is on and powered, and gives the sail its beams (`world/laserLight.ts`). A sail with light on it is "thrusting": it stays in physics and burn warp carries it.
- **Limit:** a sail that is not the flown vessel and is on rails is not pushed (stated in the handoff). Fly the sail to push it.
- **Line of sight:** bodies do not block the beam (limit; arrays are expected in high orbit).

### 1.5 Dust and shields
- **Wear rate** on the front (ship frame): energy flux γ(γ−1)ρ_d c² v per m² of frontal area (the widest part's π d²/4). It is ×0.01 with an active shield on and powered, and 0 while a burning engine's thrust points against the motion (question 5: a running drive pointed forward counts as a shield).
- **Front part:** the end of the stack that faces the motion (the nose if the nose points within 90° of the velocity, else the tail).
- A **Whipple Shield** at the front absorbs the flux: its ablator wears at flux/`whippleJPerKg` (1×10⁷ J/kg). When it is gone, the shield is an unshielded front part.
- An **unshielded front part** takes the dose (J/m²). At `frontPartLimitJPerM2 = 1×10⁸` it is destroyed (as by heat: the same split code, A's traps set off if it held antimatter). For scale, at 0.2c that is about 1.6 years, at 0.5c about 28 days.
- **Large hits** above `largeHitMinSpeedFraction = 0.1`: one chance per `largeHitSlotM = 1×10¹³ m` of path, with probability `largeHitPerM2PerLy` × area × slot length, from a hash of the vessel id and the slot number (deterministic, independent of step length). A hit takes `largeHitAblatorKg` from a Whipple Shield at the front, or destroys the front part if the shield has less (question C7: any front part; a trap hit explodes).
- **Catch-up:** the flux is a function of speed only, so over a step at constant speed (rails coast, 10⁸× deep warp) wear = rate × ship time in closed form; physics and burn-warp steps add rate × step. Large hits count the slots crossed. Background vessels on rails are worn at the end of each tick, and a destroyed part is applied then (as A's background blasts). For the flown vessel the warp drops to 1× when a part is destroyed or a shield wears through.
- **A's ships:** dust applies to them too (question 6 / C6). A's beam-core scenario ship gets a Whipple Shield at its nose; its fingerprint changes and the user agreed to re-record it.

### 1.6 Comms
- Links stay instant (question 8). A new readout `linkRateShare` = min(1, (range/d)²) × Doppler factor (1−β_r)/(1+β_r) along the path to the station, shown in the HUD as a percent. It changes nothing in transmitting today (a send still costs `transmitJ` and is instant).

### 1.7 Science, records, tech
- **Science:** two new subjects between the stars, both in `data/career.json` under the space body: "Interstellar medium sample" (situation band `deepSpace`, any speed; needs a ramjet or magnetic sail switched on) and "Far-out observation" (more than 0.1 ly from any star). Checked with `npm run science-table`.
- **Records:** fastest speed reached (fraction of c), first ramjet trip to another star, first sail trip (laser-pushed vessel arriving in another star's system).
- **Tech (Science mode only, question 9):**

| Node | Cost | Needs | Unlocks |
|---|---|---|---|
| Relativistic navigation | 2,800 | Beam-core drive | Interstellar Probe Core |
| Whipple shields | 2,800 | Beam-core drive | Whipple Shield |
| Magnetic sails | 3,200 | Relativistic navigation | Magnetic Sail Coil |
| Light sails | 3,200 | Relativistic navigation | Light Sail, Light Sail L |
| Laser arrays I | 3,600 | Light sails | Laser Array I |
| Interstellar probes | 3,600 | Light sails | (science bonus: none; unlocks the probe core's antenna mode) |
| Active dust shields | 4,000 | Whipple shields | Active Dust Shield |
| Bussard ramjet | 4,500 | Magnetic sails | Bussard Ramjet, Ramjet Field Coil |
| Laser arrays II | 5,000 | Laser arrays I | Laser Array II |

### 1.8 Saves
- Format 30: vessel `dust` record (shield ablator kg per part, dose J/m² on the front part, path length for large hits). Field parts and arrays use A's `machines`. Migration 29 → 30 adds nothing (absent = no wear). A format 29 fixture is added.

### 1.9 The Gloam fix (R's open point)
- When the relativistic flip-and-burn program brakes into Cinder's system with Gloam on the far side, it ends about 4×10⁸ m out. Fix: the program ends its braking closer in (inside Cinder's sphere, at the arrival distance the target's orbit needs), then waits on rails until Gloam is on the near side before the transfer. Only the trip program's arrival changes; nothing that flies today without it.

### 1.10 Lopsided ships
- All field parts and sails sit on the center line (stack parts, no side mounts for them), and the reference ships are mirrored, so their centers of mass stay on the axis and they do not spin in burn warp.

## 2. Flight and balance impact (expected)
- **Flight-sensitive:** forces, burn warp, rails rule ("thrusting"), parts, tuning, saves. Every new force needs a new part switched on or a vessel above 5% of c between the stars. No main scenario or flight check reaches that, so `npm run flight-check` should show **no change** at every step.
- **Fingerprint:** unchanged for every scenario except A's `antimatter-beam-core` (dust, and its new shield); agreed to re-record.
- **Balance-sensitive:** tech nodes in Science mode only; Career untouched.

## 3. The numbers to check

### 3.1 Ramjet thrust (scoop radius 2,000 km, real density, η = 0.9)

| Speed | 0.03c | 0.05c | 0.1c | 0.2c | 0.3c | 0.5c | 0.7c | 0.9c | 0.95c | 0.99c |
|---|---|---|---|---|---|---|---|---|---|---|
| Net thrust (MN) | 4.95 | 6.98 | 9.64 | 11.23 | 11.63 | 11.73 | 11.48 | 10.30 | 9.09 | 3.87 |

At η = 0.5 the thrust falls to zero at 0.866c (the waste heat carries off momentum the gas brought in), so 0.9 was chosen.

### 3.2 Targets
- **Magnetic sail:** 1,000 t from 0.5c to 0.03c in about 127 days (2 g cap), over 0.078 ly.
- **Maw near option (10.6 ly), 1,150 t ramjet ship** (another drive to 3% of c, ramjet to the middle, magnetic sail to stop): about 4 years of ship time and 9–12 years at home, up to 0.98c, against 4.9 and 12.4 years for a 1 g rocket.
- **Laser-sail flyby of Cinder (0.42 ly):** 1 kg on Laser Array I (1 GW, four Fusion Power Plants): about 2.3 years at home, at 0.21c. 10 kg on Laser Array II (10 GW, forty plants): 1.7 years.

## 4. Steps
- **I0** baselines: full tests (85 failing, `docs/archive/milestone-i-test-failures.txt`), flight-check (no change, 75 failing), fingerprint.
- **I1** tuning `interstellar`, schema, `sim/math/interstellar.ts` (ramjet, magsail, laser and dust formulas) + tests against section 3.
- **I2** parts and schema blocks (`ramjet`, `magSail`, `lightSail`, `laserArray`, `dustShield`), part art; machines list.
- **I3** field forces in the flight step (`flight/fieldForces.ts`, `world/fieldParams.ts`), "thrusting" and burn warp with fields; tests: ramjet thrust vs speed, off in a star system, magsail braking time.
- **I4** laser arrays as machines and the light on sails (`world/laserLight.ts`); tests: 2P/c, range fade, background array power.
- **I5** dust and shields (`world/dust.ts`), large hits, background catch-up; tests: closed form over a 10⁸× tick, seeded hits, shield worn through.
- **I6** comms rate readout; science subjects; records.
- **I7** tech nodes; science-table.
- **I8** save format 30, migration, fixture.
- **I9** scenarios ("Interstellar drives" group), A's beam-core ship shield, the Gloam fix.
- **I10** full tests, build, docs, Milestone T prompt.

## 5. Risks
- Visuals not seen in a browser (as for A).
- Background sails are not pushed (section 1.4).
- Ramjet and magnetic sail forces depend on speed inside RK4 stages; burn-warp steps between the stars are held to a day of crew time and a rapidity step, which also bounds the error.

## 6. Questions asked and answers (2026-12-15)
1. Medium density: real, 1.7×10⁻²¹ kg/m³. **Yes.**
2. Ramjet: 3% of c minimum, 2,000 km scoop, ~1 g on a ~680 t ship. **Yes** (η changed from 0.5 to 0.9 after the check; told the user).
3. Magnetic sail capped at 2 g, ~4 months from 0.5c. **Yes.**
4. Laser array 1 GW on four Fusion Power Plants, Antimatter Reactor allowed. **Yes.**
5. Running drive pointed forward counts as a shield. **Yes.**
6. Dust applies to A's ships; A's beam-core scenario gets a shield; re-record its fingerprint. **Yes.**
7. Large hits above 10% of c, any front part, traps explode. **Yes.**
8. Comms stay instant; rate falls with distance and Doppler. **Yes.**
9. 9 tech nodes, Science mode only. **Yes.**
10. Field parts and sails on the center line; reference ships balanced. **Yes.**
- Also: fix the Gloam arrival. **Yes.**

## 7. As built (2026-12-15)

Built on `claude/milestone-i` in steps I0–I10, one commit each (I3 and I4 together, I6 and I8 together). Where the build differs from sections 1–4:

- **Whipple Shields** come in two fixed sizes, not a resizable one: Whipple Shield (2.5 m, 5,250 kg, 5,000 kg of ablator) and Whipple Shield L (5 m, 21,000 kg, 20,000 kg of ablator). The flux falls on the leading part of each column (the part at the end that faces the motion), by that part's own face π d²/4.
- **Science between the stars** comes from the space body itself, not two new subjects: `data/career.json` gives `neighborhood` a sponsorship multiplier of 6 and the situations lowSpace (500) and highSpace (900), low space below 2×10¹⁵ m. Every experiment that works in space now pays out there. This also keeps the whole game's science at about 1.31 × the tree (the experiments test's cap).
- **Records:** the fastest speed between the stars needs nothing new (it is `fastestMS` of the space body, in m/s). New: the first ramjet trip and the first sail trip to another star (`firstRamjetTrip`, `firstSailTrip`, kept like A's `firstStarTrip`; "ramjet" means the arriving vessel carries a ramjet part, "sail" a light sail).
- **Comms:** the data rate shows in the power panel as "Data rate: N% of full" when the flown vessel goes 1% of c or faster (a warning color below 50%); it is not on the HUD.
- **Tech:** the 9 nodes of section 1.7 cost 32,700 science together.
- **Save format 30:** vessel `dust` (`usedKg` and `doseJM2` by part id, `pathM`), vessel `laserLit`, and the two trip records; program field `staged` (below). Fixture `save-v29-ramjet-cruise.json`.
- **The Gloam fix** (`world/relFlipBurn.ts`): a trip from another star no longer flies today's flip and burn straight from the edge of the target star's sphere. It first flies to a **staging point** on its own side of the star, 3 × the target's orbit from it (1.78×10⁹ m for Gloam, where Cinder's pull is about 0.05 m/s²), takes up a circular orbit of the star there (the same way round as the target), and waits, engines off and on rails, until the target will be within 35° of its own direction at the middle of the leg in. Then it marks the program `staged` and flies today's flip and burn to the target. The wait is at most about one of the target's orbits (2.7 days for Gloam). A ship that comes in closer than the staging point, or a target with no stage inside half the star's sphere, flies as before. Only programs that came from another star take this path. Test: Gloam on the far side, 1 g, reaches Gloam's orbit in 6.8 days from the sphere's edge, never nearer Cinder than 6.2×10⁸ m; without the fix the same test ends as "engines too weak".
- **Dev group "Interstellar drives":** Ramjet at 3% of c (143 t), Sail probe and laser array (a 1 GW station on four plants in a 2,000 km Cradle orbit, an 8.4 kg probe 20 km ahead), Magnetic sail braking into Cinder (115 t at 10% of c), Dust at 20% of c (a shielded and a bare probe; the bare one's nose goes after about 1.7 years). A's "Beam-core to Cinder" ship now has a Whipple Shield on its nose (96 t dry, 784 t full); the dust uses about 130 kg of its ablator on the way out, and the scenario's test now flies on into Gloam's orbit.
- **Tests that leave the medium out:** the R and A tests that measure trip time and propellant with unshielded ships (`antimatterTrip`, `relFlipBurn`, `shipClock`, `shipSystems`, `warpCrew`) use `testSimWithoutMedium()`, the test sim with no `tuning.interstellar`.

**Results:** full tests: 85 failing, 2,024 passing, the same 85 failing tests as the I0 baseline (no new failures). `npm run build` and `npm run typecheck` pass. `npm run flight-check`: no change from the baseline at every step (75 of 107 failing, as before). Fingerprint against I0: only `antimatter-beam-core` (agreed) and R's `relativity-coasting` and `relativity-braking` change; for those two R scenarios the only difference is the new `dust` record on the vessel (their unshielded capsules now take a dust dose above 5% of c; every other part of the world is the same, checked against a sim with no medium). Afterwards (user's yes, 2026-12-15) both R scenarios got a Whipple Shield on the nose and their fingerprints were re-recorded; coasting at half c uses about 200 kg of the shield's 5,000 kg in 154 days and the capsule takes no dust.

**Limits** (also in `docs/handoff.md`): a sail on rails that is not flown is not pushed; bodies do not block beams; dust does not destroy parts of vessels on rails that are not flown (the wear is kept and the part goes when the vessel is next flown); field forces work only between the stars, light anywhere; large hits come from a seeded share per 10¹³ m slot of path; nothing has been seen in a browser.
