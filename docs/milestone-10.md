# Milestone 10: Atmosphere, heat and structure

> **APPROVED 2026-11-20 (the user), in progress.** The user's answers win over everything below: (1) **one milestone, no 10a/10b split** (the steps keep their 10a/10b names only as an order); (2) **a Lumen return needs a heat shield**: the scripted return in `progression.test.ts` gains one, the only sanctioned change to an expected flight there; (3) heat becomes a game rule as a **slider, the heat multiplier (0 to 2)**, plus the failure switches; moving it makes the preset Custom; (4) the user **cannot play-test now**, so balance is tuned by script only and the handoff says so; (5) fairing contents are **hidden from view, but the physics still counts them** (user answer 2026-11-20: contents keep mass and joint loads but add no drag; the fairing takes the heat). All save-format fields change in **one** bump (save 14, blueprint 5).

**Goal:** the air and the rocket's own strength become things to design for: a rocket can be too weak for its own ascent, a fast descent can burn a capsule, and fairings, struts, shields and solid motors become real choices.

## Rules and starting values

### 10a: structure, Mach, new parts
- **Temperature and sound:** each atmosphere gets a temperature profile (`temperatureK` at sea level, lapse rate, floor) in `data/bodies.json`; speed of sound = √(γ R T). Cradle: 288 K at sea level, falling to about 215 K by 11 km, then flat.
- **Mach and transonic drag:** drag coefficient is multiplied by a curve of Mach (`data/tuning.json`): 1.0 below Mach 0.8, rising to about 1.5 at Mach 1.1, falling to about 1.15 by Mach 2.5 and staying. This changes every flight through air.
- **Dynamic pressure:** q = ½ρv² (airspeed). HUD Q readout with max Q for the flight.
- **Joint loads:** each step, for every join in the assembly, the axial force needed to move everything beyond it with the vessel (thrust, drag, and inertial load, as a number of newtons) and the bending from thrust off the axis. Each join has a limit set by the smaller diameter of the two parts it joins (`jointLimitN = k × area`), raised by struts. A join over its limit for more than `breakDelayS` (0.25 s) breaks; the vessel splits there through the existing `splitVessel`. Limits are set so every existing ascent has at least a 2× margin.
- **Struts:** a part joining two columns; adds its limit to the joins it spans. Cheap, light.
- **Fairings, interstages, cargo bays:** procedural shells around parts (diameter and length). Contents are removed from drag and (10b) heat while closed. Real mass and cost (about 12% more than the payload they hide at launch), jettisoned by staging.
- **Drogue chute:** opens higher and faster than the main chutes (Mach and q limits), small drag.
- **Solid motors:** no throttle, no shutdown, fixed burn time, high thrust, low Isp, cheap. Thrust curve from data.
- **Part pressure tolerance:** a part has `maxQPa`; over it for more than `breakDelayS`, it is lost. Starting values leave existing ascents at 40% or less of the limit.
- **Structural preview:** the builder shows the joint-load margin at a stated reference condition (full thrust at sea level, plus drag at 300 m/s at 5 km), not "at max Q".

### 10b: heat
- **Heating:** flux on the part facing the air = `k × ρ^0.5 × v^3` (v relative to the air), in W/m², applied to the face meeting the air (nose-first, tail-first or side, by the angle of attack as drag does).
- **Part temperatures:** each part has heat capacity (mass × specific heat), `maxTempK`, conduction to its neighbours along joins, radiation to space. Over `maxTempK` for more than `breakDelayS`, the part is destroyed. Engines add heat while burning.
- **Heat shields:** procedural diameter; an ablator that wears away (kg of ablator, shown in the builder); while ablator remains, the part holds near its ablation temperature.
- **Hidden parts:** parts inside a closed fairing or cargo bay take no flux; the shell takes it.
- **Warp catch-up (required by the rules):** on rails warp (above the atmosphere, no thrust) each part's temperature cools straight to its radiative equilibrium in one closed-form step per tick (`T(t) = Teq + (T0 − Teq)·exp(−t/τ)`, with τ from heat capacity and radiating area). Physics warp runs the same steps as flight. Ablator and temperatures are stored on the vessel.
- **Plasma blackout notice, re-entry glow, scorch marks:** driven by the real flux and temperatures, nothing invented. (Scorch marks are a per-part drawn value stored with the temperatures.)
- **Rules (game rules, `data/career.json`):** `heatMultiplier` (0 = no heating), `jointFailure` (on/off), `pressureFailure` (on/off). Standard: 1, on, on. Relaxed: 0.5, on, on. Hardcore: 1.25, on, on. Sandbox aids: "no heat damage" and "no structural damage" (proposal D).
- **Tech nodes (about 5):** Struts and fairings; Drogue and decoupler shrouds; Solid motors; Heat shields; Cargo bays and interstages.

## Balance guard

- Existing ascents and the Lumen mission must not overheat or break with default rules. **`mission.test.ts` and `progression.test.ts` must pass with no expected value changed.** If that cannot hold, stop and ask.
- A new `structure.test.ts` flies every starter and test design through its ascent and asserts the largest joint load is under 50% of the limit and the largest pressure is under 40% of the part limit; the same for heat in 10b (largest temperature under 70% of `maxTempK` on ascent).
- **No dominant "everything in a fairing":** fairings add real mass and cost, and parts in one still need to separate. The advisor checks this before the balance is settled.
- **No early-game wall:** the first three launchpad levels' ascents and a Cradle orbit must need no struts, fairings or shields.

## Golden records

The transonic drag rise changes every flight through air. Goldens that fly through air are **re-recorded once, on purpose, after approval**, one file at a time, after `git status` and `COMPARE_GOLDEN=1 npx vitest run` show how large the change is: probably `golden`, `goldenSideParts`, `goldenFreePlacement`, `goldenFree`. `goldenWarp` is checked; it holds only if its flights stay in vacuum (otherwise re-recorded). `goldenRendezvous` and `goldenDocking` (orbit and space) must not change; if they do, that is a bug. The commit says which moved and why.

## Formats

- **Save format 14:** vessel `heat` (per-part temperature, ablator left) and `rules` heating entries; migration from 13 with a fixture of format 13.
- **Blueprint and design format 5:** new part kinds (strut, fairing, interstage, cargo bay, heat shield, solid motor) and their size parameters; every old design loads unchanged. Fixture of format 4.

## Steps

| # | Step | Done when | Physics core / save format | Advisor |
|---|---|---|---|---|
| 10a-1 | Temperature profile, speed of sound, Mach, q readout; data and schema | Readouts match formulas; no drag change yet | data schema | |
| 10a-2 | Transonic drag rise; re-record air goldens | Rise visible in a flight log; only air goldens moved; balance tests unchanged | **Physics core (forces)** | Before |
| 10a-3 | Joint loads and limits; breaking and splitting; structure test over all designs | Loads agree with a hand calculation on a known stack; ascents under 50% | **Physics core (step)** | Before |
| 10a-4 | Struts and the structural preview in the builder | Strut raises a limit; preview matches the flown load at its stated condition | blueprint | |
| 10a-5 | Fairings, interstages, cargo bays | Contents leave drag while closed; jettison works; mass and cost counted | **Blueprint/design 5**; **save 14** | Before |
| 10a-6 | Drogue chute, solid motors, part pressure limits | Each flies in a scripted test; a solid cannot be shut down | save | |
| 10a-7 | Balance, tech nodes, HUD Q bar and max Q, hand checks; **declare 10a** | All tests; golden notes in commit | | Before settling; before done |
| 10b-1 | Part temperatures, flux, conduction, radiation, engine heat | A re-entry heats the facing part; conduction and radiation tested for energy conservation | **Physics core**; **save** | Before |
| 10b-2 | Rails-warp cooling to equilibrium | Cooling through a warp step equals the same time in small steps within tolerance | physics core | |
| 10b-3 | Heat shields and ablator | A shielded capsule survives the Lumen return (if so decided) | blueprint | |
| 10b-4 | Heat in the rules and Sandbox aids; blackout notice, glow, scorch marks | Rules switch heat and failure off; glow follows temperature | save | |
| 10b-5 | Balance, tech nodes, hand checks; **declare 10b** | Balance tests unchanged (or changed with the Lumen decision) | | Before settling; before done |

Each step: tests and build, one commit, a look in the browser for anything visible, a decision line in `docs/decisions.md`.

## Hand checks (to start at 56 in `docs/handoff.md`, written as steps are built)

Fly a starter ascent and watch Q peak; break a rocket by overloading a weak join and see it split there; fly one rocket with and without struts; hide a payload in a fairing and compare drag; fly a drogue then main chutes; fly a solid booster; re-enter a capsule at Lumen speed with and without a shield; check the glow against the readout.

## Before calling a sub-milestone done

All tests and the build pass; no expected value in `mission.test.ts` or `progression.test.ts` changed (except as the questions below decide); the golden changes are explained; hand checks written; advisor review done; `docs/handoff.md`, `docs/design-status.md`, `CLAUDE.md` and `docs/decisions.md` updated.

## Questions for the user (recommendations first)

1. **Split into 10a and 10b?** Recommended: yes, with 10a committed and usable before 10b starts.
2. **Should a Lumen return (3.3 km/s) need a heat shield?** Recommended: **yes, but a cheap, light one that unlocks early in 10b**, so Lumen is the first place heat matters. If yes, the scripted Lumen return in `progression.test.ts` gains a shield (the one deliberate change to that test). If no, heat matters only for steep dives and later planets.
3. **Rules:** heating multiplier, joint failure and pressure failure as listed, plus Sandbox "no heat damage" and "no structural damage"? Recommended: yes.
4. **Can you play-test before the balance is settled?** Hand checks 8 and 55 (a career by hand; science and funds) were never done. Recommended: play for a short session before step 10a-7, so the new numbers are tuned against a game that has been played.
5. **Fairings for every design?** Recommended: parts are only hidden when a fairing is placed around them and closed; no automatic fairings.


## Built notes (2026-11-20)

All of the plan's items are now built, some in a reduced form (noted).

| Step | State |
|---|---|
| 10a-1 Temperature profile, speed of sound, Mach, Q | **Built.** Cradle 288 K, 6.5 K/km, 215 K floor; `airFlow` helper; HUD row with max Q. |
| 10a-2 Transonic drag; re-record air goldens | **Built.** Curve 1 / 1.4 at Mach 1.1 / 1.12 / 1.1; not applied to open parachutes. Five records and one old-format after-record re-recorded. |
| 10a-3 Joint loads, breaking | **Built.** Core-column joints and radial decouplers carry loads; a joint or the part leading into the air over its limit gives way and the vessel **splits there** (the child side flies off as debris; the root part going destroys the vessel); a lost fairing just burns off. Reduced: no delay before a joint breaks, no bending, parachute drag counted at the leading end. |
| 10a-4 Struts, structural preview | **Built.** A strut touching the core and a side column adds 600 kN to that radial joint (limit 1 MN). The engineer's panel shows the worst joint at full thrust at sea level plus drag at 300 m/s at 5 km (`structurePreview`). |
| 10a-5 Fairings | **Built.** An overlay part with a size of its own; parts wholly inside it add no drag and take no heat (the fairing does both), and keep their mass and joint loads. Jettisoned by the stage key. Not built: interstages and cargo bays as separate parts (a fairing around an interstage does the same job); the builder draws a fairing as a plain shell; staging through a docked or sideways vessel does not drop a fairing. |
| 10a-6 Drogue chute, solid motors, pressure limits | **Built.** Drogue: opens by itself below 9 km, slower than 400 m/s, while the vessel is armed, and stays out for the main chutes (state `drogueAtS`). Solid motor: a fixed-size tank and an engine in one part (600 kN, Isp 250/225 s, 5 t of propellant, about 20 s): no throttle, no shutdown, draws only on itself and nothing draws on it. Per-part `maxQPa` exists (nose cone and heat shield 3 MPa; default 1.5 MPa). |
| 10b-1 Part temperatures, flux, cooling, engine heat | **Built** (the leading part, a burning engine heats its own part; no conduction between parts, one cooling time constant). |
| 10b-2 Rails-warp cooling | **Built** as a stored last-update time and closed-form decay. |
| 10b-3 Heat shields and ablator | **Built.** A Lumen return needs one (tested both ways). |
| 10b-4 Rules, blackout, glow, scorch | **Built.** Heat slider 0 to 2 and structure switch in the rules; plasma blackout notice in the HUD (flux over 5 MW/m², Lumen-class returns); the hull glows toward orange-red with the hottest part's temperature and darkens as a shield's ablator wears. |
| Tech nodes | Four: Heat shields, Drogue chutes, Solid motors, Struts and fairings. |
