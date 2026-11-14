# Delta Horizon — Design Document

> **Status:** This is the full long-term vision, not the current task list. Most of it is far beyond the first milestones. See `CLAUDE.md` for the current milestone and scope rules. Don't build features from later sections unless the current milestone asks for them.
>
> **Scope:** the game covers Eras 0–4, from sounding rockets to interplanetary missions. Ideas for Eras 5–12 are kept in the appendix and are not planned.

**Working title:** Delta Horizon

A 2D rocketry sandbox for desktop, played with keyboard and mouse. You build on a simple side-view grid and steer by the orbit map, the way Spaceflight Simulator plays. Underneath sit KSP-level systems: real Δv budgets, drag, heating, crew, resources and depots. The tech tree runs from sounding rockets to nuclear and ion engines crossing the home system.

---

## 1. Design pillars

- **Easy to start, deep to master.** Drag parts onto a 2D grid and launch. The full simulation is always running, but the game reveals it in layers.
- **The numbers are the gameplay.** Every stat is readable and matches what the simulation does: Δv, TWR, Isp, Max Q, heat flux and margin. Getting good means understanding the rocket equation.
- **Fun comes before realism.** The formulas are real, but body sizes, part stats and constants are tuned for play. When a realistic value makes the game worse, the value changes.
- **Each era changes the game.** New tech should change how you play, not just raise the numbers. Reusability adds recovery. The interplanetary era adds transfer windows and waste heat.
- **Infrastructure builds up.** Early on every launch stands alone. By the last era you rely on depots, relays and fuel made away from home.

---

## 2. Vehicle Assembly (the 2D builder)

### Core building

- Main parts (capsules, tanks, engines) snap on a side-view grid with attachment nodes on top, bottom and sides. They sit only in the plane of the screen and have no depth.
- Small surface-mounted parts (science modules, power, life support, antennas) attach on top of main parts. They add mass and function but do not change the stack's shape.
- Tanks, fairings and heat shields are procedural. Drag to set length and diameter (diameters up to 5 m, raised by research and launchpad upgrades), and mass and capacity scale with size.
- Parts are treated as solids of revolution: motion is 2D, but mass, volume and drag area come from the 3D shape.
- Mirror symmetry builds boosters and side pods in left and right pairs.
- Decouplers, separators, struts, docking ports and payload fairings that you can attach inside.
- Cargo bays hide their contents from drag and heat.
- Undo and redo for every builder action.
- Each engine has a thrust limit you can set in the builder, so one engine can serve as both a booster and a gentle lander engine.
- There are no wings, fins or grid fins. In a side view those surfaces would act out of the screen plane, so the game has no lift.

### Engineer's panel (togglable)

| Readout | Detail |
|---|---|
| Δv per stage | Shown for vacuum and sea level, and for any chosen planet's atmosphere |
| TWR | At ignition and at burnout, per stage, per planet |
| Burn time | Per stage |
| CoM / CoT markers | Thrust misalignment warnings |
| Staging stack | Drag-and-drop staging groups |
| Fuel flow map | Shows crossfeed and drain priority, with a warning for asymmetric draining |
| Structural load preview | Joints over their load limit highlighted at a stated reference condition (full thrust at sea level, plus drag at a stated speed and height). Live load margins are shown in flight |
| Cost / mass / part count | Career limits come from launchpad upgrades |

### Part damage

- Each part has stress, heat and impact tolerances.
- A vessel is one rigid body. Joints do not bend; the game computes the load on each joint and breaks it when the load exceeds its limit. Struts raise that limit.
- In Hardcore, new engines are prototypes with a failure chance that drops with flight hours (see the reliability system in §7).

---

## 3. Flight physics

### Orbits

- Patched conics with spheres of influence for the whole game, plus timewarp on rails. There is no N-body mode.
- 2D removes orbital inclination. Planets have elliptical orbits and some moons orbit retrograde, so transfers still vary from one window to the next.
- The system is about 1/10 real size with real surface gravity, so low orbit around Cradle is roughly 2.4 km/s.
- Bodies rotate. A landed vessel moves with the surface, and launching with the rotation saves Δv.

### Atmosphere

- Pressure, temperature and density profiles per planet.
- Drag comes from the vehicle's frontal and side areas and each part's drag coefficients, end-on and side-on. Nose cones lower it.
- Mach effects: a transonic drag spike and shock heating.
- Dynamic pressure (Q) bar. Exceed a part's rating and it fails.

### Thermal

- Per-part temperature with conduction between neighbors.
- Reentry heating scales as $\dot{q} \propto v^{3}\,\rho^{1/2}$ (velocity cubed times the square root of density), with constants tuned for the game's scale. Ablative shields wear away visibly.
- Engines produce heat. Nuclear engines and reactors produce a lot of waste heat, so radiators become a core design element in Era 4.
- Plasma blackout during reentry is cosmetic: a HUD notice and a visual.

### Propulsion

- Isp changes with ambient pressure, and nozzle expansion ratio matters (sea-level vs vacuum bells). This is always on.

Realism toggles (on by default in Hardcore):

- Limited ignitions: some engines have 1–3 restarts.
- Throttle range limits and spool-up time.

### Control

- Reaction wheels and RCS. Gimbal and vernier engines are deferred.
- SAS modes: hold, prograde, retrograde, radial, target, maneuver node and anti-target. Prograde and retrograde can follow orbital or surface velocity. Autopilots are deferred; readouts such as time to impact and the suicide-burn start come first.

---

## 4. Navigation and map

- Maneuver nodes with drag handles for prograde and radial. 2D makes these easy to read.
- Transfer window planner: a porkchop plot with launch date against travel time, colored by Δv.
- Encounter prediction, closest-approach markers and gravity-assist previews.
- Aerobraking and aerocapture predictions using atmosphere data.
- Comm network overlay showing range, line of sight and relay chains. There is no signal delay: at the game's scale it would have no effect on play.
- Two map scales:
  - **Local:** the flight view.
  - **System:** the star and its planets.

---

## 5. The home system (original, fictional)

| Body | Type | Gameplay hook |
|---|---|---|
| Halcyon | G-type star | Solar power falls off with distance (once a power system exists) |
| Ember | Hot, airless, tidally locked | Thermal challenge. Day side melts parts. Rich metals |
| Vesper | Crushing CO₂/acid atmosphere | Landers get crushed, but aerobraking is very effective |
| Cradle | Home planet | Moons: Lumen (large, first landing target) and Pip (tiny captured asteroid, practice docking with a body) |
| Rust | Thin atmosphere, dusty | Parachutes barely work, so you need retro-propulsion. Dust storms block solar. Two moons |
| The Shards | Asteroid belt | Mining, plus the dwarf planet Hearth (water ice) |
| Titanus (not planned) | Ringed gas giant | Radiation belts damage electronics and crew. Moons: Glass (subsurface ocean), Cinder (volcanic, sulfur), Haze (thick atmosphere and low gravity, so parachute landings are gentle) |
| Aster (not planned) | Ice giant | Moon Thule orbits retrograde. The most distant major target |
| Outer reaches (not planned) | Comets, scattered disk | Comets on long elliptical orbits make one-time missions |

The game builds the inner system: Halcyon, Ember, Vesper, Cradle with Lumen and Pip, Rust, and optionally the Shards. At 1/10 scale with real surface gravity, a trip to the outer planets would take most of an hour of real time even at full warp, and they are beyond Era 4 propulsion.

---

## 6. Career systems

- **Funds, Science, Reputation:** the classic triangle.
- **Contracts:** milestone, tourism, satellite placement, rescue, survey and station-building.
- **Facilities:** launchpad (mass limit), VAB (part count and size), tracking station, astronaut complex, R&D. Later: deep-space network.
- **Crew:** roles (Pilot, Engineer, Scientist, Medic). They gain XP and traits, receive radiation dose, and become fatigued on long missions. They can die, and that is permanent in Hardcore.
- **Life support (toggle):** O₂, water, food and CO₂ scrubbing. Systems go from consumables to recycling.
- **Science:** experiments per situation (landed, low or high atmosphere, low or high orbit, flyby) × biome. There is no "splashed": no body has oceans. Sample return gives bonus science.

---

## 7. Reliability and prototypes (Hardcore only)

In Hardcore Career, every new engine or major part starts as a prototype. Other modes have no random failures.

- Higher failure rates: ignition failure, gimbal lock, early cutoff.
- Flight hours lower the failure rate and unlock Block II / Block III variants with better Isp or mass.
- Static fire tests on the pad earn data without risking a full launch.

This makes testing a real step before relying on a new engine, and it rewards flying it many times.

---

## 8. Resources and depots

| Stage | Mechanic |
|---|---|
| Early | Fixed fuel only. Everything launches from Cradle |
| ISRU | Drills plus refineries turn water ice or CO₂ into propellant |
| Depots | Orbital propellant depots, tankers, automated refueling |

There is one generic propellant. Engine names such as kerolox, hydrolox and methalox describe their Isp and thrust only, and nothing boils off.

---

## 9. Tech tree

**Structure:** five eras (0–4) with roughly 30–45 nodes, each unlocking something that changes play. These themes group them:

Propulsion · Structures · Aero/Thermal · Power · Control & Computing · Science & Sensors · Habitation & Life · Industry

**Unlock rules:**

- Nodes cost Science.
- Era gates also require Milestones, physical achievements that make sense for the tech. For example, Lunar Age research needs a first orbit.
- Breakthrough nodes introduce a whole new mechanic. They're marked ★ below.

### Era 0: Sounding Rockets

*Theme: fly up, come down.*

- **Propulsion:** black powder motors, basic solid rocket boosters (SRBs), solid motors you can't throttle
- **Structures:** nose cones, basic decoupler
- **Aero:** drogue chute
- **Science:** barometer, thermometer, film camera (recovered capsule)
- **Milestone to advance:** reach the edge of space

### Era 1: Early Space Age

*Theme: reach orbit.*

- **Propulsion:** kerolox engines (sea-level and vacuum bells), ★Staging, hypergolics (unlimited restarts)
- **Structures:** procedural tanks (small diameters), interstages, fairings
- **Control:** gyroscopes, ★Basic SAS, radio guidance
- **Power:** batteries (single use), first solar cells
- **Habitation:** 1-crew capsule, ablative heat shield
- **Science:** Geiger counter, magnetometer, first satellites
- **Milestones:** first orbit, first crewed flight

### Era 2: Lunar Age

*Theme: other worlds.*

- **Propulsion:** hydrolox, deep-throttle landing engines, RCS thrusters
- **Structures:** ★Docking ports, landing legs, larger diameters (up to 5 m)
- **Power:** fuel cells, deployable solar arrays
- **Control:** flight computers, rendezvous radar, ★Maneuver node planner
- **Habitation:** 3-crew capsule, lander cans, EVA suits
- **Science:** surface samples, seismometer, orbital mapping camera
- **Milestones:** first spacewalk, land on Lumen, return a surface sample

### Era 3: Reusability

*Theme: stop throwing rockets away.*

- **Propulsion:** methalox full-flow engines, throttleable aerospikes
- **Aero/Thermal:** reusable heat tiles, ★Propulsive landing (suicide burn autopilot)
- **Structures:** stainless steel tanks (heat tolerant), cargo bays
- **Industry:** ★Recovery & refurbishment (recovered stages return a percentage of cost, wear tracked per flight)
- **Control:** autonomous landing, telemetry
- **Milestones:** land a booster, fly a reusable vehicle 5 times

Booster landing works by fly-back: after the main flight, you jump back to the moment of separation and fly the booster down. This is high-risk: the world has one timeline, so the booster's flight would be flown from a snapshot and its outcome merged back. It needs its own design pass.

### Era 4: Interplanetary

*Theme: windows and logistics. This is the final era.*

- **Propulsion:** nuclear thermal rocket (NTR), ★Ion/Hall thrusters (low thrust, tuned so burns take minutes at physics warp), resistojets
- **Power:** RTGs, compact fission reactors, ★Heat radiators (introduces waste heat)
- **Aero/Thermal:** inflatable heat shields, ★Aerocapture
- **Industry:** ★ISRU drills & refineries, propellant depots
- **Habitation:** long-duration modules, recycling life support, radiation shelters
- **Science:** rovers, atmospheric probes, ★Transfer window planner
- **Control:** deep-space relays
- **Milestones:** land on Rust, crewed mission beyond Lumen

---

## 10. Game modes

- **Sandbox:** everything unlocked, no money.
- **Science:** tech tree only, no money.
- **Career:** full systems.
- **Hardcore Career:** permadeath, realism toggles on, failure-prone prototypes.
- **Challenges:** hand-made scenarios ("Rescue a crew from a decaying orbit with 1,200 m/s").

---

## 11. Technical notes

- **Platform:** a desktop browser with keyboard and mouse. No touch or mobile support. Packaging as a standalone desktop app can be decided later.
- **Physics:** double-precision positions with a floating origin (move the world around the player) to avoid floating-point jitter.
- **Integrators:** RK4 for the active vessel. Unloaded vessels move "on rails" analytically (Kepler's equations).
- **Rigid bodies:** one rigid body per vessel. Joint loads are computed, not simulated with springs.
- **Timewarp:** physics timewarp up to 4×. Rails timewarp up to 100,000× around Cradle and about 1,000,000× between planets, only when not thrusting. There is no burning under rails warp.
- **Warp catch-up:** every system that changes over time (heat, boil-off, life support, crew fatigue) defines how it advances across a large timewarp step.
- **Moddability:** define parts, planets and tech nodes in JSON from day one.

---

## 12. Signature ideas that set it apart

- **Milestone gates:** the tech tree is unlocked by doing things, not just collecting points.
- **A new main constraint each era:** fuel, then mass to orbit, then cost, then heat and time.
- **Scale progression:** you start with a 3 m sounding rocket and end running crewed missions across the system, all in one continuous save.

---

## 13. Saving and loading

Progress is never lost by closing the game.

- **Save games:** a save holds the whole world: game time, every vessel and its orbit, and all career progress (funds, science, reputation, unlocked tech, contracts, crew, facilities). You can keep several named saves.
- **Autosave:** on every scene change (launching, leaving a flight, returning to the builder), every few minutes while playing, and when the page closes. Reopening the game continues where you left off.
- **Quicksave and quickload:** F5 and F9 in flight.
- **Revert:** from any flight you can revert to launch or to the builder.
- **Designs:** rockets are saved by name in a design library shared by all saves. The design open in the builder is saved automatically. A design that uses parts you have not unlocked cannot be launched in that save.
- **Storage:** saves live in the browser's storage on this computer. Saves and designs can be exported to files and imported back, for backup and sharing.
- **Format:** versioned JSON. Newer versions of the game migrate older saves on load.

---

## 14. Game shell

The standard parts of a game around the simulation.

- **Main menu:** continue, new game (choose a mode), load, settings, and import or export.
- **Space centre:** the hub between flights. From here you open the builder, the launchpad, the tracking station and (in career) R&D, contracts and the astronaut complex.
- **Tracking station:** lists every vessel in flight. You can switch to one, recover it if it is landed on Cradle, or end its flight.
- **Pause menu:** Esc pauses the simulation and offers resume, revert, save, load, settings, a controls reference and quit to menu.
- **Flight HUD:** an attitude indicator with prograde, retrograde and maneuver markers; altitude; vertical and horizontal speed; apoapsis and periapsis with time to each; mission time; throttle; propellant per stage; SAS mode; and warp level.
- **Messages:** short on-screen notices for events (stage separated, parachute deployed, entered Lumen's sphere of influence) and a flight summary that states why a flight ended.
- **Settings:** key rebinding, UI scale, graphics quality, fullscreen and audio volume.
- **Audio:** engine, staging, atmosphere and impact sounds, UI sounds and background music.
- **Tutorial:** a short guided first launch, then contextual hints as new systems appear. A starter rocket is included so a new player can launch immediately.
- **Background behaviour:** the game pauses when its browser tab is hidden.
- **Accessibility:** map and HUD colours that stay readable with colour-vision deficiency, and scalable text.

---

## Appendix: not planned (Eras 5–12)

These ideas are kept for reference. They are outside the game's scope.

If they ever return, these rulings apply:

- He-3 can be collected in small amounts without scoops, so the fusion gate is reachable before scoops exist.
- Relativity follows the crew, not the player. Time only runs slower while the player is focused on that ship.
- There is still no N-body mode.

### Other ideas tied to these eras

- Industry (ore → metals → parts, orbital shipyards), colonies with population and morale, supply routes that repeat automatically after being flown once, and mega-scale launch infrastructure (space elevators, mass drivers, skyhooks, launch loops).
- A third map scale, the stellar neighborhood, and interstellar targets: a red dwarf with a tidally locked eyeball planet, a binary system, a neutron star and a distant black hole.
- Star lifting at Halcyon, aerostat colonies on Vesper, and deuterium and He-3 skimming at Aster.

### Era 5: Industrial Space

*Theme: build in space, not on the ground.*

- **Industry:** ★Orbital shipyard, asteroid capture & mining, zero-g foundries, automated drones
- **Structures:** truss frameworks, ★Rotating habitats (centrifugal gravity cancels crew deconditioning), carbon nanotube structures
- **Propulsion:** VASIMR, magnetoplasmadynamic thrusters, solar sails
- **Power:** large orbital solar farms, microwave power beaming
- **Infrastructure:** skyhooks, ★Mass drivers (launch cargo from airless moons), early ★Space elevator (Lumen first, Cradle later)
- **Habitation:** colony modules, hydroponics, closed-loop biospheres, ★Colonies & population
- **Milestones:** build a ship in orbit that's too heavy to launch, start a self-sufficient colony

### Era 6: Fusion

*Theme: the outer system opens up.*

- **Propulsion:** D-He3 fusion torch, magnetic confinement drives, inertial confinement pulse drives
- **Power:** fusion reactors, superconducting magnets
- **Thermal:** ★Waste heat as a core problem. Liquid-droplet radiators, heat sinks with throttle trade-offs
- **Industry:** ★Gas giant atmospheric scoops (He-3 mining from Titanus/Aster), cloud refineries
- **Science:** subsurface ocean probes (Glass), cryobots
- **Habitation:** magnetic radiation shielding, aerostat cities on Vesper
- **Milestones:** sample He-3, reach Aster in under 1 game-year

### Era 7: Deep Outer System

*Theme: the edge of the system.*

- **Propulsion:** ★Nuclear pulse propulsion (very high thrust, "shock absorber" part, damages nearby structures), magnetic sails, electric sails
- **Power:** ★Laser/maser beaming (fire beams from home-system stations to accelerate sails)
- **Science:** gravitational lens telescope (at 550 AU, reveals exoplanet details), interstellar medium probes
- **Habitation:** ★Cryosleep (crew consume no supplies, risk of revival failure)
- **Industry:** comet harvesting, Kuiper outposts
- **Milestones:** send a probe out of the system, map an exoplanet

### Era 8: Antimatter

*Theme: fuel worth more than anything else.*

- **Propulsion:** antimatter-catalyzed fusion, beam-core antimatter drives, antimatter sails
- **Industry:** ★Antimatter production (massive orbital particle accelerators powered by orbital solar or fusion. Antimatter is produced in nanograms per day at first)
- **Structures:** ★Penning trap storage (containment failure = instant explosion. Power loss is fatal)
- **Power:** antimatter reactors
- **Milestones:** store 1 gram of antimatter, reach 0.1c

### Era 9: Interstellar

*Theme: time becomes a resource.*

- **Propulsion:** Bussard ramjets (collect interstellar hydrogen, have a minimum speed), laser sails pushed by giant arrays, relativistic kinetic drives
- **Physics:** ★Relativity. Time dilation affects crew aging vs home-system time. Doppler shift affects comms
- **Habitation:** ★Generation ships (on-board population, culture and morale events), embryo seed ships
- **Shielding:** forward dust shields (at 0.2c, a grain of dust hits like a bomb)
- **Science:** stellar probes, exoplanet landers
- **Milestones:** reach a neighboring star, found a colony around a red dwarf

### Era 10: Exotic Physics

*Theme: physics stops working the way you know it.*

- **Physics:** ★Exotic matter (harvested near the neutron star or produced in huge facilities), Casimir engineering
- **Propulsion:** ★Alcubierre warp (FTL, but the bubble can't be steered from inside. Plot a course, then commit), quantum-vacuum thrusters
- **Infrastructure:** ★Traversable wormholes (build a gate pair: carry one end to another star at sublight speed, then it's instant travel forever)
- **Computing:** AI captains, autonomous self-replicating probes (von Neumann swarms)
- **Milestones:** first warp jump, link two systems by wormhole

### Era 11: Stellar Engineering

*Theme: Kardashev Type II.*

- **Megastructures:** ★Dyson swarm (built over many game-years, powers everything), orbital rings, ringworld segments
- **Industry:** ★Star lifting (mine matter from the star), planet disassembly (yes, you can take apart Ember)
- **Propulsion:** ★Shkadov thruster (a mirror that slowly moves a whole star system), Caplan thruster
- **Science:** Matrioshka brain (very high science per second)
- **Milestones:** capture 1% of Halcyon's output, move a star

### Era 12: Transcendent

*Theme: endgame. The galaxy is your playground.*

- **Propulsion:** ★Kugelblitz drive (artificial black hole engine powered by Hawking radiation), black hole Penrose-process slingshots
- **Infrastructure:** galactic wormhole network, stellar migration
- **Exotic:** vacuum energy extraction, ★Pocket universes (prestige/new game+ mechanic)
- **Final milestone:** move your civilization's home star to a new location, or seed life across 100 systems
