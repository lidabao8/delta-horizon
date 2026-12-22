# Milestone T: The other targets

> **Built, and merged into `main` by 2026-12-16.** The status, branch and test figures below are from when it was written.

**Status:** plan, written 2026-12-15 from `docs/archive/milestone-t-prompt.md` and `docs/plan-interstellar.md` (milestone T). **Approved by the user on 2026-12-15: "dont add tides, add everything else"** (all recommended answers in section 6 except tides, which are left out; the total-science cap is removed). Branch `claude/milestone-t`, **based on `claude/milestone-i` at 6eca53f** (the Whipple Shields on R's two coasting scenarios; R, A and I are not merged into `main`).

**What it adds:**
- **the Twins**, a binary: the star **Kindle** with **Spark** orbiting it (a star whose parent is a star), and one planet round each
- **Lantern**, a neutron star (a pulsar): a sweeping pulsar beam that heats, measurable time dilation in low orbit (no tidal loads: the user left tides out)
- **the Maw**, a black hole: an event horizon (crossing it loses the ship), an accretion disk and lensing (drawn), strong time dilation near the horizon; orbits stay Newtonian
- **gravitational time dilation** on the ship clock, joined to R's speed factor
- science for each target, records, a dev group "Other targets", save format 31

**What it does not add:** the final tech-tree pass (X). No new parts or tech nodes.

Numbers below were worked out with a short script from the formulas given (not yet flown in the game); the build checks each one in a test.

---

## 1. How it works

### 1.1 The new bodies

All four sit in the space body at fixed positions, far from the line Halcyon–Cinder (Cinder is at 36.9° from Halcyon; the new targets are at 143°, 233° and −53°).

| Body | Kind | Position (m) | Distance from Halcyon | μ (m³/s²) | Radius | Sphere | Spin | Light |
|---|---|---|---|---|---|---|---|---|
| **Kindle** | star (Twins A, white) | (−6.4×10¹⁵, 4.8×10¹⁵) | 0.85 ly | 2.0×10¹⁸ (1.5 Halcyons) | 110,000 km | 3×10¹² m (data) | 30 days | luminosity 6, 8,500 K |
| **Spark** | star (Twins B, orange), orbits Kindle | a = 5×10¹¹ m, e = 0.1 | (in Kindle's sphere) | 8×10¹⁷ (0.6 Halcyon) | 50,000 km | 3.5×10¹¹ m (formula) | 20 days | luminosity 0.4, 4,800 K |
| **Lantern** | neutron star (pulsar) | (−1.2×10¹⁶, −1.6×10¹⁶) | 2.1 ly | 1.86×10¹⁸ (1.4 Halcyons) | 10 km (question 3) | 1×10¹² m (data) | 1.0 s | luminosity 0.0005, 600,000 K (blue-white point) |
| **the Maw** | black hole | far: (6×10¹⁷, −8×10¹⁷); near: (6×10¹⁶, −8×10¹⁶) | 106 ly or 10.6 ly (question 1) | 1.327×10²⁶ (10⁸ Halcyons) | horizon 2.95×10⁹ m | 1×10¹⁵ m (data) | none | none (the disk glows, drawn only) |

- Spark orbits Kindle in 50 years (period from Kindle's μ, patched conics as for any moon). Its sphere by the usual formula is 3.5×10¹¹ m.
- Planets (question 2):
  - **Tinder**, round Kindle at 2.5×10¹⁰ m (204-day year): rocky, landable, thin air, hot dayside. Radius 500 km, surface gravity 6 m/s².
  - **Soot**, round Spark at 1.5×10¹⁰ m (149-day year): dark, airless, landable. Radius 300 km, surface gravity 3 m/s².
  - Both well inside their star's reach: Kindle's planets must stay inside 1×10¹¹ m (Spark's periapsis minus its sphere); Spark's inside its 3.5×10¹¹ m sphere.
- **Distance check:** the nearest any new sphere comes to an existing straight path (Halcyon–Cinder) is more than 5×10¹⁵ m. A test checks that the line from Halcyon to Cinder, and every existing scenario's coast, misses every new sphere.
- **Precision:** at the far Maw (10¹⁸ m) float64 resolves 128 m between the stars; inside the Maw's sphere positions are relative to the Maw (4.8×10⁻⁷ m at the horizon). The renderer already draws relative to the camera; the stellar map gets a test at 10¹⁸ m.

### 1.2 The binary (a star whose parent is a star)
- `starOf` already returns the first star walking up the tree, so a vessel round Spark belongs to Spark, and round Kindle to Kindle. The places that assume one star per system, and what changes, gated so Halcyon's and Cinder's systems take today's code:
  - **Light and heat:** `power/sunlight.ts` uses `starOf`. In the Twins it adds the other star's light (the sum of both fluxes, each with its own color). At Soot, Kindle adds about 1.4% to Spark's light; at Tinder, Spark adds under 0.1%. Mostly the second sun is seen, not felt.
  - **Boil-off:** uses the same summed flux.
  - **Spheres and events:** Spark is an ordinary child of Kindle, so entering and leaving its sphere is today's patched-conic code (Kindle has mass, unlike the space body). No new event kind.
  - **Stellar map:** draws Spark at its moving position (`bodyRootStateAt`), not a fixed one; the two show as one point until zoomed in, labeled "the Twins".
  - **Trip program:** a trip to Spark or Soot arrives in Kindle's sphere and then needs Spark's; see 1.8.

### 1.3 Gravitational time dilation (question 4)
- **Rule:** on a body flagged `compact` (Lantern, the Maw), a vessel's clock runs at

  $$\frac{d\tau}{dt} = \sqrt{1 - \frac{r_s}{r}} \cdot \frac{1}{\gamma}, \qquad r_s = \frac{2\mu}{c^2}$$

  the exact Schwarzschild factor for a clock held at r, times R's speed factor (γ from proper velocity). This is the product form, not the weak-field sum: it stays between 0 and 1 all the way down and reaches 0 at the horizon. It treats the speed as measured on the spot, which is the plan's Newtonian approximation.
- **Where it applies:** only inside the sphere of a `compact` body. For comparison, the factor everywhere else:
  - Cradle's surface (Cradle plus Halcyon): 1 − 1.05×10⁻⁹, about 91 microseconds a day
  - Halcyon's surface: 1 − 2.1×10⁻⁷
  - Applied there, every vessel of today's game would gain a `clockLagS` and every fingerprint and save would change, so it is **not applied** in Halcyon's, Cinder's or the Twins' systems.
- **Catch-up:** physics steps add (1 − rate)·dt with the rate from the RK4 stages (as R's lag). On rails, the rate depends only on r and the speed, both functions of position on the conic, so a tick is integrated with Simpson's rule on 8 sub-points along the arc (a tick in a 10⁸× warp can cross a whole tight orbit; the sub-points sample the true anomaly evenly, not the time). A test compares it with a fine numerical integral on circular and eccentric orbits.
- Warp follows the crew, as R decided: deep warp near the Maw counts crew time.

### 1.4 Motion near Lantern and the Maw (orbits stay Newtonian)
- R's relativistic step (proper velocity u, dr/dt = u/γ) and rails (Kepler) disagree in a gravity well above 1% of c. Near Lantern that happens only inside about 200 km (below that, orbits are slower than 1% of c); near the Maw everything is relativistic.
- **Rule inside a `compact` body's sphere:** the vessel moves by plain Newton in its state velocity (dr/dt = v, dv/dt = g + push), the same as rails, so the one event finder, the map prediction and physics agree and orbits are exact conics (no precession, no innermost stable orbit). The state velocity is read as proper velocity for the clock and the readouts, so the speed shown is v/√(1 + v²/c²) and stays under c. Crossing the sphere keeps the same number, so there is no jump on entry or exit.
- The Maw's and Lantern's info cards say plainly that orbits are Newtonian.

### 1.5 Tides (left out)
- **Left out by the user (2026-12-15):** no tidal loads near Lantern or the Maw, and no tidal trap failures. For reference, the plan's numbers were: a 100 t, 30 m ship would break inside 247 km of Lantern, and A's beam-core ship's traps would go at 720–980 km. Lantern's dangers are its beam and its surface.

### 1.6 The pulsar beam
- Two opposite beams along Lantern's magnetic axis, turning with its 1.0 s spin, each 10° wide (5.6% of each turn spent in a beam). Peak flux 1×10⁸ W/m² at 1,000 km, falling with the square of the distance, cut off at 1×10¹¹ m. A part in the beam takes the flux on its side facing Lantern through the existing heat code (as Ember's surface heat).
- Average over a turn: 5.6 MW/m² at 1,000 km (destroys anything), 56 kW/m² at 10,000 km, 560 W/m² at 100,000 km. The numbers get checked against part heat limits in T6 and may be tuned there (said in the report).
- **Catch-up, closed form:** over a step from t₁ to t₂ the time in the beam is the overlap of the beam's sweep with the vessel's direction from Lantern: whole turns give 5.6% of the time, and the partial turn is worked out exactly from the two angles. A 1/60 s physics step therefore never misses a beam that passes between samples. In rails warp the average flux over the tick is used (the heat code already takes an average flux over a tick).

### 1.7 The Maw
- **Horizon:** the Maw's `radiusM` is its horizon radius, so the existing impact search (a conic against a sphere, on rails and in the map) finds the crossing, and physics contact finds it in flight. Crossing destroys the vessel with its own message, "lost beyond the Maw's event horizon", and the HUD's last readout shows the crew and home clocks at that moment. Between the stars the only way in is through the Maw's sphere (`spaceEvents.ts`, unchanged), so deep warp stops at the sphere first.
- The Maw is heavy (10⁸ Halcyons) so that its horizon is large (2.95 million km) and its tides, if they were ever modeled, would be gentle there (0.31 m/s² across 30 m).
- **Accretion disk:** drawn as a glowing ring from 3 to 12 horizon radii. In 2D every orbit lies in the disk's plane, so a disk that heated would close the tight orbits (question 6, recommended: drawn only, no heat, no medium).
- **Lensing:** a Pixi filter around the Maw in the flight view and the map, bending the starfield and the disk's far side into a ring (an approximation drawn for looks, not a ray trace). Drawn: the dark disk of the horizon, the photon ring, the bent disk. Not drawn: lensed images of ships or other bodies.
- **Time near the horizon** (circular orbits, the rule of 1.3; the shown speed is under c):

  | Orbit radius | Height above horizon | Clock rate | 1 hour on the ship is, at home |
  |---|---|---|---|
  | 10 r_s | 26.6 million km | 0.926 | 1.08 h |
  | 3 r_s | 5.9 million km | 0.756 | 1.3 h |
  | 1.1 r_s | 295,000 km | 0.25 | 4 h |
  | 1.01 r_s | 29,500 km | 0.081 | 12 h |
  | 1.0001 r_s | 295 km | 0.0082 | 5 days |
  | 1.000001 r_s | 3 km | 0.00082 | 51 days |
  | 1.00000001 r_s | 30 m | 0.000082 | 1.4 years |

  So "an hour can be years" holds only within about 30 m of the horizon (a rails orbit can sit there exactly; a flown one at 60 Hz would need care: risk 1). A more playable band is 3 km to 300 km: an hour is days to weeks.

### 1.8 What Milestone I left for T
- **Arrival staging** (3 × the target's orbit from the star): works for Tinder (stage at 7.5×10¹⁰ m, inside Kindle's 3×10¹² m sphere). For **Soot** the trip enters Kindle's sphere, so the program aims for Spark first: it flies to Spark's sphere as its target, then stages at 4.5×10¹⁰ m from Spark. For **Lantern and the Maw** (no planets) the trip ends in a circular orbit at a new data value `arrivalOrbitM`: Lantern 1×10⁸ m (beam average 280 W/m² there), the Maw 10 r_s (2.95×10¹⁰ m). From there the player flies in.
- **Medium, field drives and dust** stay in the space body only (question 6): none in the Twins', Lantern's or the Maw's spheres, as in Cinder's. So ramjets and magnetic sails do their work before the sphere.
- **Laser beams not blocked by bodies:** doesn't matter here (arrays stay at home).
- R's two interstellar scenarios: already shielded on 6eca53f; nothing more.

### 1.9 Science
- New entries in `data/career.json` (well above Cinder 12/8 and Gloam 14 landed; the space body pays 500/900):

  | Body | Sponsor × | Situations |
  |---|---|---|
  | Kindle | 6 | lowSpace 30, highSpace 15 |
  | Spark | 6 | lowSpace 30, highSpace 15 |
  | Tinder | 12 | landed 40, lowAir 25, highAir 25, lowSpace 25, highSpace 18 |
  | Soot | 12 | landed 45, lowSpace 28, highSpace 18 |
  | Lantern | 15 | lowSpace 1,500 (below 2,000 km), highSpace 1,100 |
  | the Maw | 20 | lowSpace 4,000 (below 10 r_s), highSpace 1,800 |

- Lantern and the Maw beat the open space around them so a trip is worth it. Checked with `npm run science-table`. The experiments test capped the whole game's science at about 1.31 × the tree's cost; the user removed that cap (2026-12-15), so T9 takes the cap check out of the test.

### 1.10 Records
- First visit to the Twins, to Lantern and to the Maw (vessel inside the sphere), with ship and home time.
- Closest approach to the Maw, in horizon radii.
- Largest clock gap: the most any crewed vessel's clock has fallen behind home.

### 1.11 Saves
- **Format 31:** the new records (`firstTwins`, `firstLantern`, `firstMaw`, `closestMawRatio`, `largestClockGapS`). Migration 30 → 31 adds nothing (absent = none). A format 30 fixture is added. No vessel state changes (the clock still lives in `clockLagS`).

### 1.12 Reference trips (flip and burn, 1 g unless said)

| Target | Drive | Top speed | Ship time | Home time | Mass ratio @0.6c |
|---|---|---|---|---|---|
| the Twins (0.85 ly) | A's beam-core, 1 g | 0.72c | 1.75 y | 2.0 y | 20 |
| the Twins | beam-core, 0.3 g | 0.47c | 3.3 y | 3.4 y | 5.4 |
| Lantern (2.1 ly) | beam-core, 1 g | 0.88c | 2.65 y | 3.56 y | 96 |
| Lantern | beam-core, 0.3 g | 0.66c | 5.1 y | 5.6 y | 14 |
| the Maw, near (10.6 ly) | I's ramjet + magnetic sail, ~1,150 t | ~0.98c | ~4 y | 9–12 y | none (no fuel) |
| the Maw, near | rocket at 1 g, for scale | 0.988c | 4.9 y | 12.4 y | 5,000 |
| the Maw, far (106 ly) | ramjet at about 1 g | 0.9998c | ~9 y | ~108 y | none |

- Laser sails: flybys only (nothing to brake them at the target).
- So: beam-core reaches the Twins and Lantern; only the ramjet reaches the Maw.

## 2. Flight and balance impact (expected)
- **Flight-sensitive:** bodies, orbit/sphere code, the flight step (motion near compact bodies), the ship clock, heat (pulsar), saves. Every new path runs only for a new body (`compact`, a star whose parent is a star, or the Twins' light), so `npm run flight-check` should show **no change** at every step, and `npm run bench:fingerprint` should match the start for every scenario.
- **Balance-sensitive:** science multipliers for new bodies only; no existing value changes. Science-table totals rise (question 7).

## 3. Steps
- **T0** baselines: `npm install`, full `npm test` (list of failing tests saved), `npm run flight-check`, `npm run bench:fingerprint`.
- **T1** body data: schema (`compact` block with kind, `pulsar` and `arrivalOrbitM`; a star may have a star as parent), the five bodies in `data/bodies.json`; tests: positions, spheres, no existing path enters them, Spark's orbit on rails. Flight-check.
- **T2** the binary: two lights (`power/sunlight.ts` → small `power/starLights.ts`), boil-off, Spark on the stellar map; tests: a planet of Spark on rails and in physics, sphere crossings Kindle ↔ Spark. Flight-check.
- **T3** gravitational dilation: `math/gravDilation.ts`, `shipClock.ts` (`lagRateAt` takes the position for compact bodies), the rails catch-up; tests against the closed form, combined with speed, no clock change elsewhere. Flight-check, fingerprint.
- **T4** motion near compact bodies (1.4); tests: rails and physics agree on a 1.01 r_s orbit, speed readout under c, no jump at the sphere. Flight-check.
- **T5** tides: left out (user, 2026-12-15).
- **T6** pulsar beam: `world/pulsarBeam.ts`, heat; tests: time in beam over a step and over a 10⁸× tick against the closed form. Flight-check.
- **T7** the horizon: lost vessel, message, map and warp stop; tests on rails, in physics and arriving from deep warp. Flight-check.
- **T8** drawing: the Twins and Spark on the map, Lantern's beam, the Maw's disk and lensing filter (`render/.../lensingFilter.ts`), info cards. Not seen in a browser unless one is available.
- **T9** science, records, trip arrival (`arrivalOrbitM`, Spark staging), save format 31 with fixture; `npm run science-table`.
- **T10** scenarios, dev group "Other targets": arriving at the Twins; low orbit round Lantern with its clock against home; a ship in the pulsar beam; a tight orbit round the Maw; one crossing the horizon.
- **T11** full tests, build, docs (handoff, decisions, CLAUDE.md, umbrella plan), `docs/archive/milestone-x-prompt.md`.

Each step commits and pushes once its tests pass and it type-checks, with the flight-check result in the message.

## 4. Risks
1. A flown orbit within metres of the Maw's horizon: RK4 at 60 Hz carries a tiny radial error per orbit, which can cross the horizon. Physics tests will measure it; if needed, a vessel coasting there drops to rails (exact).
2. The lensing filter and disk are new kinds of drawing; not seen in a browser (as for A and I).
3. A ship arriving at the Maw at high speed: the 10⁸× deep warp must stop at the sphere first (it does today for Cinder).

## 5. Left for later
- Pulsar planets, the Maw's companions, relativistic orbits (precession, innermost stable orbit, photon sphere) and lensed images of ships.

## 6. Open questions

Asked 2026-12-15. **Answered the same day:** "dont add tides, add everything else": every recommendation below is taken, except that tides are left out (question 5 falls away), and the total-science cap is removed (question 7).

1. **The Maw's distance:** near (10.6 ly) or far (106 ly)? *Recommended: far* (the umbrella plan's choice): only the ramjet gets there, about 9 years for the crew and 108 at home.
2. **Names and planets:** the Twins' stars **Kindle** (the bigger, white) and **Spark** (orange), fitting Cinder and Lantern; planets **Tinder** (round Kindle, thin air, landable) and **Soot** (round Spark, airless, landable). *Recommended: as named.*
3. **Lantern's radius:** real 10 km, or scaled? *Recommended: real 10 km* with 1.4 Halcyons of mass. Surface gravity 1.9 billion g, escape speed 6.4% of c, clock at the surface 0.998. The beam and the surface are the dangers.
4. **Gravitational time dilation:** everywhere or only near Lantern and the Maw? *Recommended: only inside their spheres.* Everywhere it is under 10⁻⁶ and would change every existing vessel's clock.
5. **Tides set off Penning traps?** *Recommended: yes.* **Answered: no tides at all.**
6. **The Maw's disk and the new systems' medium:** *Recommended:* the disk is drawn only (no heat, no medium), and none of the new spheres has an interstellar medium (as Cinder's).
7. **Science multipliers** as in 1.9 (Lantern 1,500/1,100, the Maw 4,000/1,800). *Recommended: yes*, and if the experiments cap fails I ask before changing anything. **Answered (user, 2026-12-15): yes; breaking the total-science cap is fine, and the cap is removed from now on** (T9 removes the cap check from the experiments test).
8. **Pulsar beam:** 1 s spin, two 10° beams, 1×10⁸ W/m² at 1,000 km. *Recommended: yes*, tuned in T6 against part heat limits if needed (said in the report).
9. **The Maw's mass:** 10⁸ Halcyons (horizon 2.95 million km), so ships survive the dive and only the clock suffers. *Recommended: yes.*
10. **Motion near compact bodies:** plain Newtonian orbits there, with the speed shown as proper velocity (1.4), so rails and flight agree. *Recommended: yes.*

## 7. As built (2026-12-15)

Built on `claude/milestone-t` (from `claude/milestone-i` at 6eca53f) in steps T0–T10, one commit each (T3 and T4 together; T5, tides, left out by the user). Where the build differs from sections 1–4:

- **No tides** (the user: "dont add tides, add everything else"): no tidal loads, no tidal trap failures, no tidal scenario.
- **No science cap to remove.** The experiments test never capped the whole game's science; it has only a floor (the whole game must hold more than 1.25 × the tree). Nothing was taken out. After T9 the game offers about 370,000 science against a tree of about 60,000 (Lantern 84,800 and the Maw 194,400 of it).
- **Speed at the sphere's edge:** entering Lantern's or the Maw's sphere, the state velocity is converted to proper velocity (and back on leaving), so the shown speed does not jump (section 1.4 said the same number would be used).
- **Rails clock catch-up** near compact bodies samples the arc with 64 or more points evenly in anomaly, not 8 (8 was not close enough to the fine integral on eccentric orbits).
- **Physics near compact bodies** is capped at 600 steps a tick (the crew's clock is very slow near the horizon, and warp follows the crew).
- **Lensing:** drawn with plain shapes, not a Pixi filter: the Maw's shadow (2.6 r_s), the photon ring, a faint ring of starlight and the disk bands (3 to 12 r_s); Lantern's two beams as faint wedges (hidden when the frame step is over 0.1 s or flashing is reduced). No bent images of the starfield or the disk's far side. The plain shapes avoid a new shader (the engine light shader has never been compiled, and a shader that fails to compile can blank the screen).
- **Arrival circle at Lantern and the Maw** (`flipBurn.ts arrivalM`): the larger of the data `arrivalOrbitM` and √(10 μ / a) for the ship's push a, at most half the sphere. A 1 g ship ends at about 1.4×10⁹ m from Lantern and 1.2×10¹³ m from the Maw (not 10⁸ m and 10 r_s): a straight-line approach cannot brake against a pull stronger than about a tenth of its push, and a test ship that tried was roasted by Lantern's beams. Stars with an arrival orbit can now be targets of the trip program; Soot's trip aims at Spark's sphere first.
- **Records** as planned, plus the save format 31 fixture `save-v30-shielded-cruise.json`.
- **Dev group "Other targets"** (five scenarios, the dev rocket with its first stage gone):
  - Arriving at the Twins: 2,000 km/s, enters Kindle's sphere after about 13.5 minutes.
  - Orbit round Lantern: 20,000 km out (not "low"), one turn in 7 minutes at 305 km/s, the clock 0.134 s slow each day; at 6,000 km and below the beams take the dev rocket's Decoupler, so a low orbit cannot be held by it.
  - In Lantern's beam: 6,000 km; at top rails warp the warp stops for the heat after 8.6 minutes; at 1× the Decoupler is lost after 8.8 minutes.
  - Tight orbit round the Maw: 2 r_s, 0.447c as shown (proper velocity c/2), one turn in 248 s of home time, 1 day aboard is 1.58 days at home.
  - Falling into the Maw: from rest at 3 r_s, lost at the horizon after 73 s of home time (51.5 s on the ship).

**Results:** full tests: 85 failing, the same 85 as the T0 list (`docs/archive/milestone-t-test-failures.txt`); one more failed in the first full run (British "centre" in two new scenario texts) and was fixed. `npm run build` and `npm run typecheck` pass. Fingerprint: 0 of the 910 existing runs changed at every step; T10 adds 70 runs for the new scenarios. `npm run flight-check`: no change at T1–T8; from T9, 74 of 107 failing instead of 75: `treePacing` ("the tree outgrows Cradle and Lumen") now passes because the new bodies add science. No new failure. No baseline was saved.

**Limits** (also in `docs/handoff.md`):
- Nothing of T has been seen in a browser: the Twins' second light, the Maw's look, Lantern's beams on the map and in flight, the info cards, the records screen and the new scenarios.
- Inside Lantern's and the Maw's spheres, batteries, boil-off and other pools drain on home time, not ship time (the Newtonian segment does not pass the clock rate on).
- Only rails warp stops for the pulsar's heat; the slower physics warps (and 1×) do not, so a part can be lost without a stop.
- Burn warp's tick does not run the pulsar catch-up for other vessels on rails.
- While a ship was roasting near Lantern, the same part's `partLost` event fired on many steps before the vessel was destroyed; not looked into.
- Lantern's low-space science (below 2,000 km) is inside the beams' danger zone: a crewed capsule lasts about 22 minutes at 2,000 km.
