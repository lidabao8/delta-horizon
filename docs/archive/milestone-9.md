# Milestone 9: Probes, power and comms

> **APPROVED 2026-11-20 (the user), build all of it.** The user's answers win over everything below: (1) **solar power falls with distance from Halcyon and shadow counts; no dust storms** (Rust's storms are cut); (2) **a lost link never stops the player controlling a probe; it only stops sending data** (decision 11); (3) **a probe with no charge loses steering, SAS (and RCS) and transmitting**; staging and engines still work; (4) **capsules get a built-in battery and antenna, so nothing existing changes**; (5) the user **cannot play-test now**, so balance is by script, as in Milestones 10 and 11. One milestone, built in the order of the steps below (9a to 9d).

**Goal:** electricity becomes the thing that keeps an uncrewed craft alive: a probe has a battery, makes power from the sun (less far out, none in a planet's shadow), spends it on its reaction wheels and on sending science home, and needs a radio link (range and line of sight, relays) to send science. A "first satellite" is now a real mission.

## Rules and starting values

**Units.** Charge is stored in joules (`chargeJ`), power in watts. A game day is not used here.

**Charge.** A vessel has one pool of charge, capped by the batteries it carries (the sum over its parts, docked partners included). `chargeJ` is optional on the vessel and **absent means full**, so every vessel that never loses charge is saved and simulated exactly as before (the goldens hold bit for bit). Over a step the pool changes by (generation − draw) × time, clamped between 0 and capacity.

**Generation.**
- *Solar:* a part's `solar.wattsAtHome` is its output at Cradle's mean distance (1.5e10 m) in full sun. Output = wattsAtHome × (1.5e10 / d)² × lit, where d is the vessel's distance from Halcyon's centre and lit is 1 in the sun and 0 when any body stands between the vessel and Halcyon (shadow comes from the body the vessel is at, its moons and its parent planet). No pointing: panels always face the sun. Flux is 6.6× at Ember, 1.9× at Vesper, 1× at Cradle, 0.43× at Rust. Body-mounted cells (`deploys` absent) work everywhere; **deployable arrays** (`deploys: true`) open by themselves in vacuum (air density 0) and are folded in air, so they give nothing there (no new vessel state, no staging change).
- *Fuel cell:* `fuelCell.watts` of output, burning `propellantKgPerS` from the vessel's tanks. It load-follows: it runs only to cover what the sun and the pool do not (the deficit), up to its watts, and only while there is propellant.
- *Built-in:* a capsule has a battery and no generation and no draw, so its pool never moves (the battery is there for sending science).

**Draw.** A probe core (`command.uncrewed`) draws `drawW` always and `sasDrawW` more while SAS is on or the player is steering or translating. A capsule draws nothing. Sending one experiment costs `tuning.power.transmitJ`.

**No charge.** A vessel whose command parts are all uncrewed, with charge 0: the wheels, SAS and RCS stop and cost nothing, so the sun can bring it back; its SAS is switched off when it goes dark (the held keys work again once charge returns), it cannot send science, and it is not a relay. Staging, engines, parachutes and the map all still work. A vessel with a capsule is never controlled by charge.

**Rails catch-up (required by CLAUDE.md).** Over one physics step the sun is sampled once. Over a rails-warp tick the vessel's own orbit is sampled 24 times over the tick (or over the last orbit, when the tick is longer than one orbit) for the lit fraction and the flux; the mean generation, the draw and the fuel cell's deficit follow in one closed-form step per tick. A battery too small to bridge a shadow is therefore treated as sustained by the orbit average under warp, and shown honestly in physics (the probe goes dark in the shadow); a dark probe is never destroyed.

**Comms.** A radio has `rangeM` and may be a `relay`. Two nodes link when their distance is at most the shorter of their two ranges and no body stands between them. The ground station is Cradle itself (range 1e12 m, so the vessel's antenna decides; Cradle never blocks a link to its own station, because the network is all over the world; every other body does). A vessel is a node when it has an antenna and is not debris, and (if it is a probe) has charge. Only relays pass a link on: the network is searched outward from the station through relays. Capsules and probe cores carry a built-in antenna (capsule 5e7 m, probe core 3e7 m, neither a relay), enough for the whole Cradle system; parts give more.

**Transmitting.** Running an instrument now needs a link and charge: with both, it pays its 40% at once as before and the result is also carried (so 60% on return); without, the result is still recorded and carried and the run is paid in full when it is brought home (the career counts it as run at that moment). The automatic situation records a vessel makes by flying (paid 40% as it records) are flight telemetry and are not gated: they are the existing balance.

**Parts** (starting values; see `data/parts.json`): Probe Core (60 kg, uncrewed, 25 W + 30 W SAS, 100 kJ battery, built-in radio 3e7 m), Battery Cell (overlay, 100 kJ), Battery Pack (stack, 1.5 MJ), Solar Cells (overlay, 45 W), Solar Array (side, deployable, 120 W), Fuel Cell (overlay, 200 W), Whip Antenna (overlay, 3e9 m), Dish Antenna (side, 2e10 m), Relay Dish (side, relay, 8e10 m).

## Balance guard

- Existing designs fly exactly as before: no existing golden or expected value changes. A capsule's battery adds no mass, no cost and no draw.
- A probe's early life is forgiving (worked out first, pinned by `probeBalance.test.ts`): a bare probe core lasts about one lap of a 120 km Cradle orbit (1,900 s) with SAS on and two with it off; one Battery Cell makes that three and a half laps with SAS off; one set of Solar Cells averages about 32 W over a lap at Cradle (more than the 25 W the core draws, less than the 55 W of SAS), so it keeps a probe alive with SAS off; the Solar Array (120 W) carries SAS too; the dark third of a lap costs 18 kJ at 55 W, well under the core's 100 kJ. At Rust the same cells fall short (about 16 W).
- The science budget (`scienceBudget.test.ts`) must pass: no new instruments; the new milestone's science is small.

## Formats

- **Save format 15:** a vessel's optional `chargeJ`; migration from 14 (nothing to add), fixture of a format 14 save. Blueprints and designs stay format 4 (new parts only).

## Steps (all built 2026-11-20; commits 9a to 9d)

| # | Step | Done when | Physics core / save format / warp | Advisor |
|---|---|---|---|---|
| 9a-1 | Part data: batteries, solar, fuel cell, probe core, antennas; schema; Zod; tuning `power` and `comms` | Catalog loads; unit tests on the blocks | data | |
| 9a-2 | Sunlight (flux, shadow) and the charge model, in physics steps and the rails catch-up; `chargeJ` in the save (15) | Closed-form catch-up equals small steps within tolerance; saves round-trip; goldens unchanged | **Physics core (step), save 15, warp catch-up** | Before |
| 9a-3 | Probe control loss: wheels, SAS, RCS stop at 0 charge | A dark probe cannot turn; a capsule never loses control | **Physics core (attitude)** | |
| 9b | Fuel cell (load-following, drawing propellant); deployable arrays in vacuum only | Propellant falls at the stated rate; arrays give nothing in air | physics core | |
| 9c-1 | Comm network: line of sight, range, relays | Hand-worked cases: direct, behind a body, one relay, two relays | none (read only) | |
| 9c-2 | Transmitting needs a link and charge; return pays the rest | Experiment tests; career totals right | career | |
| 9d-1 | HUD (charge, power balance, sun or shadow, link), experiments panel, messages | Seen in the browser | none | |
| 9d-2 | Map comm overlay (links as lines) | Seen in the browser | none | |
| 9d-3 | Tech nodes (4), "First satellite" milestone, builder palette group and part graphics, hints, scenarios | Tests; seen in the browser | data | Before done |

## Hand checks (from 78; the user has not played)

78. A probe left in orbit with only its core: it goes dark after a few orbits; the HUD shows the charge falling and the wheels stop.
79. The same probe with Solar Cells: charge holds in sun and falls in shadow; the shadow is visible on the readout.
80. A relay pair: a probe landed on Rust with a whip sends science through a relay satellite and not without it.
81. The map's comm overlay: links drawn from Cradle to a relay to a probe.

## Known limits (written as built; see the handoff)

Panels do not point; shadow is by the host body, its moons and its parent only; a docked partner's own charge is not tracked while docked; charge on a split piece is shared out by capacity; ranges are taken as the vessel's best antenna.

## Questions answered by the user

1 Solar falls with distance and shadow counts, dust storms are cut. 2 A lost link never stops control. 3 A probe with no charge loses steering, SAS and transmitting. 4 Capsules get a built-in battery. 5 No play-testing: balance by script.

## Built (what differs from the plan above)

- **9a** `src/sim/power/` (`summary.ts`: what a vessel's parts do about electricity, cached per assembly; `sunlight.ts`: flux and shadow by segment against sphere) and `src/sim/world/charge.ts` (`advanceCharge`, `catchUpCharge`, `controlLost`, `shareCharge`, `poolCharge`, `powerReadout`). Charge is brought up to date **eagerly**: every `stepPhysics` for every vessel, and `catchUpCharge` after every rails-warp tick, along each vessel's path at the start of the tick (so a sphere change at the end of the tick does not bend it). The advisor's timestamp idea was not needed because of that: `chargeJ` is always as of the world's time. A vessel that makes and spends no power, or whose battery stays full with nothing drawn, comes back as the same object, so nothing existing changes (goldens untouched). Save format 15 (`chargeJ` optional, migration 14 to 15 adds nothing, fixture `save-v14-orbit.json`).
- **9a-3** A dark probe's torque is 0, SAS is off and RCS does not fire (`advanceFlying`, `rcsFiring`, so rails warp's thrusting test agrees); gimbal torque is ignored too. A probe core counts as the rocket's one command part (`designIssues` still says "exactly one capsule"; the message was not reworded).
- **9b** The fuel cell load-follows the deficit and burns the first tanks in part order. Deployable arrays are out only where air density is 0 (no staging, no state). SAS draw applies only to a vessel in physics (never on rails or landed).
- **9c** `src/sim/world/comms.ts`: `commNetwork(world, sim)` finds the routes outward from the station through relays; `transmitStatus`. **Instrument runs only** need a link and charge (`transmitJ` 20 kJ from the pool). The automatic situation science (40% as a capsule or probe records a place) is flight telemetry and stays ungated. A result run without a link is stored and pays in full on recovery (`payRecovery` adds it to `career.experiments`); a stored result can be sent later (run it again: the panel button says Send).
- **9d** Power and link panel (`src/ui/powerPanel.ts`, flight view only), map comm overlay (teal lines, `MapFrame.commLinks`), palette group "Power and radio", drawings for the new parts, four tech nodes (Probes, Solar power, Dish antennas, Relays and fuel cells; 170 science), milestones **First satellite** (20,000 funds, 20 science) and **First relay** (35,000, 30), hints (probe power, no link), four dev scenarios (probe in sun, in shadow, nearly flat, relay pair at Rust).
- **Test changes, with the reason:** `catalog.test.ts` lists the nine new part ids; save tests expect version 15; `goldenReturn.test.ts` researches the tree as it was (the four new nodes are filtered out) so the recorded career list is unchanged; `groundHazards.test.ts` gives one 6-hour physics test a 30 s timeout (it timed out at 5 s when the whole suite ran at once; it was already near the limit). No golden file or expected flight value changed.
