# Balance table

> Generated from `data/*.json` by `src/sim/career/balanceTable.ts`. Do not edit by hand: run
> `UPDATE_BALANCE_TABLE=1 npx vitest run src/sim/career/balanceTable.test.ts` after a data change. The test fails while this file is stale.

**90 parts, 60 tech nodes (68543 science in all), 17 milestones.**

## Parts

| Part | Mass (kg) | Cost | Size (m) | What it does | Unlocked by |
|---|---:|---:|---|---|---|
| Capsule | 800 | ₣4,000 | 1 × 1 | crewed command; battery 2 MJ; radio 50 Mm; Crew report: base 8, cap 8, sent 100% (landed, lowAir, highAir, lowSpace, highSpace; biomes landed, lowAir) | Sounding rockets |
| Propellant Tank | — | ₣150/m³ | 1 × 1.5 | dry 12.5% of propellant; 0.5–4 m wide | Liquid engines |
| Engine A | 1500 | ₣3,000 | 1 × 1.25 | 400 kN, Isp 320/280 s; gimbal 3° | Liquid engines |
| Gimbal Engine | 1650 | ₣4,500 | 1 × 1.25 | 400 kN, Isp 320/280 s; gimbal 6° | — |
| Decoupler | 50 | ₣300 | 1 × 0.25 | stack decoupler | Staging |
| Parachute | 100 | ₣500 | 0.5 × 0.25 | chute 1600 m² | Sounding rockets |
| Vacuum Engine | 700 | ₣4,500 | 1.25 × 1.5 | 100 kN, Isp 345/90 s; gimbal 2° | Vacuum engine |
| Lander Engine | 250 | ₣2,000 | 0.75 × 0.75 | 45 kN, Isp 315/270 s; gimbal 4° | Lander engine |
| Radial Decoupler | 60 | ₣400 | 0.25 × 0.75 | radial decoupler | Side boosters |
| Radial Mount | 40 | ₣200 | 0.25 × 0.75 | radial mount (never separates) | Wider tanks |
| Landing Leg | 90 | ₣700 | 0.375 × 1.5 | landing leg | Landing legs |
| Drogue Chute | 25 | ₣250 | 0.5 × 0.25 | drogue 20 m² | Re-entry |
| Solid Rocket Motor | 300 | ₣900 | 1 × 2 | 307.2 kN, Isp 210/180 s; solid, 2670 kg propellant | Sounding rockets |
| Heavy Engine | 5500 | ₣9,000 | 2 × 1.75 | 1.5k kN, Isp 300/285 s; gimbal 3° | Heavy lifters |
| Nuclear Engine | 2500 | ₣12,000 | 1 × 2 | 60 kN, Isp 800/185 s; gimbal 2° | Nuclear propulsion |
| Ion Engine | 250 | ₣9,000 | 0.75 × 0.75 | 1.5 kN, Isp 4000/150 s; draws 1000 W | Electric propulsion |
| Resistojet | 40 | ₣1,500 | 0.5 × 0.5 | 0.4 kN, Isp 600/150 s; draws 300 W | Electric propulsion |
| Fairing | 60 | ₣600 | 1.25 × 1.5 | fairing | Side boosters |
| Strut | 12 | ₣80 | 0.125 × 1 | strut | Side boosters |
| Truss | 40 | ₣150 | 0.5 × 2 | structural truss, braces 900 kN; up to 20 m long, 0.25–2 m wide | Side boosters |
| Girder | 60 | ₣120 | 0.25 × 2 | structural girder, braces 1200 kN; up to 20 m long, 0.125–1 m wide | Side boosters |
| Box Frame | 30 | ₣100 | 1 × 1 | structural frame, braces 500 kN; up to 10 m long, 0.25–4 m wide | Side boosters |
| Pipe | 6 | ₣30 | 0.125 × 1 | cosmetic pipe; up to 20 m long, 0.0625–0.5 m wide | Side boosters |
| Hull Panel | 15 | ₣40 | 1 × 1 | cosmetic panel; up to 10 m long, 0.0625–4 m wide | Side boosters |
| Foil Panel | 5 | ₣30 | 1 × 1 | cosmetic foil; up to 10 m long, 0.0625–4 m wide | Side boosters |
| Heat Shield | 200 | ₣1,200 | 1 × 0.25 | ablator 50% of mass | Re-entry |
| Inflatable Heat Shield | 150 | ₣4,000 | 1 × 0.25 | ablator 50% of mass; inflates to 3.25 m | Aerobraking |
| Nose Cone | 40 | ₣200 | 1 × 0.75 |  | Side boosters |
| Adapter | 120 | ₣400 | 2 × 0.75 | adapter | Heavy lifters |
| Reaction Wheel | 100 | ₣1,500 | 1 × 0.5 | reaction wheel 3000 N·m | Attitude control |
| Launch Clamp | 0 | ₣200 | 0.375 × 2.5 | launch clamp: holds the rocket until staged | — |
| Light | 5 | ₣100 | 0.25 × 0.125 | light, 40 m | — |
| RCS Block | 40 | ₣500 | 0.25 × 0.375 | RCS 1000 N, Isp 220 s | Docking |
| Docking Port | 50 | ₣800 | 1 × 0.25 | docking port | Docking |
| Side Docking Port | 50 | ₣800 | 0.375 × 0.75 | docking port | Docking |
| Thermometer | 10 | ₣300 | 0.25 × 0.125 | Thermometer: base 8, cap 8, sent 50% (landed, lowAir, highAir, lowSpace; biomes landed, lowSpace) | Basic instruments |
| Barometer | 10 | ₣400 | 0.25 × 0.125 | Barometer: base 12, cap 12, sent 50% (landed, lowAir, highAir; biomes landed, lowAir) | Basic instruments |
| Magnetometer | 15 | ₣900 | 0.25 × 0.125 | Magnetometer: base 16, cap 20, sent 50% (highAir, lowSpace, highSpace; biomes none) | Magnetic fields |
| Medium Sampler | 20 | ₣2,500 | 0.25 × 0.125 | Interstellar medium sample: base 12, cap 16, sent 50% (lowSpace, highSpace; biomes none) | Magnetic sails |
| Deep Field Camera | 20 | ₣2,500 | 0.25 × 0.125 | Far-out observation: base 12, cap 15, sent 100% (lowSpace, highSpace; biomes none) | Relativistic navigation |
| Seismometer | 30 | ₣1,200 | 0.25 × 0.125 | Seismometer: base 24, cap 30, sent 50% (landed; biomes landed) | Surface science |
| Probe Core | 60 | ₣1,500 | 1 × 0.5 | probe, 25 W (+30 W SAS); battery 100 kJ; radio 30 Mm | Probes |
| Battery Pack | 90 | ₣1,200 | 1 × 0.5 | battery 1.5 MJ | Solar power |
| Battery Cell | 12 | ₣300 | 0.25 × 0.125 | battery 100 kJ | Probes |
| Solar Cells | 8 | ₣500 | 0.375 × 0.125 | solar 45 W | Probes |
| Fuel Cell | 25 | ₣1,500 | 0.25 × 0.25 | fuel cell 200 W | — |
| Whip Antenna | 5 | ₣250 | 0.125 × 0.375 | radio 3 Gm | Probes |
| Solar Array | 30 | ₣1,800 | 0.125 × 1.25 | solar 120 W, deploys | Solar power |
| Large Solar Array | 150 | ₣6,000 | 0.125 × 2.5 | solar 1200 W, deploys | Advanced solar |
| RTG | 80 | ₣8,000 | 0.375 × 0.5 | generator 100 W | Radioisotope power |
| Fission Reactor | 900 | ₣20,000 | 1 × 1 | reactor 3000 W, needs radiators for 1 MW | Fission power |
| Radiator | 60 | ₣3,000 | 0.125 × 1.5 | radiator 3 MW | Fission power |
| Long Antenna | 9 | ₣700 | 0.125 × 0.75 | radio 8 Gm | Dish antennas |
| Dish Antenna | 20 | ₣1,500 | 0.375 × 0.375 | radio 20 Gm | Dish antennas |
| Relay Dish | 45 | ₣4,000 | 0.75 × 0.75 | radio 80 Gm, relay | Relays and fuel cells |
| Small Relay | 30 | ₣1,800 | 0.5 × 0.5 | radio 12 Gm, relay | Relays and fuel cells |
| Cryo Tank | — | ₣150/m³ | 2 × 3 | dry 12% of propellant; 0.5–4 m wide | Fusion drives |
| Sphere Tank | — | ₣150/m³ | 3 × 3 | dry 7.000000000000001% of propellant; 1–6 m wide | Fusion drives |
| Inflatable Sphere | — | ₣150/m³ | 1.25 × 1 | dry 2.5% of propellant; 1.25–1.25 m wide | Fusion drives |
| Fusion Drive | 8000 | ₣60,000 | 2 × 3 | 300 kN, Isp 20000/1000 s; gimbal 1° | Fusion drives |
| Fusion Torch | 25000 | ₣150,000 | 3.5 × 5 | 1.5k kN, Isp 12000/600 s; gimbal 1° | Fusion drives |
| Atmospheric Scoop | 1200 | ₣20,000 | 2 × 1.5 |  | Fusion drives |
| Magnetic Scoop | 600 | ₣15,000 | 0.5 × 1.5 |  | Fusion drives |
| Cryo-Cooler | 300 | ₣8,000 | 0.5 × 1 |  | Zero boil-off cryo |
| Penning Trap I | — | ₣150/m³ | 0.625 × 0.75 | dry 0% of propellant; 0.625–0.625 m wide | Antimatter physics |
| Penning Trap II | — | ₣150/m³ | 1.25 × 1.5 | dry 0% of propellant; 1.25–1.25 m wide | Penning traps II |
| Penning Trap III | — | ₣150/m³ | 2.5 × 4 | dry 5% of propellant; 1–5 m wide | Penning traps III |
| Accelerator Ring I | 20000 | ₣500,000 | 8 × 1 |  | Antimatter physics |
| Accelerator Ring II | 50000 | ₣2,000,000 | 12 × 1.5 |  | Production: micrograms |
| Accelerator Ring III | 120000 | ₣8,000,000 | 18 × 2 |  | Production: milligrams |
| Accelerator Ring IV | 300000 | ₣30,000,000 | 25 × 2.5 |  | Production: grams |
| Accelerator Ring V | 800000 | ₣120,000,000 | 40 × 3 |  | Production: kilograms |
| Accelerator Ring VI | 2000000 | ₣500,000,000 | 60 × 4 |  | Production: tons |
| Fusion Power Plant | 60000 | ₣3,000,000 | 4 × 3 |  | Fusion reactors |
| Antimatter Reactor | 15000 | ₣5,000,000 | 2.5 × 2.5 |  | Antimatter reactors |
| Catalyzed Fusion Drive | 30000 | ₣8,000,000 | 3.5 × 5 | 2k kN, Isp 60000/1000 s; gimbal 1° | Catalyzed fusion drive |
| Beam-Core Drive | 40000 | ₣40,000,000 | 4 × 8 | 8k kN, Isp 18342193.797/1000 s; gimbal 1° | Beam-core drive |
| Bussard Ramjet | 40000 | ₣60,000,000 | 5 × 6 |  | Bussard ramjet |
| Ramjet Field Coil | 8000 | ₣15,000,000 | 2.5 × 3 |  | Bussard ramjet |
| Magnetic Sail Coil | 12000 | ₣20,000,000 | 3.75 × 2 |  | Magnetic sails |
| Light Sail | 0.5 | ₣200,000 | 0.625 × 0.25 |  | Light sails |
| Light Sail L | 8 | ₣800,000 | 1.25 × 0.25 |  | Interstellar probes |
| Laser Array I | 600000 | ₣400,000,000 | 10 × 12 |  | Laser arrays I |
| Laser Array II | 4000000 | ₣2,000,000,000 | 15 × 15 |  | Laser arrays II |
| Whipple Shield | 5250 | ₣2,000,000 | 2.5 × 0.5 |  | Whipple shields |
| Whipple Shield L | 21000 | ₣6,000,000 | 5 × 0.75 |  | Whipple shields |
| Active Dust Shield | 3000 | ₣25,000,000 | 2.5 × 1 |  | Active dust shields |
| Interstellar Probe Core | 0.4 | ₣500,000 | 0.625 × 0.25 | probe, 0.01 W (+0 W SAS); battery 20 kJ; radio 30 Mm | Relativistic navigation |
| Droplet Radiator | 200 | ₣40,000 | 0.25 × 2.5 | radiator 30 MW | Droplet radiators |
| Deep Space Dish | 250 | ₣60,000 | 1.5 × 1.5 | radio 30000 Tm | Deep space network |

Propellant costs ₣0.4 per kg. Recovery refunds 80% of parts and 80% of propellant left (of the share the career paid itself).

## Tech nodes

| Node | Science | Needs | Milestones | Unlocks |
|---|---:|---|---|---|
| Sounding rockets | 0 | — | — | Capsule, Parachute, Solid Rocket Motor, tanks ≤ 1 m wide, tanks ≤ 2 m long, thrust limit down to 50% |
| Liquid engines | 15 | Sounding rockets | — | Propellant Tank, Engine A, tanks ≤ 1 m wide, tanks ≤ 2.5 m long |
| Staging | 5 | Liquid engines | — | Decoupler |
| Wider tanks | 20 | Liquid engines | — | Radial Mount, tanks ≤ 1.5 m wide |
| Stability system | 18 | Sounding rockets | — | SAS prograde, SAS retrograde, SAS radialOut, SAS radialIn |
| Heavy tanks | 90 | Wider tanks, Staging | orbit | tanks ≤ 2 m wide, tanks ≤ 9.5 m long |
| Orbital navigation | 45 | Stability system | orbit | SAS maneuver, maneuver nodes |
| Longer stages | 20 | Staging, Liquid engines | — | tanks ≤ 5 m long |
| Re-entry | 15 | Orbital navigation | orbit | Heat Shield, Drogue Chute |
| Deep throttling | 45 | Stability system | orbit | thrust limit down to 10% |
| Vacuum engine | 45 | Staging, Wider tanks, Stability system | reachSpace | Vacuum Engine |
| Lander engine | 90 | Deep throttling | lumenFlyby | Lander Engine |
| Side boosters | 45 | Staging, Heavy tanks | orbit | Radial Decoupler, Nose Cone, Strut, Fairing, Truss, Girder, Box Frame, Pipe, Hull Panel, Foil Panel |
| Landing legs | 90 | Lander engine | — | Landing Leg |
| Docking | 160 | Orbital navigation | orbit | Docking Port, Side Docking Port, RCS Block, SAS target, SAS antiTarget |
| Basic instruments | 5 | Sounding rockets | — | Thermometer, Barometer |
| Magnetic fields | 45 | Basic instruments, Stability system | — | Magnetometer |
| Surface science | 90 | Basic instruments, Deep throttling | — | Seismometer |
| Probes | 45 | Stability system | reachSpace | Probe Core, Battery Cell, Solar Cells, Whip Antenna |
| Solar power | 90 | Probes | — | Battery Pack, Solar Array |
| Dish antennas | 160 | Probes | orbit | Long Antenna, Dish Antenna |
| Relays and fuel cells | 300 | Dish antennas, Solar power | — | Small Relay, Relay Dish |
| Attitude control | 45 | Stability system | reachSpace | Reaction Wheel |
| Heavy lifters | 300 | Heavy tanks | returnFromLumen | Heavy Engine, Adapter, tanks ≤ 4 m wide |
| Electric propulsion | 650 | Relays and fuel cells | halcyonOrbit | Ion Engine, Resistojet |
| Advanced solar | 300 | Solar power | halcyonOrbit | Large Solar Array |
| Radioisotope power | 550 | Advanced solar | one of emberLanding / vesperLanding / rustLanding | RTG |
| Nuclear propulsion | 650 | Vacuum engine, Heavy lifters | halcyonOrbit | Nuclear Engine, Radiator |
| Fission power | 750 | Radioisotope power | rustLanding | Fission Reactor, Radiator |
| Aerobraking | 300 | Re-entry | halcyonOrbit | Inflatable Heat Shield |
| Fusion drives | 1200 | Nuclear propulsion, Fission power | — | Cryo Tank, Sphere Tank, Inflatable Sphere, Fusion Drive, Fusion Torch, Atmospheric Scoop, Magnetic Scoop |
| Fusion reactors | 1800 | Fusion drives | — | Fusion Power Plant |
| Droplet radiators | 1500 | Fusion drives | — | Droplet Radiator |
| Zero boil-off cryo | 1200 | Fusion drives | — | Cryo-Cooler |
| Deep space network | 2500 | Relays and fuel cells, Fusion drives | — | Deep Space Dish |
| Stellar cartography | 1500 | Deep space network | — |  |
| Bigger launchpad | 20 | Sounding rockets | — |  |
| Heavy launchpad | 90 | Bigger launchpad | — |  |
| Super-heavy launchpad | 300 | Heavy launchpad | — |  |
| Unlimited launch complex | 750 | Super-heavy launchpad | — |  |
| Antimatter physics | 1500 | Fusion reactors | — | Penning Trap I, Accelerator Ring I |
| Production: micrograms | 1000 | Antimatter physics | — | Accelerator Ring II |
| Penning traps II | 1500 | Antimatter physics | — | Penning Trap II |
| Production: milligrams | 1500 | Production: micrograms | — | Accelerator Ring III |
| Catalyzed fusion drive | 2000 | Production: milligrams, Penning traps II | — | Catalyzed Fusion Drive |
| Production: grams | 1800 | Production: milligrams | — | Accelerator Ring IV |
| Antimatter reactors | 1800 | Production: grams, Penning traps II | — | Antimatter Reactor |
| Penning traps III | 2200 | Penning traps II, Production: grams | — | Penning Trap III |
| Production: kilograms | 2200 | Production: grams | — | Accelerator Ring V |
| Beam-core drive | 2500 | Penning traps III, Production: kilograms | — | Beam-Core Drive |
| Production: tons | 2000 | Production: kilograms | — | Accelerator Ring VI |
| Relativistic navigation | 2800 | Beam-core drive | — | Interstellar Probe Core, Deep Field Camera |
| Whipple shields | 2800 | Beam-core drive | — | Whipple Shield, Whipple Shield L |
| Magnetic sails | 3200 | Relativistic navigation, Deep space network | — | Magnetic Sail Coil, Medium Sampler |
| Light sails | 3200 | Relativistic navigation | — | Light Sail |
| Laser arrays I | 3600 | Light sails | — | Laser Array I |
| Interstellar probes | 3600 | Light sails, Deep space network | — | Light Sail L |
| Active dust shields | 4000 | Whipple shields | — | Active Dust Shield |
| Bussard ramjet | 4500 | Magnetic sails | — | Bussard Ramjet, Ramjet Field Coil |
| Laser arrays II | 5000 | Laser arrays I | — | Laser Array II |

## Milestones

| Milestone | Funds | Science |
|---|---:|---:|
| reach10km | ₣6,000 | 5 |
| reachSpace | ₣12,000 | 10 |
| orbit | ₣25,000 | 20 |
| returnFromSpace | ₣10,000 | 10 |
| lumenFlyby | ₣25,000 | 20 |
| lumenOrbit | ₣30,000 | 30 |
| lumenLanding | ₣50,000 | 50 |
| returnFromLumen | ₣80,000 | 60 |
| firstDocking | ₣20,000 | 15 |
| halcyonOrbit | ₣40,000 | 40 |
| pipVisit | ₣30,000 | 30 |
| emberLanding | ₣100,000 | 80 |
| vesperLanding | ₣100,000 | 80 |
| rustLanding | ₣120,000 | 100 |
| rustMoonLanding | ₣150,000 | 120 |
| firstSatellite | ₣20,000 | 20 |
| firstRelay | ₣35,000 | 30 |
| **all** | **₣853,000** | **720** |

## Launchpad, funds floor, sponsorship

| Level | Mass limit | Upgrade cost |
|---:|---:|---:|
| 0 | 2.7 t | ₣0 |
| 1 | 4.5 t | ₣8,000 |
| 2 | 9 t | ₣18,000 |
| 3 | 30 t | ₣40,000 |
| 4 | 100 t | ₣100,000 |

Starting funds ₣25,000. Funds floor ₣9,000, then ₣12,000 after reachSpace, ₣30,000 after orbit, ₣45,000 after lumenFlyby.

Sponsorship on recovery (× the body's science multiplier, best place reached): landed ₣3,000, lowAir ₣0, highAir ₣1,000, lowSpace ₣3,000, highSpace ₣4,000.

## Science values

KSP-style (Milestone KS): a subject is experiment × body × situation (× biome where the experiment cares). Its cap is the experiment's cap times the multiplier below; each result handed in pays (cap − collected) × base / cap, times the transmit share when sent.

| Body | Landed | Flying low | Flying high | Space low | Space high | Biomes | Sponsorship × |
|---|---:|---:|---:|---:|---:|---|---:|
| cradle | 0.6 | 0.8 | 1 | 1.2 | 1.5 | Green coast, Launch plains, Dune seas, Badlands, Polar sea, Cold crags, Great ocean | 1 |
| lumen | 4 | — | — | 3 | 2 | Dark maria, Highlands, Crater fields, Rille valleys | 4 |
| halcyon | — | — | — | 25 | 2 | — | 2 |
| ember | 13 | — | — | 10 | 8 | Noon plains, Dusk edge, Night side, Dawn edge | 3 |
| vesper | 6 | 4.5 | 4.5 | 5 | 4 | Lowlands, Plateaus, Rift valleys, High peaks | 4 |
| rust | 7 | 4.5 | 4.5 | 5.5 | 4 | Dust plains, Canyons, Frost plains, Old volcanoes | 4.5 |
| pip | 3.5 | — | — | 2.5 | 2 | Salt flats, Ice ridges, Great basin, Frosted lowlands | 3 |
| flint | 5 | — | — | 4 | 3 | Scarps, Gray plains, Polar crater, Long ridge | 3 |
| ash | 5.5 | — | — | 4.5 | 3.5 | Cinder fields, Old vents, Ash dunes, Highlands | 3.5 |
| squall | 9 | — | — | 7 | 5.5 | Lava lakes, Sulfur plains, Vent fields, Cold crust | 5 |
| gale | 9.5 | — | — | 7.5 | 6 | Grooved terrain, Dark plains, Bright rays, Ice cliffs | 5 |
| rime | 11 | — | — | 8 | 6.5 | Frost plains, Great crater, Ridges, Far side | 5.5 |
| veil | 12 | 9 | 8 | 8.5 | 7 | Methane lakes, Dune belt, Shorelines, Ice highlands | 6 |
| tempest | — | 10 | 8 | 7 | 5.5 | — | 5 |
| titanus | — | 12 | 9.5 | 8.5 | 6.5 | — | 6 |
| aster | — | 14 | 11 | 10 | 7.5 | — | 6.5 |
| glint | 13 | — | — | 10 | 8 | Geyser fields, Pitted terrain, Nitrogen frost, Smooth plains | 6.5 |
| cinder | — | — | — | 12 | 8 | — | 4 |
| gloam | 14 | 9 | 9 | 11 | 8 | Sunward Basin, Twilight Ring, Nightside Ice, Twilight Ring | 9 |
| neighborhood | — | — | — | 500 | 900 | — | 6 |
| kindle | — | — | — | 30 | 15 | — | 6 |
| spark | — | — | — | 30 | 15 | — | 6 |
| tinder | 40 | 25 | 25 | 25 | 18 | — | 12 |
| soot | 45 | — | — | 28 | 18 | — | 12 |
| lantern | — | — | — | 1500 | 1100 | — | 15 |
| maw | — | — | — | 4000 | 1800 | — | 20 |
