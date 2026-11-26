# Balance table

> Generated from `data/*.json` by `src/sim/career/balanceTable.ts`. Do not edit by hand: run
> `UPDATE_BALANCE_TABLE=1 npx vitest run src/sim/career/balanceTable.test.ts` after a data change. The test fails while this file is stale.

**47 parts, 29 tech nodes (2140 science in all), 17 milestones.**

## Parts

| Part | Mass (kg) | Cost | Size (m) | What it does | Unlocked by |
|---|---:|---:|---|---|---|
| Capsule | 800 | ₣4,000 | 1.25 × 1.2 | crewed command; battery 2 MJ; radio 50 Mm | Sounding rockets |
| Propellant Tank | — | ₣150/m³ | 1.25 × 2 | dry 10% of propellant; 0.6–5 m wide | Sounding rockets |
| Engine A | 700 | ₣3,000 | 1.25 × 1.5 | 400 kN, Isp 320/280 s | Sounding rockets |
| Gimbal Engine | 850 | ₣4,500 | 1.25 × 1.5 | 400 kN, Isp 320/280 s; gimbal 6° | — |
| Decoupler | 50 | ₣300 | 1.25 × 0.2 | stack decoupler | Staging |
| Parachute | 100 | ₣500 | 0.6 × 0.4 | chute 1600 m² | Sounding rockets |
| Vacuum Engine | 350 | ₣4,500 | 1.25 × 1.8 | 120 kN, Isp 350/150 s | Vacuum engine |
| Lander Engine | 180 | ₣2,000 | 0.8 × 0.8 | 45 kN, Isp 315/270 s | Lander engine |
| Radial Decoupler | 60 | ₣400 | 0.3 × 0.8 | radial decoupler | Side boosters |
| Landing Leg | 90 | ₣700 | 0.4 × 2 | landing leg | Landing legs |
| Drogue Chute | 25 | ₣250 | 0.4 × 0.3 | drogue 20 m² | Re-entry |
| Solid Rocket Motor | 300 | ₣900 | 1.25 × 2.4 | 600 kN, Isp 250/225 s; solid, 5007 kg propellant | Solid motors |
| Heavy Engine | 2400 | ₣9,000 | 2.5 × 2.2 | 1.5k kN, Isp 300/285 s | Heavy lifters |
| Nuclear Engine | 2500 | ₣12,000 | 1.25 × 2.6 | 60 kN, Isp 800/185 s | Nuclear propulsion |
| Ion Engine | 250 | ₣9,000 | 0.8 × 0.8 | 1.5 kN, Isp 4000/150 s; draws 1000 W | Electric propulsion |
| Resistojet | 40 | ₣1,500 | 0.5 × 0.4 | 0.4 kN, Isp 600/150 s; draws 300 W | Electric propulsion |
| Fairing | 60 | ₣600 | 1.5 × 2 | fairing | Side boosters |
| Strut | 12 | ₣80 | 0.12 × 1.2 | strut | Side boosters |
| Heat Shield | 200 | ₣1,200 | 1.25 × 0.25 | ablator 50% of mass | Re-entry |
| Inflatable Heat Shield | 150 | ₣4,000 | 1.25 × 0.3 | ablator 50% of mass; inflates to 4 m | Aerobraking |
| Nose Cone | 40 | ₣200 | 1.25 × 1 |  | Side boosters |
| Adapter | 120 | ₣400 | 2.5 × 1 | adapter | Heavy lifters |
| Reaction Wheel | 100 | ₣1,500 | 1.25 × 0.4 | reaction wheel 3000 N·m | Attitude control |
| Launch Clamp | 0 | ₣200 | 0.4 × 3 | launch clamp: holds the rocket until staged | Staging |
| Light | 5 | ₣100 | 0.25 × 0.2 | light, 40 m | Sounding rockets |
| RCS Block | 40 | ₣500 | 0.3 × 0.5 | RCS 1000 N, Isp 220 s | Docking |
| Docking Port | 50 | ₣800 | 1.25 × 0.3 | docking port | Docking |
| Side Docking Port | 50 | ₣800 | 0.4 × 1 | docking port | Docking |
| Thermometer | 10 | ₣300 | 0.3 × 0.2 | instrument 0.1 sci × band (landed, lowAir, highAir, lowSpace, highSpace, flyby) | Basic instruments |
| Barometer | 10 | ₣400 | 0.3 × 0.2 | instrument 0.14 sci × band (lowAir, highAir) | Basic instruments |
| Magnetometer | 15 | ₣900 | 0.3 × 0.2 | instrument 0.16 sci × band (highAir, lowSpace, highSpace, flyby) | Magnetic fields |
| Seismometer | 30 | ₣1,200 | 0.3 × 0.2 | instrument 0.22 sci × band (landed) | Surface science |
| Probe Core | 60 | ₣1,500 | 0.8 × 0.4 | probe, 25 W (+30 W SAS); battery 100 kJ; radio 30 Mm | Probes |
| Battery Pack | 90 | ₣1,200 | 1.25 × 0.5 | battery 1.5 MJ | Solar power |
| Battery Cell | 12 | ₣300 | 0.3 × 0.2 | battery 100 kJ | Probes |
| Solar Cells | 8 | ₣500 | 0.4 × 0.1 | solar 45 W | Probes |
| Fuel Cell | 25 | ₣1,500 | 0.3 × 0.3 | fuel cell 200 W | Relays and fuel cells |
| Whip Antenna | 5 | ₣250 | 0.2 × 0.4 | radio 3 Gm | Probes |
| Solar Array | 30 | ₣1,800 | 0.15 × 1.6 | solar 120 W, deploys | Solar power |
| Large Solar Array | 150 | ₣6,000 | 0.2 × 3 | solar 1200 W, deploys | Advanced solar |
| RTG | 80 | ₣8,000 | 0.5 × 0.6 | generator 100 W | Radioisotope power |
| Fission Reactor | 900 | ₣20,000 | 1.25 × 1.2 | reactor 3000 W, needs radiators for 1 MW | Fission power |
| Radiator | 60 | ₣3,000 | 0.2 × 2 | radiator 3 MW | Fission power |
| Long Antenna | 9 | ₣700 | 0.2 × 0.8 | radio 8 Gm | Dish antennas |
| Dish Antenna | 20 | ₣1,500 | 0.4 × 0.5 | radio 20 Gm | Dish antennas |
| Relay Dish | 45 | ₣4,000 | 0.6 × 0.8 | radio 80 Gm, relay | Relays and fuel cells |
| Small Relay | 30 | ₣1,800 | 0.5 × 0.6 | radio 12 Gm, relay | Relays and fuel cells |

Propellant costs ₣0.4 per kg. Recovery refunds 80% of parts and 80% of propellant left (of the share the career paid itself).

## Tech nodes

| Node | Science | Needs | Milestones | Unlocks |
|---|---:|---|---|---|
| Sounding rockets | 0 | — | — | Capsule, Parachute, Propellant Tank, Engine A, Light, tanks ≤ 1 m wide, tanks ≤ 12 m long, thrust limit down to 50% |
| Staging | 15 | Sounding rockets | — | Decoupler, Launch Clamp |
| Wider tanks | 20 | Sounding rockets | — | tanks ≤ 1.25 m wide |
| Stability system | 15 | Sounding rockets | — | SAS prograde, SAS retrograde, SAS radialOut, SAS radialIn |
| Heavy tanks | 60 | Wider tanks, Staging | orbit | tanks ≤ 2.5 m wide |
| Orbital navigation | 45 | Stability system | orbit | SAS maneuver, maneuver nodes |
| Solid motors | 30 | Staging | — | Solid Rocket Motor |
| Re-entry | 60 | Orbital navigation | orbit | Heat Shield, Drogue Chute |
| Deep throttling | 40 | Stability system | orbit | thrust limit down to 10% |
| Vacuum engine | 60 | Staging, Wider tanks, Stability system | reachSpace | Vacuum Engine |
| Lander engine | 80 | Deep throttling | lumenFlyby | Lander Engine |
| Side boosters | 80 | Staging, Heavy tanks | orbit | Radial Decoupler, Nose Cone, Strut, Fairing |
| Landing legs | 40 | Lander engine | — | Landing Leg |
| Docking | 60 | Orbital navigation | orbit | Docking Port, Side Docking Port, RCS Block, SAS target, SAS antiTarget |
| Basic instruments | 20 | Sounding rockets | — | Thermometer, Barometer |
| Magnetic fields | 40 | Basic instruments, Stability system | — | Magnetometer |
| Surface science | 45 | Lander engine | — | Seismometer |
| Probes | 30 | Stability system | reachSpace | Probe Core, Battery Cell, Solar Cells, Whip Antenna |
| Solar power | 35 | Probes | — | Battery Pack, Solar Array |
| Dish antennas | 45 | Probes | orbit | Long Antenna, Dish Antenna |
| Relays and fuel cells | 60 | Dish antennas, Solar power | — | Small Relay, Relay Dish, Fuel Cell |
| Attitude control | 40 | Stability system | reachSpace | Reaction Wheel |
| Heavy lifters | 150 | Heavy tanks | returnFromLumen | Heavy Engine, Adapter, tanks ≤ 5 m wide |
| Electric propulsion | 160 | Relays and fuel cells | halcyonOrbit | Ion Engine, Resistojet |
| Advanced solar | 120 | Solar power | halcyonOrbit | Large Solar Array |
| Radioisotope power | 180 | Advanced solar | one of emberLanding / vesperLanding / rustLanding | RTG |
| Nuclear propulsion | 250 | Vacuum engine, Heavy lifters | halcyonOrbit | Nuclear Engine, Radiator |
| Fission power | 220 | Radioisotope power | rustLanding | Fission Reactor, Radiator |
| Aerobraking | 140 | Re-entry | halcyonOrbit | Inflatable Heat Shield |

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

Bands: landed 25, lowAir 5, highAir 10, lowSpace 25, highSpace 20; flyby 15. 40% is paid at once, the rest on recovery.

| Body | Multiplier | Regions (multipliers) |
|---|---:|---|
| cradle | 1 | Launch plains 1, Dune seas 1.25, Badlands 1.5, Cold crags 1.75 |
| lumen | 4 | Dark maria 1, Highlands 1.4, Crater fields 1.7, Rille valleys 2 |
| halcyon | 2 | — |
| ember | 3 | Noon plains 1.5, Dusk edge 1, Night side 1.2, Dawn edge 1 |
| vesper | 4 | Lowlands 1, Plateaus 1.3, Rift valleys 1.6, High peaks 1.8 |
| rust | 4.5 | Dust plains 1, Canyons 1.4, Polar caps 1.7, Old volcanoes 2 |
| pip | 3 | — |
| flint | 3 | — |
| ash | 3.5 | — |
