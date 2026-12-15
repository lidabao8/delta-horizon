# Plan: antimatter, relativity and the stars (Eras 8 and 9)

**Status:** umbrella plan, written 2026-12-13, revised the same day after the user asked for more ambition ("flip and burn with constant thrust like antimatter", "far future tech", "a bigger tech tree", "include relativity"). **Approved in outline (user, 2026-12-13).** Milestone N is built (2026-12-13). Milestone R is built (2026-12-14, branch `claude/milestone-r`, not yet merged; plan `docs/milestone-r.md`). Milestone A is built (2026-12-15, branch `claude/milestone-a` from `claude/milestone-r`, not yet merged; plan `docs/milestone-a.md`). Milestone I is built (2026-12-15, branch `claude/milestone-i` from `claude/milestone-a`, not yet merged; plan `docs/milestone-i.md`). Milestone T is built (2026-12-15, branch `claude/milestone-t` from `claude/milestone-i`, not yet merged; plan `docs/milestone-t.md`). Milestone X is built (2026-12-15, branch `claude/milestone-x` from `claude/milestone-t`, not yet merged; plan `docs/milestone-x.md`). Every milestone of this plan is built. Each milestone gets its own detailed plan (data tables, files, tests) before it starts, as the fusion milestone did. Milestone N's plan: `docs/milestone-n.md`, build prompt `docs/milestone-n-prompt.md`.

**Scope lifted (user, 2026-12-13).** The "Eras 0–4" limit in `CLAUDE.md` no longer applies to Eras 8 and 9 and the Era 6–7 pieces the tech tree needs to bridge to them. Era 10 and later stay out. Logged in `docs/decisions.md`.

**Hard rule:** every flight that exists today stays **bit-for-bit the same**. All new physics (straight-line space, relativity, compact objects, antimatter) runs only when a new body, part or frame is involved. `npm run flight-check` must show no change after every milestone unless the user agrees otherwise.

**Focus note.** `CLAUDE.md` says no career work for now. The tech tree is shared by Career and Science games, so new nodes touch Career too (balance-sensitive). The plan tunes costs for Science mode and leaves Career's economy alone.

---

## 1. The numbers that shape everything

Distances are 1/10 of real ones, like the planets: the nearest star is 0.42 light-years away (Proxima's 4.24 ly ÷ 10). The speed of light stays real (299,792,458 m/s). At these distances a 1 g flip-and-burn already reaches half the speed of light, so relativity shows without any tuning.

**Flip-and-burn at constant acceleration** (accelerate half way, flip, brake). Home time is what passes in Halcyon's system; ship time is what the crew lives through. Mass ratio is the relativistic rocket equation, for a drive with exhaust at 0.33c (real beam-core) and at 0.6c (a tuned "fun first" beam-core).

| Target (proposed distance) | Thrust | Top speed | Home time | Ship time | Mass ratio @0.33c | @0.6c |
|---|---|---|---|---|---|---|
| Red dwarf (0.42 ly, 4×10¹⁵ m) | 1 g | 0.57c | 1.35 y | 1.26 y | 51 | 8.7 |
| Red dwarf | 0.3 g | 0.35c | 2.4 y | 2.3 y | 8.9 | 3.3 |
| Binary (0.85 ly) | 1 g | 0.72c | 2.0 y | 1.75 y | 240 | 20 |
| Neutron star (2.1 ly) | 0.3 g | 0.66c | 5.6 y | 5.1 y | 120 | 14 |
| Neutron star | 1 g | 0.88c | 3.6 y | 2.7 y | 4,000 | 96 |
| Black hole, near (10.6 ly) | 1 g | 0.988c | 12.4 y | 4.9 y | 5×10⁶ | 5,000 |
| Black hole, far (106 ly) | 1 g | 0.99984c | 108 y | 9.1 y | 2.5×10¹² | 7×10⁶ |

What this means for play, and why the tech tree has the shape it does:
- **Antimatter rockets** reach the red dwarf and the binary, and the neutron star at gentle thrust.
- **The black hole is out of reach of any rocket.** It needs drives that carry no fuel: a **Bussard ramjet** (scoops hydrogen on the way) or a **laser sail** (pushed from home). That is Era 9's job.
- **Time becomes a resource:** the far black hole costs a crew 9 years and home 108 years. The trip planner shows both before you commit.

## 2. Questions for the user

**Decided (user, 2026-12-13):**
- Scope lifted as above.
- Distances are 1/10 of real (Cinder 4×10¹⁵ m, 0.42 ly) and the speed of light is real (section 1).
- Names: question 7 below, as proposed.
- Milestone N is built on a new branch, `claude/milestone-n`.
- Cinder and Gloam earn science at about double Rust's multipliers; no existing value changes.

**Still open** (questions 1–6, plus two more), each decided before the milestone that needs it:

1. **Beam-core exhaust speed.** Real ≈ 0.33c makes even the binary need a mass ratio of 240. *Recommended: 0.6c* (fun first); the neutron star and binary are then good antimatter targets. **Decided (user, 2026-12-15): 0.6c.**
2. **Black hole distance.** *Recommended: far (≈106 ly, 10¹⁸ m)*, reachable only by ramjet: the strongest "time is a resource" moment. The near option (10.6 ly) is reachable by sail-plus-ramjet with less drama. **Decided (user, 2026-12-15, Milestone T): far, 10¹⁸ m (106 ly), 10⁸ Halcyons.**
3. **Antimatter production rate.** The design says "nanograms per day at first". A 100 t ship to the red dwarf needs hundreds of tonnes of antimatter-plus-matter propellant at 0.6c. *Recommended:* production tiers that grow by about 1,000× each (ng → µg → mg → g → kg → t per day), each a tech node, with every tier needing far more power. Antimatter-catalyzed fusion bridges the gap: it uses grams of antimatter with fusion fuel. **Decided (user, 2026-12-15): six rings, 1 ng to 1 t a day, each 10× the power of the last.**
4. **Free production in warp.** Warp costs nothing, so a factory left running makes antimatter for free. *Recommended:* production draws power, and the big power plants burn fusion fuel harvested at the giants, so antimatter costs a supply chain rather than time. **Decided (user, 2026-12-15): rings draw power; a 250 MW Fusion Power Plant burns deuterium or helium-3 at full rate while on.**
5. **Dust shields while braking.** After the flip, the engine faces forward. *Recommended:* a running antimatter drive's exhaust clears the way and counts as a shield; a coasting ship must point its shield forward. **Decided (user, 2026-12-15, Milestone I): the forward drive counts as the shield.**
6. **Instant comms.** Signal delay was removed earlier. With relativity, a message to the black hole would really take a century. *Recommended: keep comms instant* (gameplay), but data rate falls with Doppler shift and distance. **Decided (user, 2026-12-15, Milestone I): instant, the data rate falls with speed.**
7. **Names** (decided 2026-12-13, as proposed): red dwarf **Cinder** with tidally locked eyeball planet **Gloam**; binary **the Twins** (Castor-like pair, named later); neutron star **Lantern** (a pulsar); black hole **the Maw**. **The Twins' stars named (user, 2026-12-15, Milestone T): Kindle and Spark, with planets Tinder and Soot.**

8. **Boil-off between the stars** (before R). Today's floor (`boilOffSunFloor` 0.25) boils off about 46% of unprotected deuterium on a 1.35-year coast. Keep it, lower it between the stars, or leave it to a cryo tech node?
9. **Tech costs** (before X). New nodes also appear in Career, which is on hold. *Recommended:* tune costs for Science mode and leave Career's economy alone. **Decided (user, 2026-12-15) for Milestone A's 11 nodes: 20,000 science in all.** **Decided (user, 2026-12-15, Milestone X): tune for Science mode, keep A's and I's prices; the tree is 68,543 science.**

## 3. Milestones

Order: **N → R → A → I → T**, with tech nodes added inside each milestone, and a final tech-tree pass (**X**). Each is flight-sensitive except where stated.

### N. The Neighborhood (space between the stars)
**Built 2026-12-13** on branch `claude/milestone-n` (`docs/milestone-n.md`; state in `docs/handoff.md`).

- **A massless root, the Neighborhood.** Halcyon becomes its child, fixed at the origin (every Halcyon-relative number unchanged). Stars sit at fixed positions (`fixedPositionM` in `bodies.json`), each with a sphere of influence set in data (Halcyon ≈ 2×10¹² m).
- **Straight-line space.** Outside every star's sphere there is no gravity; the propagator gets a zero-mass case. The event finder gains "leave a star's sphere" and "enter a star's sphere" (exact line–sphere test).
- **Stellar map:** a third and fourth map scale. The neighborhood (targets as stars with names, distance and light-years), and a 2D slice of the galactic disk drawn in code (spiral arms, the core, "you are here"). Background stars are scenery; only the targets can be visited.
- **Cinder and Gloam** in `bodies.json`. Gloam is tidally locked (rotation = orbit), with a scorched day side, an ice night side and a ring between.
- **Light and boil-off per star.** Each star lights its own system; no sunlight between stars. The boil-off floor over multi-year coasts is reported and asked about, not changed silently.
- **Warp:** extra rails levels (10⁷×, maybe 10⁸×) offered only in interstellar space, so in-system warp is unchanged.
- **Save format bump** (vessels can have the Neighborhood as parent), migration and fixture.
- *Risk:* "the root is the star" assumptions (`sunlight.ts`, `aimedTransfer.ts`, `milestones.ts`, `hints.ts`, `comms.ts`, maybe more).

### R. Relativity
- **Relativistic motion.** Thrust changes momentum (p = γmv), so speed approaches c but never reaches it. Gravity stays Newtonian. The relativistic path switches on only above 1% of c (no existing ship comes near: fusion ships reach a few hundred km/s), so today's flights are untouched.
- **Ship clocks.** Every vessel keeps its own proper time (dτ = dt/γ, plus gravitational slowing near the neutron star and black hole). Saved per vessel.
- **"Relativity follows the crew"** (existing ruling): while you fly a relativistic ship, warp runs at the chosen rate of *ship* time; home time races ahead by γ.
- **Ship systems run on ship time:** boil-off, batteries, trap power, crew aging. Background vessels on rails use home time.
- **HUD and map:** ship clock and home clock side by side, γ, speed as a fraction of c, "home years per ship day", and distance as seen from the ship (contracted).
- **Relativistic flip-and-burn planner:** pick thrust and cruise speed; it shows ship time, home time and propellant needed before you commit. The burn program flies it (extends `world/flipBurn.ts`).
- **Burn warp in free space:** no gravity, so large steps stay accurate; runs at the new warp levels.
- **Look:** in the flight view at high speed the stars crowd toward the front, turn blue ahead and red behind (aberration and Doppler, a Pixi filter).
- A Sonnet session consults the advisor before this milestone (physics core).

### A. Antimatter (Era 8: fuel worth more than anything else)
**Built 2026-12-15** on branch `claude/milestone-a` (`docs/milestone-a.md`; state in `docs/handoff.md`). Departure from this outline: rings run on reactors and power plants, not on the Antimatter Reactor (it would make antimatter from nothing).

- **Antimatter** is a new resource, held only in **Penning traps** (in grams, not volume).
  - A trap needs power every second. If its power runs out, or it takes loads past its limit (a crash, a hard hit), it fails: an explosion scaled by what it holds, which destroys the vessel and anything near it. The game caps the blast radius for play.
  - Warp catch-up: the event finder stops warp before a trap's power runs out on the flown vessel. On background vessels the failure time is computed on each tick and the trap explodes at that moment.
- **Production:** orbital particle accelerator rings, huge parts that turn power into antimatter. Each tier makes about 1,000× more than the last and needs much more power (question 3). Antimatter moves between vessels through docking ports, like fuel today.
- **Antimatter reactor:** large, steady power from a trickle of antimatter. It powers traps, accelerator rings and laser arrays.
- **Engines:**
  - **Antimatter-catalyzed fusion drive:** grams of antimatter plus D or He-3. High thrust and Isp well above the fusion torch. It bridges the fusion and antimatter eras, and is good inside the system.
  - **Beam-core drive:** pure antimatter plus matter, exhaust at 0.33–0.6c (question 1). The interstellar rocket. Large waste heat: radiators matter.
- Antimatter gives no science on its own; production goals (first nanogram, first gram, first tonne) are records.

### I. Interstellar drives and hazards (Era 9: time becomes a resource)
- **Bussard ramjet:** a magnetic scoop that collects interstellar hydrogen (density in `tuning.json`) and fuses it.
  - It needs a minimum speed (proposed 3% of c), reached first with another drive. Above that, thrust grows with speed and it needs no fuel.
  - It works only between stars, where the medium is.
  - The same field can brake against the medium as a **magnetic sail**: the slow way to stop at the far end.
- **Laser sails:**
  - **Laser arrays** are giant station parts at home, powered by reactors. They push any sail vessel in their line of sight, with force 2P/c.
  - The beam spreads with distance, so each array has a range beyond which the push fades.
  - Sails are very light and can't brake on their own: flyby probes, or a magnetic sail to stop.
  - The array keeps pushing while you fly the sail (the array is a background vessel; its power use runs during warp).
- **Forward dust shields:**
  - Dust erodes whatever faces forward, and the energy grows steeply with speed: at 0.2c a grain hits like a bomb.
  - A shield part has ablative mass that wears away.
  - Unshielded front parts take damage, and above a set speed there are rare large hits. They are deterministic: seeded from the vessel and time.
  - Braking with a running drive pointed forward counts as shielded (question 5).
- **Science between stars:** interstellar medium sampling, and observing from far out.

### T. The other targets
**Built (2026-12-15, `claude/milestone-t`; details and changes in `docs/milestone-t.md` section 7).** Tides were left out by the user, so Lantern has no tidal loads; lensing is drawn with plain shapes, not a filter.

- **The Twins:** a binary. The second star orbits the first; patched conics handle it as a star whose parent is a star. Planets orbit one star or the other.
- **Lantern, the neutron star:** a tiny body with enormous gravity.
  - **Tidal loads** pull ships apart through the existing load-based breakage.
  - A **pulsar beam** sweeps round with its spin and heats what it crosses.
  - Gravitational time dilation is measurable in low orbit.
- **The Maw, the black hole:**
  - An event horizon: crossing it loses the ship.
  - An accretion disk and gravitational lensing, drawn with a Pixi filter.
  - Strong time dilation near the horizon: an hour in a tight orbit can be years at home.
  - Orbits stay Newtonian (no precession or innermost stable orbit; said plainly in its info card).
- Each target has science subjects with high multipliers, so the expensive nodes can be paid for.

### X. The bigger tech tree
**Built (2026-12-15, `claude/milestone-x`; details in `docs/milestone-x.md`, "As built").** 60 nodes, 68,543 science. Stellar cartography sits after Deep space network; the station's reach was raised to 3×10¹⁶ m for the Deep Space Dish.

Today the tree has 35 nodes, topped by Fusion (1,200 science). Proposed new branches, about 22 nodes, costs rising from ~1,500 to ~25,000 science (final numbers in each milestone's plan, checked with `npm run science-table`):

| Branch | Nodes (in order) |
|---|---|
| **Fusion era** (splits today's single node) | Fusion drives · Fusion reactors · Droplet radiators · Zero boil-off cryo |
| **Deep space** | Deep space network (long-range dishes) · Magnetic sails · Interstellar probes (medium experiments) · Stellar cartography (star targets on the map) |
| **Antimatter** | Antimatter physics (first trap, nanogram ring) · Penning traps II and III · Production tiers (µg, mg, g, kg, t) · Antimatter reactors · Catalyzed fusion drive · Beam-core drive |
| **Interstellar** | Relativistic navigation (planner, ship clock) · Whipple shields · Active dust shields · Bussard ramjet · Laser arrays I and II · Light sails |

The Sandbox has everything unlocked, as always.

## 4. What each milestone may change

| Milestone | Flight-sensitive | Balance-sensitive | Expected flight-check result |
|---|---|---|---|
| N | Yes (orbit, bodies, world, save) | No | No change. One case to check: an old save with a vessel already escaping past ~2×10¹² m now leaves Halcyon's sphere. |
| R | Yes (flight, world, save) | No | No change (nothing existing goes past 1% of c). |
| A | Yes (parts, power, vessel) | Yes (tech) | No change for existing ships; new tests for traps and drives. |
| I | Yes | Yes (tech) | No change. |
| T | Yes (bodies) | Yes (science multipliers) | No change. |
| X | No | **Yes** | Balance audit and balance table change (new nodes); Career's failing checks stay as they are. |

## 5. Splitting the work

Claude builds the physics and rules skeleton of each milestone (N, R and the trap/production/drive rules of A and I) and the tests. Art, part drawings, panels, text and scenarios go to Gemini as jobs, as in the fusion milestone, and Claude wires them in.

## 6. Left out

- Era 10 and later: warp drives, wormholes, exotic matter, stellar engineering.
- Generation ships, embryo ships, colonies and morale: the game has no population system. Crew aging is shown as a number only.
- Era 5 industry (shipyards, mining chains), except the power-plant fuel link in question 4.
- N-body: still patched conics everywhere, black hole included.

## 7. Risks

- **Size.** This is the largest addition since the inner system: five milestones, each about the size of the fusion milestone.
- Float64 is fine: at 10¹⁸ m it resolves ~128 m in interstellar space, and near a star positions are relative to that star. The renderer must keep the floating origin everywhere at the new zoom levels.
- Relativistic burns at high warp need a careful step rule (mass falls fast, γ grows fast).
- Every time-dependent system must stay right over a century of warp: traps, boil-off, reactors, accelerator output, background lasers.
- Balance: antimatter numbers span 18 orders of magnitude. The tiers keep them readable, but they need care.
