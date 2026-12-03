# Milestone SFS: A Spaceflight Simulator style builder (free placement, adjacency, rotation)

> **BUILT 2026-11-19 (see the notes at the bottom).** Originally a draft written 2026-11-17. Answers to the questions at the end win over everything above them.

**Goal:** the builder behaves like Spaceflight Simulator's (SFS): every part is a free object with a position and a rotation on a grid; two parts are joined when their faces touch (adjacency); everything joined to the capsule is the rocket, and a part touching nothing is not part of it. Parts can be rotated and flipped, so a tank can lie on its side and an engine can point sideways or backward, and a rocket can have thrust in any direction. Select, drag, rotate and delete are direct. Staging and separation work on the connection graph.

## The advisor's review (Opus subagent, 2026-11-17) and what it changed: THIS SECTION WINS over the design and rules below

The review found that the draft's "derived, never stored" join graph breaks a CLAUDE.md rule (blueprints are part instances with `attachedTo` links), re-roots by control part (which would flip crossfeed, drop stages and decoupler pushes after "control from here"), and could add joins the old tree never had (a flush side tank spanning a core decoupler would become a "tie" and the stage would never drop), so "converts exactly" was not safe. It also found readers the draft missed. The design changes to:

1. **Keep `attachedTo` as the stored tree, with a fixed stored root** (the part with `attachedTo: null`, as today). Add an optional per-part `place: { x, y, rot, flip }` (x, y relative to the root's center; mirror twins written as exact negations so they still cancel exactly) and an optional blueprint-level `ties` list. The **builder** works out joins from geometry while you edit, picks each part's parent edge toward the root, and stores them; **the sim never derives adjacency**. One blueprint shape, one assembler: a part without `place` is placed by today's rules, unchanged; a part with `place` takes its transform. Old designs keep their real tree, gain no ties, and "converts exactly" is true by construction. Format still bumps (blueprint 4, design 4, save 12) with migrations and fixtures. This **keeps** the architecture rule; no rule change is needed.
2. **Frame:** the builder table's up, not the capsule's. A rocket stands on the pad as built; SAS and "control from here" use quarter-turn control offsets (`controlOffsetRad` generalized). Separation never rotates a piece's frame, so the debris-root question disappears. Free vessels separate through `splitVessel` (frame-agnostic); `separateStage` and `splitAtDecouplers` stay attached-only and untouched.
3. **Radial decouplers and side docking ports have two faces** (a mount face and an outer/dock face that holds a booster or a partner). Fix in the rules.
4. **Gating:** every new term in code both layouts share (`massProps`, `drag`, `contact`, `forces`, `feed`, `advanceVessel`) is gated so attached assemblies run the identical float operations; every golden test, `mission.test.ts` and `progression.test.ts` run after **every** step. `merged.ts` keeps its `reversed` arithmetic for 0/π placements; docks needing a 90° placement are **refused in the first pass**.
5. **Contact:** one rectangle per part for placed parts. Equivalence (1e-9) covers mass, center of mass, inertia and feed only; contact and drag for free parts are checked by hand-worked figures, not equated with the column heuristics.
6. **Readers added to the audit:** blueprint walkers (`staging.ts` `ringOf`, `subtreeIds`, `piece`; `tree.ts` `onBooster`; `separation.ts`; `testing/flights.ts` Pilot; the schema's single-root check; `scenarios.ts`) and every "thrust along the nose" reader: the burn's Δv along `angleRad` (`advanceVessel.ts` ~477), `totalThrustN` and the HUD thrust, `liftsOff`, `flightPlanning.ts` (Δv left, braking), `maneuverInfo.ts` (burn time), `deltaV.ts` (off-center warning, center of thrust), `gimbalTorqueNm`, the SAS maneuver mode. Half-turn-only code (`ports.ts`, `merged.ts`, `split.ts`, `partDirection`, turned branches in `drag.ts` and `massProps.ts`) is generalized or refuses the case. These belong in F4's "done when", not F9.
7. **Loops:** a fired decoupler **breaks all of its own joins** (recommended; a part it still touches elsewhere is not "held"), so no silent no-op; ties are a builder warning only. (Question 4.)
8. **Order:** F0 extended with a report of every geometric touch that is not a tree edge for every existing design; then the general code on an in-memory, test-only type (F2–F4); then the format and fixtures (F1) once the shape is proven; then F5 onward.
9. This milestone is outside `docs/roadmap.md`'s approved order and needs the user's approval as a milestone.

Where the text below still says "derived, never stored", "root = control part", "free-layout blueprints" or "ties keep a piece", read it as replaced by the list above.

## Where this starts from (read 2026-11-17)

- `npm test` 1,066 pass (108 files), `npm run build` passes, tree clean.
- **The sim is a stack model.** A blueprint is an attachment tree (`attachedTo: {instanceId, node, alongM?, acrossM?}`). `assemble.ts` places a *core column* exactly as a single stack always was, then *side columns* (hanging from radial decouplers, the side of a tank or capsule, or off-axis on a top/bottom face). Every part stays parallel to the vessel's axis. A `StackPart` has `bottomM`, `centreM` (along) and `acrossM`; a part cannot be turned.
- Readers of the stack shape (non-test files): `.columns` 8, `.core` 8, `.sideParts` 10, `acrossM` 27, `coreColumn / columnThrough / sideChildren` 8. Core ones: `feed.ts` (an engine fires when last in its column; tank reach walks the tree), `massProps.ts` (centre of mass along and across, inertia), `drag.ts` (end-on drag per column, side area), `contact.ts` (a rectangle per column and per side part), `overlap.ts`, `staging.ts`, `deltaV.ts`, `separation.ts` and `split.ts` (separation by subtree), `merged.ts` (docking), `ports.ts`, `capture.ts`, `collision.ts`, `advanceVessel.ts` (thrust is a signed scalar along the axis; `offsetM` across gives torque), and in the builder `builder.ts`, `sections.ts`, `tree.ts`, `builderScene.ts`, `render/builderView/`.
- **Useful precedent the documents did not mention:** a docked partner can already be *turned* (`reversed: true`, a 180° turn): its engines push the other way, its legs reach toward the nose, its drag faces swap. So "a part whose axis is not the vessel's" exists in a limited, tested form.
- `docs/archive/milestone-5.md` says "no rotating parts" and "parts still join by attachment links": this milestone is exactly those two lines.

## The design in one paragraph

Add **blueprint format 4** with two layouts. `layout: 'attached'` is today's format 3 exactly (stack designs, every golden record, every save fixture): it migrates by changing its version number only and keeps flying through today's code, bit for bit. `layout: 'free'` stores, for every part, `x`, `y` (meters on the builder table, on a 0.05 m grid), `rot` (quarter turns) and `flip`. The connection graph is **derived** from the transforms (touching faces), never stored. The assembler turns a free blueprint into the same `Assembly` the rest of the sim reads, with the extra general facts (each part's axis direction, the graph with a root and parents) that the general code needs. The builder works on free layouts; opening a stack design in it **converts it exactly** (reading its current assembly's positions) so what you saw is what you get. Loose parts are simply the parts not connected to the capsule, so the workbench's loose-section machinery goes away.

## Rules (starting values, all to be confirmed)

**Geometry**
- Parts are the same solids of revolution, drawn and simulated as rectangles (diameter × height) in the screen plane, now at any of **4 orientations (90° steps)** and optionally flipped (mirror left-right). 90° steps keep every footprint an axis-aligned rectangle, so overlap, contact, drag and the grid stay simple and exact. Free angles are a separate later step (see questions).
- Grid 0.05 m, 0.01 m with Shift, exact with Alt (as now). Positions are of the part's center.
- **The vessel's frame:** its axis is the capsule's up direction (the root's), so a capsule turned sideways makes the whole rocket turn with it. Along/across numbers in the sim are measured in that frame as today.

**Adjacency (connection by touching)**
- Two parts are **joined** when their rectangles share part of an edge: gap at most 0.02 m, overlap along the edge at least 0.1 m, no interpenetration beyond 0.02 m.
- Any face of any part may join any face (SFS-like), except: a **capsule** is the root and may join on any side; **radial decouplers, landing legs, RCS blocks, side docking ports** join by their one inner face (they are side parts); **stack decouplers** join by top and bottom faces only; **docking ports** join by their back face. (To be confirmed.)
- **The root.** A flown vessel's root is its **control part** (`controlPartId`: the capsule, or the capsule the player controls from in a docked vessel with two). A **dropped piece or debris has no capsule**: its root is the part that held it to the rest (the fired decoupler, as boosters are rooted today), and debris with none is rooted at its heaviest part. Separation writes **free-layout blueprints for both halves**, re-expressed in the piece's own frame. The vessel's axis comes from the root's up direction.
- The rocket is the set connected to the root. A tree is derived by breadth first search from the capsule; extra joins that close a loop are kept as **ties**. A decoupler is cut when staged: its edge to its parent (the side toward the capsule) is removed, and the piece beyond it leaves **only if no tie still holds it** (a loop through other parts keeps it, like a strut would).
- Overlapping parts are refused when placing (as today).

**Thrust and feed**
- An engine's thrust is along its own axis (the nozzle is the face opposite its top, after rotation and flip), so a rotated engine pushes sideways or backward. Torque is the cross product of the nozzle position relative to the center of mass and the thrust vector. Mirrored pairs still cancel exactly (the existing sorting trick, generalized).
- An engine **can fire** when nothing is joined to its nozzle face and nothing lies in the plume rectangle beyond it (today's rule, "last in its column", is the special case). Warning "stops it firing" as today.
- **Reach** walks the graph as today: stack decouplers and docking ports are walls; a radial decoupler with crossfeed opens inward only, meaning from the side nearer the capsule to the side farther away; every other join passes propellant. Tanks joined with no decoupler share a drop number and drain as one pool (unchanged rule).

**Staging and separation**
- `stage` stays a per-part field. Separation splits the graph at the fired decoupler(s) of one stage together, as `splitAtDecouplers` does for the tree; the push direction is the join's normal (away from the decoupler's parent), which replaces the column rules of 5b.
- Docking: `merged.ts` places a partner by transform (a rigid transform replaces "turned partner": simpler than today).

**Rendering and flight**
- Parts are drawn rotated and flipped in the builder and in flight; the thrust plume leaves the nozzle face; legs, RCS blocks and ports keep their effect geometry in the part's own frame (rotated with it).

## Records first (nothing flies differently)

| Record | Why |
|---|---|
| Every golden record, `mission.test.ts`, `progression.test.ts`, save fixtures v1–v11, `workbench-v1.json`, design fixtures, the B0 assembly figures | The attached layout must pass **unchanged**, with no re-recording. |
| New: **equivalence test.** Convert every design in `designs.ts`, `docking.ts`, `landers.ts`, `rcs.ts` and the starter rocket to a free layout and assemble it: `assemblyFigures` (mass, center of mass, inertia, drag, contact, feed plan) must agree with the attached assembly to 1e-9 relative, and a **short fixed-command physics run** (N steps at full throttle with fixed steering) must agree at a stated tolerance. No full scripted flight is compared: the pilot's threshold decisions can flip on the last digits | Proves the general code reproduces the stack rules. It cannot be bit for bit (different summation order); that is why the attached path stays. |
| New golden records, in their own file `goldenFree.test.ts` | A sideways-engine rocket, a lying tank with an engine, a loop-held decoupler; recorded only after the user approves the physics of each. |

## Steps (to be ticked when built)

**Status:** [x] F0  [x] F1  [x] F2  [x] F3  [x] F4  [x] F5  [x] F6  [x] F7  [x] F8  [x] F9  [x] F10

**F0. Look first.** Audit every reader of `columns`, `core`, `sideParts`, `acrossM`, `parentId` and the column-key helpers; write, per reader, whether it needs the general form, and write the list into this file. Add the equivalence test harness (converting needs F2; the harness lists the designs). **Done when:** the audit is in this file and the baseline passes. Physics core: no. Advisor: no.

**F1. Format 4 (schema, migrations, fixtures).** `layout`, free parts `{x, y, rot, flip}`, no `attachedTo`; format 3 → 4 changes the version only; designs format 4; save format 12; the workbench record (loose pieces become ordinary free parts; the version 2 record migrates by converting each piece); one helper for the version step (`upgradeBlueprint`), as now. **Tests:** every old fixture loads and flies bit for bit; a free blueprint round-trips; new fixtures `design-v3.json`, `save-v11-*.json`, `workbench-v2.json` (written once, with continuation records). **Save format: yes. Advisor first.**

**F2. Free assembly (position, rotation, adjacency).** `assembleFree`: sizes parts, applies `rot` and `flip`, derives joins, the rooted tree, ties and `parentId`, and fills the existing `Assembly` fields (`allParts`, `columns` as runs of upright parts on a common axis, `sideParts` for side-mount kinds, `lowestM`) plus the new general facts (per-part axis direction, `joins`, `ties`). `vesselAssembly` chooses the path by layout. Exact conversion `freeFromAttached` (attached → free, reading the assembly positions). Overlap rules for free parts. **Tests:** the equivalence test's geometry half; adjacency cases (touch, gap, corner touch, overlap, loop). **Physics core: yes (assembly). Advisor before.**

**F3. Mass, contact, drag for rotated parts.** `massProps` (rotated rectangle inertia, both-axis centers of mass), `contact.ts` (one rectangle per connected run of parts, rotated footprints), `overlap.ts`, `drag.ts` (frontal area and end-on coefficients from the faces that face along the vessel's axis; side area from the projection). **Tests:** hand-worked figures for a tank on its side; equivalence (mass, center of mass, inertia, drag) for the converted designs. **Physics core: yes. Advisor before.**

**F4. Thrust vectors and feed.** Per-engine thrust vector in the vessel frame; sideways thrust adds a force across the axis (the integrator already carries across torque; it needs a force term and the exact-cancellation ordering generalized); the fire rule; reach through the graph; the engineer's panel's thrust figure (vertical component and total); `liftsOff` in `contact.ts` counts only the thrust component along local vertical (sideways engines). **Tests:** a zero-gravity burn by a rotated engine reaches the rocket-equation Δv along its own direction; a mirrored pair of sideways engines cancels exactly; equivalence of feed plans. **Physics core: yes. Advisor before.**

**F5. Staging, separation, docking on the graph.** `autoStage`, `Pilot.stageDue`, the stage list in `staging.ts`, the engineer's panel (`deltaV.ts`), `separation.ts` / `split.ts` (cut at decouplers, ties keep a piece), pumping and ports (`pump.ts`, `ports.ts`), `merged.ts`, `capture.ts`, `collision.ts`. **Tests:** every existing separation, docking and staging test passes through converted designs; a loop-held booster stays on; a decoupler on a sideways stack pushes along the right axis. **Physics core: yes. Advisor before.**

**F6. Builder operations (pure).** `src/sim/vessel/freeBuilder.ts`: add, move, rotate (90°), flip, delete a part; move or delete the connected group (picking up a part takes what is joined to it away from the capsule, as SFS does with a selection; options in the questions); snapping (grid, face-to-face magnet within a reach, edge alignment); mirror twins about the capsule axis; undo; refusals with reasons (overlap, off-grid, "would join nothing"). **Tests** per operation. **Done when:** the tests pass; no gestures yet.

**F7. Builder scene and view.** Replace the section gestures with part gestures: pick up from the grid and drop anywhere; drag placed parts; rotate (a key, with a wheel option) and flip while carrying or selected; join highlights; a loose part is just a part with no join (drawn faded); copy/paste of the selected group; the parts grid and menus keep working; `columnKeys` and the section machinery go. The workbench record shrinks to the free blueprint (plus rocket offset). **Done when:** in the browser the starter rocket can be built from nothing, with a tank turned on its side.

**F8. Converting and mixing old designs.** Opening a stack design in the builder converts it (exact); saving writes format 4 free; "Launch" accepts both layouts. The design library lists both. **Tests:** open, edit, save, load, launch, per old design; the tutorial's builder steps (rewritten) still complete. **Done when:** every library and starter design opens and launches.

**F9. Flight support and drawing.** Rotated and flipped parts, plumes, legs, ports and RCS in flight (`vesselGraphic`, `legs`, `flightView`); the HUD's thrust, off-center and braking figures; collision and capture with turned parts; the scripted pilot flies a rocket with a sideways engine. **New golden records** (`goldenFree.test.ts`). **Done when:** in the browser a rocket with a side-pointing engine flies and turns as expected.

**F10. Hints, documents, review.** Hints for rotate, flip, loose parts; American spelling; `docs/handoff.md`, `docs/design-status.md`, `docs/decisions.md`; hand checks with exact keys.

## What touches the physics core or the save format

| Step | Touches | Advisor |
|---|---|---|
| F1 | Blueprint format 4, design format 4, save format 12, workbench record | Before |
| F2 | Assembly (new free path, old path unchanged) | Before |
| F3 | Mass properties, contact, drag, overlap | Before |
| F4 | Thrust vectors, feed, integrator force/torque | Before |
| F5 | Staging, separation, docking, collision | Before |
| F9 | Records of new flights; drawing | Before declaring done |

## Before calling it done

- F0–F10 ticked; `npm test` and `npm run build` pass; every existing golden record, `mission.test.ts`, `progression.test.ts` and every save fixture unchanged; the equivalence test passes; new fixtures and records written once.
- The advisor has reviewed F1–F5 and the whole.
- Hand checks in `docs/handoff.md`: build the starter rocket in the free builder and fly it to Lumen; a tank on its side; a sideways engine pair; a loop-held booster; open an old design and edit it.

## Risks (to be said plainly)

1. **Size.** About 30 non-test files read the stack shape, and the builder (about 1,400 lines in the scene and view alone) is rewritten. This is the largest milestone so far; I propose 3 sessions (F0–F5 = the sim; F6–F8 = the builder; F9–F10 = flight and review).
2. **Two assemblers** (attached and free) are a lasting cost. The alternative, converting every design to free at load and retiring the stack path, would need re-recording every golden record, which the rules forbid.
3. **Adjacency is ambiguous** (loops, corner touches, a part touching two decouplers). The rules above are my starting values; hand checks will tune them.
4. **Landing and contact** with rotated parts is the least tested area (landing legs on a rotated tank, a side engine reaching below the core).
5. **Gameplay**: sideways thrust and rockets that need a turning trim are new; balance (`progression.test.ts`) is unaffected because existing designs are unchanged, but new designs are untested by `mission.test.ts`.

## My plan unless you say otherwise (not asked)

- Any face joins any face for ordinary parts; side parts join by their inner face (above). Flip is included. Copy/paste of a connected group is included. Magnet snapping to faces and edges plus the grid is included. Box selection and multi-part single-move are **left out** of the first pass. Mirror twins (R) stay as an option.
- **Special parts** (landing legs, RCS blocks, side docking ports, parachute) stay upright and join by their inner face in the first pass; rotating them is a later step.

## Questions for the user (the four that change the plan's shape)

1. **Rotation:** 90° steps plus flip first (recommended: footprints stay rectangles, so everything stays exact); then, as a later step, free angles? Or free angles from the start (needs oriented boxes everywhere, noticeably more work)?
2. **How far "exactly like SFS":** which of these do you want now? (a) any face joins any face; (b) flipping; (c) copy/paste of a group; (d) a connected-group move (pick up a part and what hangs beyond it, as now) *and* a single-part move that leaves the rest; (e) magnet snapping to faces and edges plus grid; (f) selection of several parts with a box; (g) mirror twins kept as an option.
3. **Old designs:** do they keep their stage numbers and behavior exactly when converted (my plan: yes, exactly), and do they stay in the attached layout until you edit them (my plan), or should every old design convert at load?
4. **Special parts** (landing legs, RCS blocks, side docking ports, parachute): may they be rotated (more work: their effect geometry rotates) or stay upright and attach by their inner face only (my plan for the first pass)?
5. **Order:** sim first with a test-only free builder, then the builder, then flight (my plan, 3 sessions), or the builder first on stack-equivalent designs?
6. **Decoupler semantics:** is "a piece held by another join (a loop) does not leave" acceptable, or must a fired decoupler always drop its far side?

## The user's answers (2026-11-17) — these win over everything above

1. **Rotation:** 90° steps plus flip first; free angles a later step.
2. **Old designs: convert all at load.** Read with the review's design this means every old design migrates to format 4 at load (a version step only). Parts without a `place` are placed by today's rules, so nothing flies differently and **no record is re-recorded**. If the user wants every part given an explicit `place` at load (a different flight path), that would change the arithmetic and need every golden record re-recorded, which the project rules forbid without a separate approval: asked back in the hand-off message.
3. **A fired decoupler always drops its own side;** the builder warns about loops.
4. **Order:** simulation (F0–F5), then the builder (F6–F8), then flight and review (F9–F10), three sessions.

Still open: the user's approval of this plan as a whole (nothing is built until given).

## Change of answer 2 (user, 2026-11-19) — wins over the reading above

**Give every part an explicit `place` at load and re-record the golden records.** The migration (format 4) writes each old part's `place` from its current assembly, and every design then flies through the one general path. Consequences, agreed by the user:
- The stack-only path and its "bit for bit" gating are **dropped**: one assembler, one set of formulas. This removes the gating work of review item 4 and most of the equivalence machinery.
- The golden records (`golden*.test.ts`, `goldenFree*`, `goldenWarp`, `goldenRendezvous`, `goldenDocking`) are re-recorded **once, each in its own file** (`UPDATE_GOLDEN=1 npx vitest run <file>`), not with `npm run golden:update`.
- **Safety rule that keeps this cheap and honest:** before re-recording, diff old against new. Every figure must agree within 1e-9 relative (only summation order should differ). A larger difference is a bug to fix, not a record to accept. The F0 equivalence test (mass, center of mass, inertia, feed plans, a short fixed-command physics run) is therefore kept, and it is the proof; save fixtures v1–v11 still load and continue, with continuation records re-recorded the same way.
- `mission.test.ts` and `progression.test.ts` must pass **unchanged** (they are balance checks, not records); if one needs a change, stop and report.


## Session 1 built notes (2026-11-19)

**F0 audit (readers of the stack shape, and what each needed).** Kept as stack-shaped on purpose (all-upright designs and singleton columns for lying parts): `tree.ts` (`columnThrough`, `coreColumn`, `sideChildren`: now used only by `stackAssemble.ts`, migration and `separation`/`staging` for the attached tree), `sections.ts`/`builder.ts`/`builderScene.ts`/`render/builderView` (the builder, session 2). Generalized: `assemble.ts` (now a dispatcher; the old code is `stackAssemble.ts`, the new one `placed.ts`, places from `placement.ts`), `massProps.ts` (`contactShape` spans), `drag.ts` (lying parts: `lyingAreaM2`, side area from the round end), `overlap.ts` (spans), `feed.ts` (`canFire`: nozzle clear, plume strip one diameter long), `forces.ts` and `integrator` (across thrust, torque by height above the center of mass, mirrored pairs cancel exactly), `advanceVessel.ts` (`partDirection`, `partAcrossDirection`, node gain across, `burnTurnRad` for SAS maneuver mode, `gimbalTorqueNm` skips lying engines, `liftsOff` sees only the along part), `deltaV.ts` (TWR on the along part, torque with the lever), `maneuverInfo.ts` (net push), `merged.ts` (`turns` kept through docking; `controlOffsetRad` = turns x quarter turn). Still to do in F5: `staging.ts` (`ringOf`, `subtreeIds`, `activeEngine`, `stageList`, core-only), `separation.ts`, `split.ts`, `ports.ts` (half-turn only; lying ports are refused), `capture.ts`, `collision.ts`, `testing/flights.ts` Pilot, `scenarios.ts`.

**Touches that are not tree edges** (`touchReport.test.ts`, rule: gap <= 0.02 m, overlap >= 0.1 m): none in 15 of 17 designs; the leg lander (engine against both legs) and the boosters with RCS blocks (booster tank against the RCS block) have two each. A geometry-derived join would have changed those; the stored tree keeps them as they were.

**F2/F3/F4 built.** One assembler: every blueprint is placed from `place` (stored, or, until F1 stores them, written by the stack rules), so all designs fly through the general path. `placedEquivalence.test.ts` shows it matches the stack rules on 17 designs within 1e-9 (in fact 1e-15); with `COMPARE_GOLDEN=1` every flight record agrees to 0 and only the assembly-figure records moved by at most 4e-15, so those four files were re-recorded alone. `sideways.test.ts` (hand-worked tank and engine lying on their side) and `sidewaysThrust.test.ts` (rocket equation across the axis, exact cancellation of a mirrored pair, torque by lever) cover rotated parts.

**F1 built.** Blueprint, design format 4; save format 12 (migration 11 to 12 writes each vessel's, partner's and revert world's places); the schema refuses a blueprint with places on some parts only; `parseDesign` writes places on load (`withStoredPlaces`); the workbench record is unchanged (still version 2, the builder strips places while it edits: `BuilderScene.pinned`, and the builder functions strip their input). The advisor subagent (Opus) reviewed the plan: kept the migration where the catalog is, asked for the all-or-none rule and no places written at workbench load (done), warned that continuation records may move by ulps (they did: `flight-starter-early-drops` and `docking/assembly-starter` moved by under 2e-15 and were re-recorded alone), and that vessels launched from the builder carry no places until a load writes them (known; they fly identically). Known wrong value: `flip` is true for anything hung on a right node, including right-hung booster tanks. Fixtures written once: `design-v3.json`, `save-v11-docked.json` (+ `-after`); `format12.test.ts`.

**F5 built.** A vessel with a part lying on its side stages through the splitter (`splitVessel`, which does not assume a stack) instead of `separateStage`; `decouplerPushes` pushes the leaving piece along the line from what held it to the decoupler when either lies on its side; `collision.ts` uses spans; a port lying on its side has no open face, so docks that need a quarter turn are refused. `autoStage` already gives engines nothing exposes stage 0 and other leftovers the last stage, which is what a lying row needs. Not done: `Pilot.stageDue`/`activeEngine` still look at the core's bottom (so `spawnInFlight(..., engineIgnited)` and the scripted pilot do not light a lying engine; tests use the stage command), `staging.ts` `stageList` is core-only, lying parts in a docked partner are untested, and the engineer's panel's stage list for lying rows is unchecked.

**Final advisor review (Opus).** Fixed: `reversed` meant both "placed rot 2" and "docked partner turned", so separation turned pieces by pi and pushed rot-2 decouplers the wrong way; a separate `dockTurned` flag (set only by docking) now drives the splitter's turn and the legacy push, and any turned part routes staging through `splitVessel`; `flip` is written only for kinds with a left and a right; a lying part in a reversed docked partner got the right `bottomM`; the compare-mode harness no longer trips on `warpTarget`. Still open for session 2 (not fixed): HUD thrust, flight-report Δv, node burn time and braking start count only the along part of thrust (lying engines read 0); `engineStatus` stage readouts follow the core's bottom engine; maneuver-mode SAS aims the capsule when no lying engine is lit; `deltaV` turning warning ignores a rot-2 engine's sign; no test for `burnTurnRad` or for a save with a burning lying engine; vessels launched from the builder carry no places.

**F6 to F10 built (2026-11-19).** `freeBuilder.ts` holds the pure operations (tests: `freeBuilder.test.ts`; every old design lifts and drops back unchanged: `freeBuilderOldDesigns.test.ts`). The old section and column machinery (`sections.ts`, `builderDrop.ts`, `targets.ts` and their tests) is gone; `builderScene.ts` keeps its panel, stats and staging code and gets new gestures (carry, snap, drop, turn, flip, Ctrl-drag, resize through `resizePlaced`). Designs and the workbench get places on load; the workbench record is unchanged (version 2; loose pieces are placed blueprints). The view draws lying parts and sideways plumes. `stackIssues` skips the node rules for a placed design and the schema allows several parts on one node then. New golden records `golden/free/*` (`goldenFree.test.ts`). Verified in the browser: dragging a tank onto the rocket, `E` turning it while carried and selected, the menu's Turn item, reload, and a launch with the lying tank. Not verified by eye: Ctrl-drag, mirror twins, flip, tank handles on a free rocket.

**Final builder review (Opus) and fixes.** Fixed: turning a side part is refused everywhere (it used to save a design that would not reload); anything past 1e-6 m of overlap is refused, so every accepted design passes the launch check; a resize or reorient that would cut parts loose is refused instead of losing them; a tank hung beside its parent grows away from it and the handle sits at the one shared growth end (`growthOf`); lifting and dropping a part keeps its id, its place in the list and its mirror link (when it comes back as the mirror image); Delete takes the twin too and is off for the root; `flipped` is set on parts only for kinds with a left and a right. Tests added in `freeBuilder.test.ts` and `freeBuilderOldDesigns.test.ts` (exact round trip of every old design). Not done: scene-level tests, a pre-SFS workbench fixture, and a look in the browser at Ctrl-drag, twins and flip.
