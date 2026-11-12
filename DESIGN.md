# Delta Horizon — Design Document

> **Status:** This is the full long-term vision, not the current task list. Most of it is far beyond the first milestones. See `CLAUDE.md` for the current milestone and scope rules. Don't build features from later sections unless the current milestone asks for them.

**Working title:** Delta Horizon

A 2D rocketry sandbox. You build on a simple side-view grid, fly with one thumb, and steer by the orbit map, the way Spaceflight Simulator plays. Underneath sit KSP-level systems: real Δv budgets, aerodynamics, heating, crew, resources and logistics. The tech tree runs from sounding rockets to engines that use a star as fuel.

---

## 1. Design pillars

- **Easy to start, deep to master.** Drag parts onto a 2D grid and launch. The full simulation is always running, but the game reveals it in layers.
- **The numbers are the gameplay.** Every stat is real and readable: Δv, TWR, Isp, Max Q, heat flux and margin. Getting good means understanding the rocket equation.
- **Each era changes the game.** New tech should change how you play, not just raise the numbers. Fusion adds a new problem: waste heat. Relativity changes how time works in your campaign.
- **Logistics take over from rockets.** Early on you fly every rocket by hand. Late in the game you run supply networks, shipyards and colonies.

---

## 2. Vehicle Assembly (the 2D builder)

### Core building

- Parts snap on a side-view grid with attachment nodes on top, bottom and sides.
- Tanks, fairings, heat shields and wings are procedural. Drag to set length and diameter (0.5 m to 15 m+), and mass and capacity scale with size.
- Mirror symmetry builds boosters and side pods in pairs. A "radial depth" flag shows when a part sits behind the stack (on the far side) and counts it for mass and drag.
- Decouplers, separators, struts, docking ports and payload fairings that you can attach inside.
- Cargo bays hide their contents from drag and heat.

### Engineer's panel (always visible)

| Readout | Detail |
|---|---|
| Δv per stage | Shown for vacuum and sea level, and for any chosen planet's atmosphere |
| TWR | At ignition and at burnout, per stage, per planet |
| Burn time | Per stage |
| CoM / CoT / CoL markers | Thrust misalignment warnings |
| Staging stack | Drag-and-drop staging groups |
| Fuel flow map | Shows crossfeed and drain priority, with a warning for asymmetric draining |
| Structural load preview | Weak joints highlighted for the expected Max Q |
| Cost / mass / part count | Career limits come from launchpad upgrades |

### Part damage and wear

- Each part has stress, heat and impact tolerances.
- Joints can bend and break. In 2D, structural flex shows as visible bending in the stack.
- New engines are prototypes with a failure chance that drops with flight hours (see the reliability system in §7).

---

## 3. Flight physics

### Orbits

- Patched conics with spheres of influence for most of the game, plus timewarp on rails.
- An optional N-body mode, unlocked in late tech, adds Lagrange points, halo orbits and low-energy transfers. Here the late game literally runs on different physics.
- 2D removes orbital inclination. To keep transfer timing interesting, planets have elliptical orbits and some moons orbit retrograde, so launch windows still matter.

### Atmosphere

- Pressure, temperature and density profiles per planet.
- Drag comes from the vehicle's 2D silhouette: frontal area and nose shape (cone, ogive, blunt).
- Mach effects: a transonic drag spike and shock heating.
- Lift from wings and lifting bodies, angle-of-attack stability, and aerodynamic flip if CoP sits ahead of CoM.
- Dynamic pressure (Q) bar. Exceed a part's rating and it fails.

### Thermal

- Per-part temperature with conduction between neighbors.
- Reentry heating scales as $\dot{q} \propto v^{3}\,\rho^{1/2}$ (velocity cubed times the square root of density). Ablative shields wear away visibly.
- Engines produce heat. Late-game drives produce a lot of waste heat, so radiators become a core design element.
- Plasma blackout during reentry cuts communications.

### Propulsion realism toggles (on by default in Hardcore)

- Isp changes with ambient pressure, and nozzle expansion ratio matters (sea-level vs vacuum bells).
- Ullage: liquid engines need settled propellant (RCS pulse or ullage motors).
- Limited ignitions: some engines have 1–3 restarts.
- Throttle range limits, gimbal range and spool-up time.
- Propellant boil-off (cryogenic fuel needs insulation or cryocoolers).

### Control

- Reaction wheels, RCS, gimbal, vernier engines, fins and grid fins.
- SAS modes: hold, prograde, retrograde, radial, target, maneuver node and anti-target. Late unlocks add autopilots: ascent, suicide burn and docking.

---

## 4. Navigation and map

- Maneuver nodes with drag handles for prograde and radial. 2D makes these easy to read.
- Transfer window planner: a porkchop plot with launch date against travel time, colored by Δv.
- Encounter prediction, closest-approach markers and gravity-assist previews.
- Aerobraking and aerocapture predictions using atmosphere data.
- Comm network overlay showing range, line of sight, relay chains and signal delay. Late-game probes have real light-lag and must run queued commands.
- Three map scales:
  - **Local:** the flight view.
  - **System:** the star and its planets.
  - **Stellar neighborhood:** a 2D slice of the galactic disk, unlocked in the interstellar era.

---

## 5. The home system (original, fictional)

| Body | Type | Gameplay hook |
|---|---|---|
| Halcyon | G-type star | Solar power falls off with distance. Late game: star lifting |
| Ember | Hot, airless, tidally locked | Thermal challenge. Day side melts parts. Rich metals |
| Vesper | Crushing CO₂/acid atmosphere | Landers get crushed, but aerobraking is very effective. Floating aerostat colonies |
| Cradle | Home planet | Moons: Lumen (large, first landing target) and Pip (tiny captured asteroid, practice docking with a body) |
| Rust | Thin atmosphere, dusty | Parachutes barely work, so you need retro-propulsion. Dust storms block solar. Two moons |
| The Shards | Asteroid belt | Mining, plus the dwarf planet Hearth (water ice) |
| Titanus | Ringed gas giant | Radiation belts damage electronics and crew. Moons: Glass (subsurface ocean), Cinder (volcanic, sulfur), Haze (thick atmosphere, low gravity, so you can fly planes) |
| Aster | Ice giant | Moon Thule orbits retrograde. Deuterium and He-3 skimming |
| Outer reaches | Comets, scattered disk | Comets on long elliptical orbits make one-time missions |
| Interstellar targets | Unlocked later | Red dwarf with tidally locked eyeball planet, binary system, neutron star (radiation hazard), and a distant black hole for end-game propulsion |

---

## 6. Career systems

- **Funds, Science, Reputation:** the classic triangle.
- **Contracts:** milestone, tourism, satellite placement, rescue, survey and station-building. Late contracts come from colonies themselves (see §8).
- **Facilities:** launchpad (mass limit), VAB (part count and size), tracking station, astronaut complex, R&D, runway. Later: orbital shipyard, lunar base and deep-space network.
- **Crew:** roles (Pilot, Engineer, Scientist, Medic). They gain XP and traits, receive radiation dose, and become fatigued on long missions. They can die, and that is permanent in Hardcore.
- **Life support (toggle):** O₂, water, food and CO₂ scrubbing. Systems go from consumables to recycling to closed-loop biology.
- **Science:** experiments per situation (landed, splashed, low or high atmosphere, low or high orbit, flyby) × biome. Sample return gives bonus science.

---

## 7. Reliability and prototypes

Every new engine or major part starts as a prototype:

- Higher failure rates: ignition failure, gimbal lock, early cutoff.
- Flight hours lower the failure rate and unlock Block II / Block III variants with better Isp or mass.
- Static fire tests on the pad earn data without risking a full launch.

This makes testing a real step before relying on a new engine, and it rewards flying it many times.

---

## 8. Resources, industry and colonies

| Stage | Mechanic |
|---|---|
| Early | Fixed fuel only. Everything launches from Cradle |
| ISRU | Drills plus refineries: water ice → LH₂/LOX, CO₂ → methalox (Sabatier) |
| Depots | Orbital propellant depots, tankers, automated refueling |
| Industry | Ore → metals → parts. Orbital shipyards build vessels too large to launch |
| Colonies | Population, morale, power, food. Colonies generate science and funds and issue their own contracts |
| Logistics | Supply routes: fly a route once by hand, and it can repeat automatically (abstracted, costs per trip) |
| Mega-scale | Space elevators, mass drivers, skyhooks and launch loops cut surface-to-orbit cost to near zero |

---

## 9. Tech tree

**Structure:** about 13 eras with roughly 250–350 nodes across nine branches:

Propulsion · Structures · Aero/Thermal · Power · Control & Computing · Science & Sensors · Habitation & Life · Industry & Construction · Exotic Physics

**Unlock rules:**

- Nodes cost Science.
- Era gates also require Milestones, physical achievements that make sense for the tech. For example, fusion research needs a He-3 sample returned from a gas giant's atmosphere.
- Some late nodes need facilities in space: an orbital particle accelerator, a deep-space observatory, a zero-g foundry.
- Breakthrough nodes introduce a whole new mechanic. They're marked ★ below.

### Era 0: Sounding Rockets

*Theme: fly up, come down.*

- **Propulsion:** black powder motors, basic solid rocket boosters (SRBs), solid motors you can't throttle
- **Structures:** nose cones, fins, basic decoupler
- **Aero:** stabilizer fins, drogue chute
- **Science:** barometer, thermometer, film camera (recovered capsule)
- **Milestone to advance:** reach 100 km (Kármán line)

### Era 1: Early Space Age

*Theme: reach orbit.*

- **Propulsion:** kerolox engines (sea-level and vacuum bells), ★Staging, ullage motors, hypergolics (unlimited restarts)
- **Structures:** procedural tanks (small diameters), interstages, fairings
- **Control:** gyroscopes, ★Basic SAS, radio guidance
- **Power:** batteries (single use), first solar cells
- **Habitation:** 1-crew capsule, ablative heat shield
- **Science:** Geiger counter, magnetometer, first satellites
- **Milestones:** first orbit, first crewed flight, first spacewalk

### Era 2: Lunar Age

*Theme: other worlds.*

- **Propulsion:** hydrolox, deep-throttle landing engines, RCS thrusters
- **Structures:** ★Docking ports, landing legs, larger diameters (up to 10 m)
- **Power:** fuel cells, deployable solar arrays
- **Control:** flight computers, rendezvous radar, ★Maneuver node planner
- **Habitation:** 3-crew capsule, lander cans, EVA suits
- **Science:** surface samples, seismometer, orbital mapping camera
- **Milestones:** land on Lumen, return a surface sample

### Era 3: Reusability

*Theme: stop throwing rockets away.*

- **Propulsion:** methalox full-flow engines, throttleable aerospikes
- **Aero/Thermal:** grid fins, reusable heat tiles, ★Propulsive landing (suicide burn autopilot), spaceplane wings, air-breathing jets
- **Structures:** stainless steel tanks (heat tolerant), cargo bays
- **Industry:** ★Recovery & refurbishment (recovered stages return a percentage of cost, wear tracked per flight)
- **Control:** autonomous landing, telemetry
- **Milestones:** land a booster, fly a reusable vehicle 5 times

### Era 4: Interplanetary

*Theme: windows and logistics.*

- **Propulsion:** nuclear thermal rocket (NTR), ★Ion/Hall thrusters (very low thrust, burns run during timewarp), resistojets
- **Power:** RTGs, compact fission reactors, ★Heat radiators (introduces waste heat)
- **Aero/Thermal:** inflatable heat shields, ★Aerocapture
- **Industry:** ★ISRU drills & refineries, propellant depots
- **Habitation:** long-duration modules, recycling life support, radiation shelters
- **Science:** rovers, atmospheric probes, ★Transfer window planner
- **Control:** deep-space relays, ★Signal delay (probes need command queues)
- **Milestones:** land on Rust, crewed mission beyond Lumen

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
- **Physics:** ★Relativity. Time dilation affects crew aging vs home-system time. Contracts can expire while you're away. Doppler shift affects comms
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

---

## 10. Game modes

- **Sandbox:** everything unlocked, infinite funds, physics toggles.
- **Science:** tech tree only, no money.
- **Career:** full systems.
- **Hardcore Career:** permadeath, realism toggles on, failure-prone prototypes.
- **Challenges:** hand-made scenarios ("Rescue a crew from a decaying orbit with 1,200 m/s").
- **Historical replays:** recreate famous mission profiles, using generic parts.

---

## 11. Technical notes

- **Physics:** double-precision positions with a floating origin (move the world around the player) to avoid floating-point jitter.
- **Integrators:** RK4 or semi-implicit Euler for the active vessel. Unloaded vessels move "on rails" analytically (Kepler's equations).
- **Rigid-body joints:** simple spring joints between parts, so wobble and breaking work naturally.
- **Timewarp:** physics timewarp up to 4×. Rails timewarp up to 100,000×+ when not thrusting. Low-thrust engines (ion, fusion) need a "burn under warp" mode.
- **Relativity:** only kicks in at high fractions of c. Use proper time for crew and coordinate time for the world.
- **Moddability:** define parts, planets and tech nodes in JSON/YAML from day one. Communities will extend the tech tree further.

---

## 12. Signature ideas that set it apart

- **Milestone gates:** the tech tree is unlocked by doing things, not just collecting points.
- **A new main constraint each era:** fuel, then heat, then radiation, then time, then exotic matter.
- **Fly once, automate forever:** routes you fly by hand become logistics lines.
- **Relativity has consequences:** a 20-year journey at 0.9c returns to a home system decades older.
- **Scale progression:** you start with a 3 m rocket and end by moving a star, all in one continuous save.
