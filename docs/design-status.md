# Design status

> **Out of date in many places** (mostly written by 2026-11-20). For what exists now, read `docs/handoff.md`. Use this only to see how a section of `DESIGN.md` was once judged.

What of `DESIGN.md` exists, section by section, first written 2026-11-14 and updated in places through Milestone 10 (2026-11-20); lines not touched since may be out of date, so check `docs/handoff.md` for the current state. **Built**, **partly built** or **not built**, with one line on what exists. `CLAUDE.md`'s decisions override `DESIGN.md` where they differ.

## 1. Design pillars

- Easy to start, deep to master: **partly built.** Tutorial, hints and a starter rocket; the deep systems (heat, crew, resources) are not built.
- The numbers are the gameplay: **built.** Engineer's panel and HUD readouts come from the same sim code.
- Fun before realism: **built.** Tuned values throughout (parachute, steering limits, 1/10 scale).
- Each era changes the game: **not built.** Only Era 0–2 content exists (two bodies, ten parts).
- Infrastructure builds up: **not built.**

## 2. Vehicle Assembly

- Side-view grid, snapping stack: **built.** Stacking in columns, side nodes on tanks and the capsule, side columns on radial decouplers.
- Surface-mounted small parts: **not built.**
- Procedural tanks: **built** (0.6–2.5 m × 0.5–12 m; the agreed cap is 5 m). Heat shield: **built** (procedural diameter, ablator). Procedural fairings: **built** (Milestone 10, an overlay shell; interstages and cargo bays are not separate parts). Struts, drogue chute and solid motors: **built.** Nose cone: **built** (fixed size).
- Solids of revolution for mass and drag: **built.**
- Mirror symmetry, side boosters: **built** (Milestone 3): mirrored pairs, one-sided parts with symmetry off, crossfeed through radial decouplers, several engines, thrust torque when off-centre. Drawn in flight (Milestone 3b): side columns on the correct side, legs that swing out and in, a plume for every burning engine, dropped boosters as debris. The HUD shows the legs and warns when they are stowed close above the ground.
- Builder interactions (Milestone 5a): **built.** Drag and drop only; a part let go away from the rocket stays loose (grayed out) on the table; lifting a part takes everything beyond it (Alt copies); the capsule slides the whole rocket; right-click part menu; parts grid with pictures; tank size snapping setting; fuel flow arrows; a Δv budget for Cradle and Lumen; docking port marks. Free placement (main parts hanging from the side of a tank or capsule, no decoupler) and the scalable nose cone (5b): **built.**
- Decouplers and radial decouplers: **built.** Landing legs that deploy and stow: **built** (in a career from Milestone 3b). Docking ports, stack and side: **built** (Milestone 7: placed with the builder as it is, open face drawn; docking end to end and side by side; a docked vessel is one vessel and every part works, turned partners included; undocking; control from either capsule; refuelling by pumping across a dock). RCS blocks: **built** (Milestone 7a). Struts, fairings, cargo bays: **not built.**
- Undo and redo: **built.**
- Per-engine thrust limit: **built.**
- No wings or lift: **built** (by design).
- Engineer's panel: **mostly built.** Δv, TWR, burn time per stage (burn segments for boosters), vacuum and sea level, TWR on a chosen body, total mass, cost in a career, CoM (full and empty) and CoT markers (for a stage chosen in the staging list) with an off-centre warning, drag-and-drop staging, an engine's drain order. Not built: a fuel flow map drawn on the rocket, structural load preview, part count limits.
- Part damage (stress, heat, impact tolerances, joint loads): **partly built.** Since Milestone 10 core-column joints carry loads (thrust, drag) against a strength per face area and the part leading into the air has a dynamic-pressure limit; over either, the vessel splits there (the part and what hangs beyond it fly off as debris). Touchdown speed tolerance per part; since Milestone 7b vessels collide part by part and a part hit faster than its tolerance breaks its vessel.

## 3. Flight physics

- Patched conics, spheres of influence, rails warp: **built.**
- Elliptical planet orbits, retrograde moons: **not built** (Lumen orbits circularly; no planets).
- 1/10 scale, real surface gravity, rotating bodies: **built.**
- Atmosphere profiles: **partly built.** Exponential density and pressure; no temperature profile.
- Drag by shape and attitude: **built** (end-on and side-on, per-part coefficients).
- Mach effects, Q bar and part failure: **not built.**
- Thermal: **partly built (Milestone 10).** The part leading into the air heats (v³√ρ with an extra power of speed), parts keep temperatures that cool in closed form, a heat shield's ablator absorbs heat, a part over its limit is lost (the vessel is destroyed); the game rules have a heat multiplier. Engines heat their own parts, plasma blackout is a HUD notice, the hull glows and scorches. Not built: conduction between parts.
- Isp versus pressure: **built.** Nozzle expansion as separate engines (the vacuum engine): **built.**
- Realism toggles (limited ignitions, gimbal, spool-up, boil-off): **not built.**
- Electricity (Milestone 9): **built.** Batteries, body-mounted cells and a deployable array (opens in vacuum), a fuel cell; solar power falls with the square of the distance from Halcyon and is zero in a body's shadow; a probe core draws power and with none cannot steer, run SAS or send science; capsules have a built-in battery. RTGs, reactors and dust storms are not built (dust storms are cut).
- Probes (Milestone 9): **built.** A probe core is a command part with no crew; "First satellite" and "First relay" milestones.
- Control: **partly built.** Capsule reaction wheels (limited to a turn-rate range); SAS hold, prograde, retrograde (orbit or surface), maneuver, and since Milestone 7a radial out, radial in, target and anti-target. RCS blocks (Milestone 7a): translation on the arrow keys, and extra torque when steering by hand (never for SAS). Propellant pumped between tanks by hand. Not built: gimbal (asked for by the user in Milestone 7b; not yet placed in the roadmap), autopilots. In flight (Milestone 7b) a right click on a part shows a menu: a tank's propellant and the pump, an engine's status, Isp, thrust limit and an off switch, a port's Undock, a capsule's Control from here.
- Flight readouts (Milestone 4a): **built.** Δv left in the stage and the vessel (vacuum and at the pressure around it), time to impact, and the latest braking start, as pure readouts the HUD shows. Autopilots stay deferred: the readouts say when, the player burns.

## 4. Navigation and map

- Maneuver nodes with prograde and radial handles: **built.** Since Milestone 4b also a node panel (fine steps by button and mouse wheel, moving by seconds or whole orbits, the orbit or encounter after the burn, delete), clearer handles, and a menu on a click on the path (place the node, or warp there). Since Milestone 7a several chained nodes per vessel, each planned on the path the one before leaves.
- Targets (Milestone 7a): **built.** A vessel or a body, chosen on the map or with a key; a target strip and a dial marker; the target's orbit and the closest approach to a target vessel drawn on the map and given in the node panel.
- Upcoming events (Milestone 7a): **built.** Every flight's next change of sphere, entry into air, impact and burn, on the map and in the tracking station, with warp to each (another vessel's events from the tracking station).
- Warp to a point: **built** (Milestone 4b): to the node, a clicked point, the next apoapsis or periapsis, or the next change of sphere of influence; stopped first by the flown vessel's earlier events. Warp levels since Milestone 7a: physics 1–16×, rails from 100×.
- Encounter prediction and closest-approach marker: **built.** Gravity-assist previews: **not built.**
- Transfer window planner: **partly built.** A Lumen helper (Milestone 4b) marks the next window from a roughly circular orbit around Cradle and places the node for it; the planner for every body is Milestone 12.
- Aerobraking and aerocapture predictions: **not built.**
- Comm network overlay: **built (Milestone 9).** Range, line of sight (a body in the way), relays; the map draws the links in use as lines and the flight HUD has a Link row. No signal delay (cut); a lost link never stops control, only the sending of science.
- Two map scales: **partly built.** One map that zooms from the vessel to Cradle and Lumen; there is no star system.

## 5. The home system

- Cradle and Lumen: **built.** Halcyon (the root star), Ember, Vesper, Pip, Rust with Flint and Ash: **built (Milestone 11): the bodies, the system map (N key), warp to 1,000,000×, Ember's day-side heat, Vesper's crushing air, Rust's thin air, milestones and science values.** Sunlight falling with distance, and shadow, are **built (Milestone 9)**; dust storms are cut. The Shards, Hearth, Titanus, Aster and the outer reaches: **not built** (the Shards and Hearth were declined by the user).

## 6. Career systems

- Funds and Science: **built.** Reputation: **not built.**
- Contracts: **partly built.** Eight fixed milestones with rewards; no offered or generated contracts (tourism, satellites, rescue, survey, stations).
- Facilities: **partly built.** Launchpad mass limit with upgrades; the tracking station exists as a place. VAB limits, astronaut complex, R&D upgrades, deep-space network: **not built.**
- Crew: **not built.**
- Life support: **not built.**
- Science by situation: **partly built.** Body × landed, low/high air, low/high space; transmitted share and returned share. No experiments, biomes, splashed situation or sample bonus.

## 7. Reliability and prototypes (Hardcore)

- **Not built.**

## 8. Resources and depots

- Fixed fuel only: **built** (one propellant). ISRU and depots: **not built.**

## 9. Tech tree

- Nodes cost science: **built** (eleven nodes in `data/tech.json`; Side boosters and Landing legs added in Milestone 3b).
- Milestone gates on research: **built** (orbit, reach space, Lumen flyby).
- Eight branches, five eras, 100–130 nodes, breakthrough nodes: **not built.** The eleven nodes roughly cover Era 0–1 (staging, tanks, SAS, maneuver nodes, deep throttling, vacuum and lander engines, side boosters, landing legs).
- **Balance audit (Milestone 18, first pass, 2026-11-24):** then 24 nodes, 925 science, all affordable by the first Lumen landing (finding F1). **Milestone 12t (same day)** grew it to 29 nodes and 2,185 science with Era 4 tech (ion, nuclear, RTG, reactor and radiators, heavy lift, aerobraking) gated on inner-system milestones; Cradle and Lumen now buy about 45% of it. Proposals to fix this and the other findings wait for the user (`docs/balance-audit.md`); the data table is `docs/balance-table.md`. The finished tree (30 to 45 nodes, breakthrough nodes) waits for Milestones 12 to 17.

## 10. Game modes

- Sandbox: **partly built.** Everything unlocked and free; no physics toggles.
- Career: **partly built** (see §6).
- Science mode, Hardcore Career, Challenges: **not built.**

## 11. Technical notes

- Desktop browser, keyboard and mouse: **built.** Small comforts from KSP and SFS (Milestone UX, 2026-11-26): part search, subassemblies, action groups, camera modes, flags, records, night, sandbox cheats and more: **built** (`docs/archive/milestone-ux.md`). Desktop app packaging: **not built**; compared in `docs/packaging.md` (recommendation: stay in the browser now, Tauri later).
- Double precision with a floating origin: **built.**
- RK4 for the active vessel, Kepler rails for the rest: **built.**
- One rigid body per vessel: **built.** Computed joint loads: **not built.**
- Physics warp to 16× (more fixed steps per tick, never a larger step; engines only up to 4×; a drop to 4× near the ground and under a parachute), rails warp to 100,000×: **built** (16× since Milestone 4b). A warp indicator shows the levels, the speed delivered and why a level is refused. Burn under rails warp: **not built** (by decision).
- Science depth (Milestone 8): **built**: game rules and presets, four instruments (overlay parts), regions, flyby, experiments paid by location, the science list, Science mode. Camera, Geiger counter, mapping camera and surface sample were dropped by the user. Not built: the sample-return bonus.
- Warp catch-up rule: **built** as a rule; career science is sampled once per tick (documented; checked at 16× in Milestone 4b).
- Parts, planets and tech in JSON: **built** (`data/`, validated on load).

## 12. Signature ideas

- Milestone gates: **built** (in a small form).
- A new main constraint each era: **partly built.** Launchpad mass is the early constraint; later ones are not built.
- Scale progression in one save: **partly built.** From a 2.7 t sounding rocket to a Lumen return.

## 13. Saving and loading

- **Built:** named saves, autosave and continue, quicksave and quickload, revert to launch or builder, a design library shared by all saves, export and import to files, versioned JSON with migrations (now version 12 with every part's place; before that, version 10: docked partners, the control part, each dock's lead and switched-off engines; version 8 targets, RCS input, chained nodes; version 7 saved the warp level as kind and factor, and the warp-to target). Designs with locked parts cannot be launched in a career.

## 14. Game shell

- **Built:** main menu (with mode choice), space centre (with Research and Mission control in a career), tracking station, pause menu, flight HUD (with a clickable SAS menu, an atmosphere bar, Δv left, and impact and braking lines on the way down; Milestone 4a), messages and flight summary (a flight report with graphs and a record of what the flight achieved, shown after a landing, a loss or a recovery and from the pause menu, kept for the session only; a short pause before the landed summary), settings (rebinding, UI scale, graphics, fullscreen, volumes, accessibility), synthesized audio and music, tutorial and hints, pausing when hidden, colour-safe palette and scalable text.
- **Not built:** astronaut complex and contracts screens (no crew or contracts yet).

## Appendix: Eras 5–12

- **Not planned.**

## Visual effects and sprites (Milestones 6, 6b and S, 2026-11-20)

- Lit, shaded parts and planets; five engine forms; decoupler shrouds; one continuous sky on one colour curve shared with the map; one capped particle layer (exhaust smoke, RCS jets); gimbal swing in flight; star parallax: **built** (Milestone 6; the builder does not animate the gimbal, and the light is fixed, not the sun's direction).
- Part sprites: **partly built** (Milestone S): the first set (capsule, tank, Engine A, Vacuum, Lander, Solid motor, decoupler) as generated PNGs; the other parts and the Gimbal engine are still drawn by code.
- Dropped stages that persist and collide: **not built** (waiting for a decision; it would change goldens).

## Look and feel (Milestone LF, 2026-11-29)

- KSP + ZTheme-style interface (flight HUD, builder, map, tracking station, menus, space-center campus, research graph): **built**.
- SFS-style world (outlined parts, flames, smoke, explosions, ground, launch site, clouds, planets from space): **built**; part images for every part: **not built** (drawn by code in the same style).
- Dynamic part lighting from the real sun direction, with planet shadow: **built**; cast shadows between parts: **not built**.
- Dropped stages that persist: **built** (to 150 km). Real terrain: **built** (no tipping on slopes). Tank colors: **built**. Crew portraits: **built, derived** (a real crew is Milestone 13).
