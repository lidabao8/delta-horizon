# Roadmap

> **Approved by the user on 2026-11-14:** the order, the Milestone 3 plan (with deployable legs) and every recommendation in the DESIGN.md review. The agreed cuts are recorded in `CLAUDE.md` and `DESIGN.md`. Detailed plans are written one milestone at a time: only Milestone 3 has one (`docs/milestone-3.md`).

Built: Milestone 1 (first flight to Lumen and the game shell) and Milestone 2 (career and tech tree). Both wait for the user's hand checks (`docs/handoff.md`). What of `DESIGN.md` exists is in `docs/design-status.md`.

## Order

| Milestone | Theme | Main additions | Changes existing balance? |
|---|---|---|---|
| 3 | Rocket design depth | Side attachment, mirror symmetry, radial decouplers, several engines, crossfeed and drain order, editable staging, landing legs, CoM/CoT markers | No: stack-only rockets fly bit-for-bit as before |
| 4 | Rendezvous and docking | Targets, target SAS modes, relative readouts, vessel-to-vessel closest approach, RCS, docking ports, refuelling | No: only adds |
| 5 | Heat and structure | Temperature profiles, Mach, dynamic pressure, joint loads, struts, re-entry heating, heat shields | Yes, deliberately: needs the user's hands first |
| 6 | Interplanetary | Halcyon as the root, inner planets, elliptical orbits, system map, faster warp, transfer window planner, aerocapture | Adds; the Cradle–Lumen game is untouched |

**This keeps the user's suggested order, with one change: struts move from Milestone 3 to Milestone 5.** A vessel is one rigid body and joint loads are not computed until Milestone 5, so a strut built earlier would do nothing.

Why this order:

- **Design depth first.** Docking needs the attachment tree with side nodes, several engines, crossfeed (for refuelling) and two-dimensional mass properties (a docked pair is lopsided). Structure needs side boosters to have loads worth computing.
- **Docking before heat.** Docking only adds things, so it cannot break the scripted mission or career while the user is unable to play. Heat necessarily changes every existing re-entry (the scripted Lumen return comes in at 3.3 km/s with no shield), which is exactly the flight feel and balance the user asked not to change yet.
- **Heat before interplanetary.** Interplanetary returns are faster than a Lumen return, and aerocapture needs the heat model.
- Considered and rejected: heat and structure before docking, so struts arrive sooner and everything is script-testable. It loses because it changes balance while nobody can play.

Risk across all four: **hand-check debt.** Every milestone adds checks only a person can do. Docking in particular depends on feel (RCS, approach speeds of a few tenths of a metre per second) and cannot be tuned well by scripts. The user's hand checks for Milestones 1–3 should ideally happen before Milestone 4's tuning step.

## Milestone 3: Rocket design depth

Planned in detail in `docs/milestone-3.md` (approved). In short: side attachment at any height on tanks and the capsule, mirror symmetry on by default (one-sided parts allowed with it off), a radial decoupler with an inward-only crossfeed switch, several engines with thrust torque when off-centre, feed pools with an automatic drain order (tanks dropped soonest drain first), staging stored in the design and editable, landing legs that deploy and retract (G), touch first and widen the tilt limit, a nose cone, and an engineer's panel with burn-segment Δv, TWR on a chosen body, CoM/CoT markers, an off-centre warning and a fuel flow view. Two career tech nodes, gated so nothing before a first orbit changes.

## Milestone 4: Rendezvous and docking

- **Targets:** pick a vessel or body as the target, from the map or the tracking list.
- **SAS:** target and anti-target modes, plus radial in and out (`DESIGN.md` §3).
- **Readouts:** distance, relative speed and closing rate; the closest approach between two vessels on the map, from the shared prediction code.
- **RCS:** small thrusters for translation (new key bindings), burning the main propellant rather than a second resource (see the DESIGN.md review, item 11).
- **Docking ports:** stack and side variants. Two ports that meet within a capture distance, speed and angle join the vessels into one, merging the attachment trees. Undocking splits them again.
- **Several capsules in one vessel,** and choosing which one controls it.
- **Refuelling** through docked ports, using Milestone 3's feed rules.
- **Career:** a docking tech node and a "First docking" milestone.
- **Save format:** blueprints with several capsules, the target and the docking state.
- **Needs the advisor:** vessel-to-vessel contact is new physics, and merging vessels changes the save.

## Milestone 5: Heat and structure

- **Atmosphere:** a temperature profile per body, giving the speed of sound.
- **Mach and Q:** Mach number, a transonic drag rise, and a dynamic pressure (Q) readout with max Q.
- **Joint loads:** each step, the force each joint must carry to move what hangs beyond it with the vessel. A joint over its limit breaks and the vessel splits there.
- **Struts** join two columns and raise the limits of the joints between them.
- **Heat:** re-entry heating ∝ v³√ρ on the face meeting the air, part temperatures with simple conduction to neighbours and radiation to space, and parts lost above their limit.
- **Heat shields:** procedural diameter, an ablator that wears away.
- **Engineer's panel:** a load preview at a stated reference condition (full thrust at sea level, plus drag at a stated speed and height), not "at the expected max Q".
- **Warp catch-up:** a part on rails cools straight to equilibrium.
- **A user decision is needed before planning:** should a Lumen return (3.3 km/s) need a heat shield? If yes, the scripted Lumen return in `progression.test.ts` gains a shield. That is a deliberate balance change, and it is the reason this milestone waits for the user's hands. If no, heat only matters for steep dives and interplanetary speeds.
- **Constraint:** existing ascents must not overheat or break their joints.

## Milestone 6: Interplanetary

- **Halcyon becomes the root body,** with Cradle on an orbit around it. Vessels near Cradle keep Cradle-relative coordinates, so existing saves continue. The code's "Cradle is the root" assumptions must be found first.
- **Inner system only:** Ember, Vesper, and Rust with its moons. Optionally the Shards and Hearth. See the DESIGN.md review, item 12.
- **Orbits:** elliptical planet orbits; a system scale on the map.
- **Warp:** rails levels up to about 1,000,000×. A transfer to Rust is about 80 game days, which is about 70 s of real time at 100,000×.
- **Planning:** a transfer window planner (a porkchop plot of departure date against flight time, coloured by Δv), and aerocapture and aerobraking predictions using Milestone 5's heat.
- **Career:** Era 4 propulsion (nuclear thermal), tech nodes, and milestones such as "Land on Rust".
- **Probably two milestones,** "the system" and "the planner and career", once planned in detail.
- **Needs the advisor throughout:** the root body, the event finder across planets, and save migration.

## Later, not scheduled

Crew and EVA; reputation and generated contracts; surface-mounted parts and science experiments with biomes; comms by range and line of sight; ISRU and depots; reusability and booster fly-back; Hardcore reliability; Titanus, Aster and the outer reaches; fairings and cargo bays; manual drain priorities.

## DESIGN.md review: what is unrealistic or contradicts what is built

Each item names a line of `DESIGN.md`, the fact it runs into, and a recommendation. **The user agreed to every recommendation on 2026-11-14**; they are recorded in `CLAUDE.md`'s design decisions and `DESIGN.md` was edited to match.

1. **Tank sizes up to 10 m** (§2: "0.5 m to 10 m"; Era 2: "larger diameters (up to 10 m)").
   - Built: tanks are 0.6–2.5 m wide, and the largest launchpad takes 100 t.
   - A 10 m × 10 m tank holds about 785 t of propellant, nearly eight times what any launchpad allows.
   - **Recommend:** cap diameters at 5 m and tie the cap to the launchpad levels.
2. **Drag from nose shape (cone, ogive, blunt)** (§3 Atmosphere).
   - Built: drag comes from per-part `topCd` and `bottomCd` and the rings each part adds.
   - **Recommend:** reword to "per-part drag coefficients", and add shape through parts: the nose cone proposed in Milestone 3.
3. **Gimbal and vernier engines** (§3 Control; realism toggles: "gimbal range").
   - Built: there is no thrust torque, and all steering is one control torque held between 0.1 and 1.0 rad/s².
   - Gimbal would add a second, overlapping source of turning.
   - **Recommend:** defer. Revisit only if lopsided Milestone 3 rockets feel uncontrollable.
4. **Structural load preview "for the expected Max Q"** (§2 engineer's panel).
   - Max Q depends on how the rocket is flown, so the builder cannot know it.
   - Joint loads in a rigid, lift-free model are mostly along the axis. Only side boosters make them interesting, which is why structure follows Milestone 3.
   - **Recommend:** preview at a stated reference condition; show live load margins in flight.
5. **Ion engines' "burns run during timewarp"** (§9 Era 4; §11 "burn under warp").
   - `CLAUDE.md`: rails warp is "only allowed with no thrust", and physics warp stops at 4×.
   - A thrusting warp needs a third propagation mode with its own event handling.
   - **Recommend:** cut "burn under warp". Tune ion engines (fun before realism) so their burns take minutes at 4× physics warp. Revisit only if that feels bad.
6. **Booster fly-back: "jump back to the moment of separation"** (§9 Era 3).
   - The world has one deterministic timeline, and rewinding means re-simulating from a snapshot.
   - It is feasible only because vessels never interact: the booster's flight could be flown from a snapshot and its outcome (recovered or lost, and what it pays) merged back.
   - Career events and science would need time-ordering rules.
   - **Recommend:** keep for Era 3 but mark it high-risk; it needs its own design pass. Not in the next four milestones.
7. **"Splashed" science situation** (§6 Science).
   - No body has oceans, and the sim has no water.
   - **Recommend:** cut "splashed" unless oceans are added.
8. **100–130 tech nodes across eight branches** (§9).
   - Built: nine nodes over about ten parts. 100+ nodes would need several times the parts the plans contain.
   - **Recommend:** aim for 30–45 nodes over Eras 0–4, in fewer branches, each node unlocking something that changes play.
9. **Signal delay** (§4 comm overlay; Era 4 "★Signal delay").
   - At 1/10 scale, light time to the inner planets is tens of seconds to about two minutes.
   - It applies only to data, and transmitted science is credited at once. Under rails warp the delay passes in a blink.
   - **Recommend:** cut signal delay. If comms are built, make them range and line of sight only.
10. **Plasma blackout** (§3 Thermal).
    - It "cuts data transmission", which has no gameplay effect for the reasons in item 9.
    - **Recommend:** cosmetic only (a HUD notice and a visual).
11. **Boil-off and named propellants** (§3 realism toggles; §8: "LH₂/LOX", "methalox"; Era 1 "hypergolics").
    - The game has one propellant (1,000 kg/m³) everywhere.
    - Several propellants would touch tanks, engines, feed rules, costs and the career at once.
    - **Recommend:** keep one generic propellant. ISRU makes "propellant", RCS burns it, and boil-off is cut. Engines differ by Isp and thrust, not by fuel.
12. **The full home system** (§5).
    - At 1/10 size with real surface gravity, orbital periods come out at about a third of real: Cradle's year is about 116 days.
    - A transfer to an ice giant like Aster takes about 9.5 game years, which is 50 minutes of real time even at 100,000× warp.
    - Titanus and Aster also outrun Era 4 propulsion.
    - **Recommend:** Milestone 6 builds the inner system only (Ember, Vesper, Rust and moons, optionally the Shards). Defer Titanus, Aster, comets and the outer reaches to "if ever". Halcyon's "solar power" hook waits for a power system.
13. **Autopilots: ascent, suicide burn, docking** (§3 Control).
    - These fly the parts that the "numbers are the gameplay" pillar wants the player to understand.
    - **Recommend:** defer. Prefer readouts first: time to impact, and the suicide-burn start.
14. **Sandbox "physics toggles"** (§10).
    - `CLAUDE.md` made the realism features Hardcore-only, and none exist.
    - **Recommend:** reword Sandbox to "everything unlocked, no money".
15. **"Infrastructure builds up" pillar** (§1).
    - It rests on depots, relays and ISRU, all deferred.
    - Docking and refuelling (Milestone 4) are its first real step.
    - **Note:** the pillar is not met within the next four milestones.
16. **Era 3, reusability, is not in the next four milestones,** although "each era changes the game" (§1).
    - The roadmap goes from Era 2 features (legs, docking) to Era 4 (interplanetary).
    - **Note** this as a deliberate skip; reusability (with item 6) can follow Milestone 6.
