# Milestone 5: Builder: pick up and place

> **APPROVED (user, 2026-11-16) and built** (see "What the answers change", which wins over the rules and steps below, and the built notes at the end).

## What the answers change (user, 2026-11-16) — this section wins over everything below

The user approved the milestone and answered the five questions:

1. **Gestures: drag and drop only.** The click-to-pick-up and click-to-set-down gesture is **dropped** (the earlier "the button is never held" decision is replaced). A part is pressed (palette or rocket), dragged and let go. Let go near a valid place, it joins the rocket there; let go anywhere else, it **stays loose where it was let go, drawn slightly grayed out** and not part of the rocket. A plain click on a palette part does nothing but show its details (nothing is added at the bottom). Right click or Esc during a drag cancels it. Wherever this file says "click to pick up / click to set down", read "press, drag, release".
2. **Tank size snapping: on by default**, with the "Snap tank sizes" setting to turn it off.
3. **Order: 5a first**, then 5b in the same session (free placement), each ticked step by step.
4. **Free placement from the start**: no research node needed in a career (step B5 only confirms this and keeps `progression.test.ts` unchanged).
5. **Gimbal: after Milestone 5 is finished and before the handoff to the next session**, as its own short stage with its own new records (the user agreed that every rocket then flies differently; existing golden records stay unchanged by making gimbal a part property that no existing part has until a new part or option is added).

Also confirmed by the user: docked vessels are stored as built in 7b (save format 9/10 `docked` partners); Milestone 7 stays as it is.

**Goal:** building a rocket feels like a modern 2D take on KSP's editor: parts are picked up and set down where you want them, placed parts can be moved, every part can go anywhere on the rocket (not only stacked or on decouplers), and the palette, menus and feedback make it clear what is happening. It keeps Delta Horizon's own look: the same kind of interactions as KSP's editor, not a copy of its screens or art.

**The split (proposed), because this runs past twelve steps:**

- **Milestone 5a: the builder's interactions** (steps A0–A9). Everything the player does with the mouse, the palette, part menus, snapping, and what Milestone 7 left for the builder. **No design or game save format change; no change to how anything flies.** Only the builder's own workbench record (the design open in the builder) gets a bump.
- **Milestone 5b: free placement and sizes** (steps B0–B6). Tanks, engines and every other part attached anywhere on the surface of another part, with no decoupler between them; the nose cone scalable. **Design format 3, game save format 11 and the physics core.** Records first. **Note for the user:** request 8 (free placement), the largest, lands only in 5b.

## Where this starts from: what the builder does today (read 2026-11-16)

The documents disagree (milestone 1 step 8 says "drag to stack with snapping"; hand check 8 says "click parts to add them at the bottom"; the roadmap says "pick up and place"). The code (`src/app/builderScene.ts`, `src/sim/vessel/builder.ts`) does this:

- **From the palette:** pressing a palette button and dragging drops the part into the gap of a column under the cursor; a click without dragging adds a stack part to the bottom of the core, or a side part beside the selected tank or capsule. The part follows the cursor only while the button is held.
- **Placed parts:** a press and drag moves one part to another place in its own column (`movePart`) or along its parent (`moveSidePart`); a release away from a valid place puts it back. A click selects; Delete removes.
- **Snapping everywhere:** a part dropped near the rocket always joins a column; nothing stays loose. Tank length and diameter snap to fixed steps (`LENGTH_SNAP_M`, `DIAMETER_SNAP_M`) on their resize handles.
- **Where parts can go:** main parts only in columns (the core, or side columns hanging on radial decouplers); side parts (legs, radial decouplers, RCS blocks, side docking ports) on tanks and the capsule.
- **The palette** is a list of name buttons; the nose cone has a fixed size (blueprint validation allows size params on tanks only, `src/sim/vessel/blueprint.ts`).
- **Undo** is a history of the blueprint (`History<Blueprint>`); mirror symmetry (R), the engineer's panel (Tab), the staging list, a thrust limit slider and crossfeed toggle for the selected part, refusals of overlapping placements.

## The user's requests (2026-11-15) and the approved decisions this plan follows

From the user, during Milestone 7 (recorded in `docs/handoff.md`):

1. Parts stay where they are when you let go.
2. Parts do not drop down by themselves to connect to other parts.
3. Parts already placed can be dragged.
4. A setting turns on snapping for scaling a fuel tank.
5. The palette is a grid with thumbnails.
6. Overall, the builder has the same main interactions and interface as KSP's.
7. The nose cone is scalable like a fuel tank.
8. Every part can be placed freely: tanks and engines anywhere, not only snapped to each other or to decouplers.

Approved earlier (roadmap, 2026-11-14): **pick up and place** (click a part, it follows the cursor, snapping to a valid place when near one, click again to place it; **the mouse button is never held to move a part**); a Δv budget for Cradle and Lumen in the builder; the fuel flow drawn on the rocket. Left by Milestone 7: placing docking ports and RCS blocks, showing which way a port faces, aligning side ports, warning when a part below an engine stops it firing.

**How 1–3 fit pick up and place (proposed reading, question 1).** Requests 1 and 3 ("stay where you let go", "drag placed parts") describe drag and drop, which **changes the approved decision** that the button is never held. This plan proposes both: a click picks a part up and a second click sets it down (as approved), *and* a press-drag-release does the same in one motion. On setting down, the part **stays exactly where it is**: near an attachment point it joins the rocket there (the snap highlight shows it before you let go); anywhere else it stays **loose** on the workbench, drawn faded, not part of the rocket. Nothing ever jumps to the bottom of the stack by itself.

**What "KSP's main interactions" means here (request 6; in and out):**

- **In:** pick up and set down (and drag and drop); placed parts picked up with what is attached beyond them; loose parts left on the workbench; a parts grid with pictures and groups; hover details; a right-click menu on a part; snapping highlights; mirror symmetry; deleting by dropping a held part back on the palette or with Delete; undo and redo; pan and zoom (already there); copying a section (Alt-click a part to pick up a copy of it and what is beyond it); the engineer's panel and staging list (already there).
- **Out (proposed):** re-rooting (choosing another part as the root), radial symmetry beyond mirror pairs (the game is 2D), rotating parts, action groups (Milestone 9), part categories by manufacturer, any copy of KSP's screens, art or layout.

## Rules (starting values)

- **Loose sections** live in the workbench, not in the design's parts tree: `workbench.loose: [{ blueprint, xM, yM }]`, each a fragment (a sub-tree with its parts' params, stages and mirror links, rooted at the part that was picked up), placed by the position of its root part **relative to the rocket's root part** (so panning or zooming never moves it). Saved with the workbench record (its own small format bump), never in a saved design, a library design or a vessel.
- **Undo** becomes a history of the workbench (the design and its loose sections), so every pick up, set down and loose move can be undone.
- **Saving and launching:** saving a design to the library saves the rocket only (loose sections stay on the workbench, with a message saying so); a design with loose sections can be launched, and they are not (the launch button says so first); mass, cost, the engineer's panel and the Δv budget count the rocket only. Opening another design asks whether to discard the loose sections.
- **Picking up:** a part is picked up with everything attached beyond it, away from the root: in a column, the part and everything below it with what hangs on them; a side part on its own (with a side column if it is a radial decoupler). **Picking up the root capsule picks up the whole rocket**, which then moves as a whole and is set down anywhere. Single-part reordering within a column (today's `movePart`) goes away: a part is moved by picking up it and what is below, and putting the rest back.
- **Right click:** while holding a part, it cancels (a new part is discarded; a picked-up part returns to where it was); otherwise it opens the part's menu.
- **Snapping:** stack nodes (top and bottom of a part) snap within 0.4 m; side parts keep the 0.1 m step along their parent; in 5b any part snaps to a surface at the same step. Holding Alt places without steps (but only on a valid node or surface).
- **Tank scaling snap:** a setting "Snap tank sizes" (Settings → Builder), **default on** (today's behavior) unless the user says otherwise (question 2); off, the handles size freely within the research limits (to 0.01 m).
- **Palette:** a grid of square thumbnails drawn from the parts' own vector drawing (the code that draws them in flight), grouped by kind (command, propellant, engines, coupling and structure, utility), with the name and the key figures on hover, and locked parts greyed with the research that unlocks them.
- **Part menu in the builder** (a right click, like the flight menu of Milestone 7b): size, thrust limit, crossfeed, stage, delete, mirror on/off for the pair; for a docking port, which way it faces.

## Steps

### Milestone 5a: the builder's interactions

**Status (tick each step when done):** [x] A0  [x] A1  [x] A2  [x] A3  [x] A4  [x] A5  [x] A6  [x] A7  [x] A8  [x] A9  |  [x] B0  [x] B1  [x] B2a  [x] B2b  [x] B2c  [x] B3  [x] B4  [x] B5  [x] B6  |  [x] Gimbal

**A0. Look first, and records.** Read the builder code, the builder operations and the builder's view; write what each gesture does today into this file, with anything the documents contradict in `docs/handoff.md`. Records: every test design built by today's builder operations gives today's blueprint (pinned in a new record file); Milestone 7's B0 assembly records and every golden pass. **Done when:** the findings are written and the records pass. Physics core: no. Save format: no.

**A1. Builder operations for sections.** New pure operations in `src/sim/vessel/builder.ts`: detach a section (a part and what is beyond it) into a fragment, and attach a fragment at a node or side place, keeping params, stages and mirror links (a mirrored section attaches with its twin); refuse with a reason ("overlaps the engine", "no free node there"). **Tests:** detach then attach in the same place gives the same blueprint; every refusal; mirrored sections; the root picks up the whole rocket. **Done when:** the tests pass. No gestures yet.

**A2. The workbench, loose sections, the gestures, and the tutorial.** The workbench record (`design` plus `loose`; its format bump, migration and a fixture of the old record) and undo over it; one gesture model (a pure state machine): click to pick up and click to set down, press-drag-release in one motion, right click or Esc to cancel; the snap highlight; loose sections drawn faded. **The tutorial's builder steps are rewritten here** (the palette's click-to-add-at-the-bottom goes away in this step), and hand checks 8, 9 and 13 are rewritten. **Tests:** the state machine for each path; the workbench round-trips; the old record loads; undo after each kind of move. **Done when:** in the browser the starter rocket can be built from nothing with clicks only, and with drags only, and a part let go away from the rocket stays where it was.

**A3. Moving placed parts.** Picking up placed parts and sections (A1's operations through A2's gestures): within and between columns, onto another part, off the rocket (loose), the root moving the whole rocket; copying a section with Alt-click; deleting by dropping on the palette. **Tests:** each move as operations; refusals with reasons. **Done when:** in the browser a booster rocket can be rearranged and put back, with undo.

**A4. The palette grid.** Thumbnails drawn once per part from its vector drawing; groups; hover details; locked parts greyed with their research. **Tests:** the grid's model (groups, order, locked state). **Done when:** in the browser the grid shows every part with its picture.

**A5. The part menu in the builder.** Right click a placed part: size (tanks), thrust limit, crossfeed, stage, delete, mirror, and a docking port's facing. The side panel's selected-part controls stay until A9 checks the menu covers them. **Tests:** the menu's model for each part kind. **Done when:** in the browser each part's settings can be changed from its menu.

**A6. The tank snap setting.** The "Snap tank sizes" setting (tolerant read, as settings are); free sizing within research limits when it is off. **Tests:** the setting's default and both behaviors. **Done when:** in the browser tanks size freely with the setting off.

**A7. What Milestone 7 left.** A port's open face drawn with an arrow while held and on the rocket; a side port shows alignment marks at its height on both sides (where a partner's side port would meet it); a warning when a part placed below an engine stops it firing. **Tests:** the warning's rule; the marks' positions. **Done when:** in the browser a tug with a nose port and side ports can be built and the warnings read.

**A8. The fuel flow on the rocket and a Δv budget.** The engineer's panel's drain order drawn as arrows on the rocket; a destination picker (Cradle orbit, Lumen flyby, Lumen orbit, Lumen landing, return) listing each leg's Δv against the stages', with the margin, from the same body data and formulas the sim uses, saying what it assumes. **Tests:** the legs against hand-worked figures; the scripted Lumen landing (`mission.test.ts`) uses less than the budget says, with the margin stated. **Done when:** in the browser the starter rocket's budget for a Lumen landing reads sensibly.

**A9. Hints, controls, documents and review of 5a.** **Done when:** the list "Before calling 5a done" is satisfied.

### Milestone 5b: free placement and sizes

**B0. Records first.** Milestone 7's B0 assembly records, Milestone 3b's design records and every golden flight exist; add a record of a design with every side part kind and the starter rocket with its nose cone, before anything changes. **Done when:** they pass and fail when a constant is nudged.

**B1. Design format 3 and game save format 11.** An attachment may name a part's surface (`node: 'surface'`, a side and a height along the parent) for any part, not only side parts; the nose cone gets size params (diameter and length) like a tank. Format 2 designs and format 10 saves migrate unchanged. **No across offset for stacks** (nobody asked for it, and it would break "the core column is placed exactly as a stack always was" and the exact mirrored center of mass). **Tests:** every old design and save fixture loads and flies bit for bit; a format 3 design round-trips; fixtures of the old formats. **Save format: yes**, advisor first.

**B2a. Assembly and mass of surface-attached columns.** A main part attached to a surface starts a column of its own, placed flush against its parent at its height (as side columns hang on radial decouplers, without the decoupler); columns may hang from columns. Placement, mass properties and the merged assembly of Milestone 7b (`merged.ts` `attach`, turned partners with hanging columns) follow. **The nose cone at its default size is exact:** with no params it uses its definition's 40 kg, 1.25 m and 1.0 m untouched; sized, its dry mass scales with its volume, its price with its volume (as a tank's structure is priced), its end drag with its face area, and the research diameter limit applies. **Tests:** every record unchanged for designs without surface attachments or sized cones; hand-worked figures for a tank on the side of a tank. **Physics core: yes**, advisor first. **Stop and report** if a column hanging from a column cannot be placed.

**B2b. Feed through surface attachments.** An engine reaches tanks through any attachment (decouplers and free docking ports are still walls; crossfeed through radial decouplers stays inward only). **Tanks joined with no decoupler** share a drop number, so they form one tier and drain together as one pool by equal fraction. **Tests:** every feed record unchanged; an engine on a side tank drawing on both tanks; the engineer's panel's drain order. **Physics core: yes**, advisor first.

**B2c. Drag, contact and separation of surface-attached columns.** **Existing contact rectangles stay exactly as they are**; a surface-attached column adds its own rectangle as side columns do (so no existing landing changes). Drag: columns add without shadowing, as today. Separation: `splitAtDecouplers`, the splitter of Milestone 7b (`split.ts`), `autoStage`, `Pilot.stageDue`, `portFacing` and the pump walls checked for surface attachments. **Tests:** every record unchanged; a design with side-mounted engines without decouplers stages and separates correctly. **Physics core: yes**, advisor first.

**B3. The builder for free placement.** Surface snapping for every part (the highlight runs along the side of a part); the nose cone's size handles; mirror symmetry for surface-attached sections; the builder's `ColumnKey` model extended for columns hanging from columns. **Tests:** builder operations for each. **Done when:** in the browser an engine can be attached to the side of a tank, and a tank to the side of a tank, without a decoupler, and a nose cone resized.

**B4. Flight with free placement.** The drawing, the part menu, the engineer's panel and the scripted flight of a design with side-mounted engines without decouplers (a mirrored pair flies straight; a lone one warns off-center thrust). **Done when:** in the browser such a rocket flies.

**B5. Career and balance.** Whether surface attachment needs research (question 4); `progression.test.ts` and `mission.test.ts` unchanged.

**B6. Hints, documents, hand checks and review of 5b.**

## What touches the physics core or the save formats

| Step | Touches | Advisor |
|---|---|---|
| A2 | The builder's workbench record only (not designs, not game saves) | Before |
| B1 | Design format 3, game save format 11 (surface attachment, nose cone params) | Before |
| B2a | Assembly and mass properties; the nose cone's size laws | Before |
| B2b | The feed plan | Before |
| B2c | Drag, contact, separation and staging | Before |

## Records

| Record | When | Why |
|---|---|---|
| Today's builder operations on every test design | A0 | A1–A3 replace the gestures and add section operations |
| A design with every side part kind; the starter rocket with its nose cone | B0 | B1–B2 change formats and assembly |
| Milestone 7's B0 assembly records, 3b's design records, every golden | already there | Everything without the new features must stay bit for bit |

Existing records are never re-recorded.

## Hand checks this milestone adds

1. **Build the starter rocket from nothing** with clicks only, then with drags only. Do parts go where you expect, and stay where you let go?
2. **Rearrange a booster rocket:** pick up a booster and its decoupler, move it, put it back; copy a section with Alt-click; undo and redo.
3. **Resize** a tank with snapping on and off.
4. **Read the palette grid:** can each part be found by its picture?
5. **The Δv budget** for a Lumen landing, then fly it: does the flight agree?
6. **Free placement (5b):** an engine on the side of a tank, no decoupler, and a resized nose cone: does it fly as the engineer's panel says?

Hand checks 8, 9 and 13 (the builder) are rewritten in A2 for the new gestures.

## Before calling 5a done

- Steps A0–A9 ticked; `npm test` and `npm run build` pass; every golden record, `mission.test.ts` and `progression.test.ts` pass unchanged; no design or game save format changed (the workbench record has its migration and fixture).
- The tutorial works with the new gestures (it was rewritten in A2).
- The advisor has reviewed A2 and 5a as a whole. `docs/handoff.md` lists the hand checks; `CLAUDE.md` and `docs/design-status.md` are updated.

## Before calling 5b done

- Steps B0–B6 ticked; design format 3 and save format 11 have migrations, schemas, fixtures and load-and-continue tests; every older record unchanged.
- The advisor has reviewed B1, B2a, B2b, B2c and 5b as a whole.

## Not in this milestone

- **Gimbal** (asked for by the user in Milestone 7b): it changes how every rocket flies, so it needs new records the user must agree to; proposed as its own small milestone after 5 (question 5).
- Struts and joint loads (Milestone 10), fairings (10), surface-mounted small parts for science (8), part sprites (S), re-rooting, rotating parts.

## Questions for the user

1. **Gestures:** both click-to-pick-up-and-click-to-set-down (approved) and drag and drop (which changes the approved "the button is never held"), with a part let go away from the rocket staying loose where it was (not launched): is that what you want?
2. **Tank size snapping:** on by default (as today) with a setting to turn it off, or off by default with a setting to turn it on?
3. **The split:** 5a (interactions, no format change) then 5b (free placement and the scalable nose cone, design format 3), each its own approval? Request 8, your largest, lands only in 5b.
4. **Free placement in a career:** available from the start, or with an early research node (say "Structural engineering")?
5. **Gimbal:** its own small milestone straight after 5 (it needs new golden records, since every rocket would fly differently), or folded into Milestone 10 (atmosphere, heat and structure)?

## The advisor's review of this draft (2026-11-16), and what it changed

The nose cone moved from 5a to 5b (making it scalable is a design and save format change, since validation allows size params on tanks only); its default size is exact and its scaling laws are stated; loose storage holds whole sections placed relative to the root, not single parts on the screen; undo covers the workbench; new section operations come first (A1), with rules for the root and for what "beyond" means; saving keeps loose sections on the workbench; the tutorial is rewritten in A2, where the old gestures go; drag and drop is named as a change to an approved decision; the stack across offset was dropped; 5b's assembly step was split into B2a–B2c with every reader of the parts listed; existing contact rectangles stay exactly as they are; tanks joined without a decoupler drain as one pool; request 6 has an in/out list; question 3 says request 8 lands only in 5b.

## A0 findings (2026-11-16)

**Built:** `src/sim/vessel/builderRecord.test.ts` with `src/sim/testing/golden/builder-ops.json` pins what today's operations give (new design, add, move, resize, thrust limit, remove, stage, booster side parts, crossfeed, slide, legs). Recorded alone; baseline was 978 tests, all passing.

What the gestures do today (the code, `builderScene.ts`): a palette press starts a `palette` gesture; moving more than 5 px makes it a drag; release over the canvas drops it into the nearest column gap (main part) or onto the nearest tank/capsule side at 0.1 m steps (side part); release without moving adds at the bottom of the core (main part) or beside the selected tank/capsule (side part, left, mid-height). A press on a placed part selects it and, if dragged, `movePart` (own column only) or `moveSidePart` (own parent only). Press on a tank handle resizes (0.1 m length, 0.05 m diameter snaps, hard-coded). Press on empty space pans. Delete removes. The workbench record is the plain `Blueprint` stored under id `@workbench` in the design store (`designLibrary.saveWorkbench`), so A2's wrapper must accept a bare blueprint as the old record.

Contradictions found: milestone 1 step 8 ("drag to stack with snapping") and hand check 8 ("click parts to add them at the bottom") describe the same code; both are replaced by the drag-and-drop rule above. The palette button's title still says "or click to add at the bottom".

## A1 built (2026-11-16)

`src/sim/vessel/sections.ts`: `detachSection(blueprint, catalog, id, symmetric)` takes a part and everything attached beyond it (with its mirror twin's section when `symmetric`; the rocket's root takes the whole rocket, `rest` null); `attachSection(blueprint, catalog, section, place, symmetric)` puts a section into a column gap or onto the side of a tank or capsule, giving fresh ids where needed, cloning a mirrored twin (flipping its left and right) when mirror is on and only one section came, refusing with a reason (wrong kind of place, a pair on an unpaired place, no room). `sectionBlueprint` makes a section drawable on its own. The rest keeps its stage numbers with gaps (so putting the section back restores them); whoever leaves the section elsewhere calls `compactStages`. Existing `builder.ts` helpers (`rechain`, `freshId`, `subtree`, `restage`, `compactStages`, `tidyMirrors`, `heldIndexOf`) are now exported, unchanged. Tests: `sections.test.ts` (13). Note: in the starter rocket the capsule is the root with the parachute on its top node; after any column edit the top part becomes the root (as `addPart` always did), so "the same blueprint" is compared by place and params, not by which part is the root.

## A2 built (2026-11-16), after the advisor's review

Drag and drop only (the user's answer): `BuilderScene` carries a part from the palette, a section lifted off the rocket (`detachSection`) or a loose piece; release near a place joins (`attachSection`, refusals shown and the carry put back), elsewhere leaves it loose and grayed out, on the palette deletes it, Esc, right click or release over another panel cancels; the rest of the rocket is held still during a carry (`rocketOffset`). Targeting is pure in `src/render/builderView/targets.ts` (snap reach starting values: a face within 0.6 m of a gap and within 0.8 m across the column, a free radial decoupler face within 1 m, side parts within 1.2 m at 0.1 m steps, Alt for exact; these replace the plan's 0.4 m). Picking up is relative to the capsule (`rootedAtCommand`): a part above the capsule is its own section; only the capsule is the whole rocket, which for now only shows a note (moving the whole rocket is A3; the record already has `rocket: {xM,yM}`). Workbench record: `src/sim/save/workbench.ts`, kind `delta-horizon-workbench` version 2 (the version 1 record was a design file; fixture `workbench-v1.json`), read leniently (a half-built rocket survives a reload, a bad loose piece is dropped alone); stored in the same `@workbench` record. Undo is over the workbench; a mirrored pair let go loose becomes two pieces, the twin mirrored across the rocket's axis. New / opening a design asks before discarding loose sections; saving says they are not saved; the panel warns they are not launched. Existing tests changed: `mergedAssembly.test.ts` (the builder scene's `assemble(` call count, its code was rewritten), `storage.test.ts` (the workbench record's type). Not done (advisor items left): re-expressing loose pieces when the capsule is deleted (they follow the first part instead); `designFormatVersion` for loose pieces in B1 (do it then, using `migratedBlueprint`). Tutorial text and hand checks 8, 9, 13 reworded; checks 40–41 added.

## A3 built (2026-11-16)

Moving placed parts: lifting a part takes everything beyond it (within a column, between columns, onto another part, off the rocket as a loose piece), Alt-press copies the section instead (the rocket stays; the copy is carried), dropping on the parts list deletes, dragging the capsule slides the whole rocket on the table (the `rocket` offset of the workbench; loose pieces are measured from the capsule so they move with it). The operations are tested in `sections.test.ts` (A1); the gestures were checked in the browser pane.

## A4 built (2026-11-17)

The parts grid: `src/ui/paletteGroups.ts` (groups Command, Propellant, Engines, Coupling, Utility; locked state; hover details with figures; tested) and thumbnails drawn once at start from the same drawing code (`src/render/builderView/thumbnails.ts`, Pixi `extract`), set on the panel with `setThumbnails`. Checked in the browser: every part shows its picture.

## A5 built (2026-11-17)

Right click on a placed part opens the builder's part menu (`src/ui/builderMenu.ts`, pure model tested): engine thrust limits (100/75/50/25%, research minimum respected), radial decoupler crossfeed, tank longer/shorter/wider/narrower, fire earlier/later in the staging, delete (twin too). The side panel's controls stay (they still work). A docking port has no facing setting in the data (its facing follows where it is placed), so nothing is offered for it. Checked in the browser.

## A7 built (2026-11-17)

Docking marks and the warning: `portMarks` (`src/app/builderMarkers.ts`) draws a green arrow out of each open port face (also for the part being carried) and, for a side port, ticks at its height on both sides of the rocket; `blockedEngineWarnings` (`src/sim/vessel/builderWarnings.ts`) lists engines with a non-decoupler part attached below them, shown in the panel's warnings. Tests in `src/app/builderWarnings.test.ts`. Not checked in the browser pane (drawing only; hand check 42 added).

## A8 built, A9 (2026-11-17)

The fuel flow: selecting an engine draws arrows from each tank it draws on (soonest dropped first, brighter) to the engine. The Δv budget (`src/sim/vessel/budget.ts`, tested against hand figures; the Lumen transfer burn agrees with the map helper's 865 m/s): a destination picker in the builder panel (Cradle orbit, Lumen flyby, Lumen orbit, Lumen landing, return from Lumen) showing what each leg asks, what the rocket has in vacuum, the margin and what it assumes (100 km Cradle orbit with 1,050 m/s ascent losses, a Hohmann transfer, capture into a 20 km Lumen orbit, a braking landing). For the starter rocket a Lumen landing needs 5,089 m/s against 6,834 m/s, margin +1,746; the scripted landing in `mission.test.ts` lands with about 900 m/s of its own spare, so the budget is generous by roughly 850 m/s (steering and timing losses the formulas leave out). A hint "A loose section" (`looseParts`) was added. Hand checks 40-45 are in `docs/handoff.md`.

## 5a review fixes (2026-11-17), by the built-in reviewer (the Fable advisor subagent was out of usage credits)

- Loose pieces are now stored in **table metres** (root centre, y up from the floor), not relative to the capsule: adding a stage below no longer lifts them, and sliding the rocket by its capsule leaves them where they are (this corrects the A2 and A3 notes above; the v2 workbench record had no users yet). A mirrored pair left loose goes either side of the rocket's axis.
- The drop decision is a pure function (`src/app/builderDrop.ts`, 9 tests: no movement, joins, refused, loose, mirrored pair, root re-linked at the top after a lift, delete on the parts list, cancel, undo/redo). A rocket committed after a lift is re-linked from its top part like every other builder result.
- Not built from the plan, by choice: the part menu has no "mirror on/off for the pair" item (R toggles mirror); the A8 test compares the starter rocket's Δv with the budget (not the scripted flight's use; the "about 850 m/s generous" figure is inferred from the 900 m/s the scripted landing leaves, not measured); a mirrored pair let go loose is two separate pieces (dragging one back with mirror on makes a twin, so the other loose piece remains).
- Carried into B1: loose pieces must be read through `migratedBlueprint` and the design format 3 migration, or every loose piece would be dropped on the first load after B1. A7's arrows and ticks were not looked at in the browser pane.
- Process: commands that test, build and commit are chained with `&&`. For B1 and B2a–c the `advisor` subagent is to be started with `model: "opus"` if the Fable one is still unavailable.

## The advisor's review of the 5b plan (2026-11-17, Opus subagent): what B1–B2c must do

Departures from the plan above (the review wins):
- **Attachment form:** a main part is attached with `{node: 'left'|'right', alongM}` on a tank or capsule (keep `hasSideNodes`: tank and command only in 5b), not a new `'surface'` node. No capsule on a surface.
- **assemble.ts:** a main part (not `sideMount`) on a left/right node of a non-radial-decoupler parent starts a new column through `placeSideColumn` with a virtual anchor `{acrossM: parent.acrossM + sign*parent.diameterM/2, diameterM: 0, centreM: parent top − alongM}`, passing the held instance in. New code in its own branch of `placeSides`, so old assemblies stay bit for bit; do not touch `sideParts` or the order of existing columns.
- **feed.ts needs no change** (do not rewrite `reachOf` or `dropStage`: reordering changes floating-point sums). Tanks joined without a decoupler already share a drop number and drain as one pool; write the B2b tests against the current code.
- **ColumnKey:** keep decoupler keys as they are; key a surface column by the id of its held part; tell them apart by the key part's def, so `columnParts`, `columnOfPart`, `rechain`, `heldIndexOf` take `catalog`. `rechain` copies the old held link `{instanceId, node, alongM}` to the new held part.
- **Bugs to avoid:** `removePart` on a side-mounted main part must take only its own subtree (today it would delete the parent tank); `columnKeys` in `render/builderView/targets.ts` must key surface columns (today it returns null and would insert into the core); `attachSection` must accept a main-part section on a `side` place; `stackIssues` must allow `alongM` on main parts on a tank/capsule side (keep the decoupler rule that a decoupler-held part uses the decoupler's own side).
- **Separation push direction** (`separation.ts` ~110, `split.ts` ~289): push by the decoupler's link (`node === 'top'` pushes along +axis), else a piece above a decoupler is pushed into its neighbour. B2c test states the intended stage order (stack decouplers in a surface column fire last, as in radial columns).
- **Nose cone:** size params only apply when they differ from the definition (default stays exact); the research diameter limit applies only to a cone wider than its definition (check `progression.test.ts`).
- **Format bump (B1) reaches further:** `BlueprintSchema` is `z.literal(BLUEPRINT_FORMAT_VERSION)`, so update `data/starter-rocket.json` and the `formatVersion: 2` literals in tests (`assembly2d.test.ts`, `builder.test.ts`) in the same commit; `golden/builder-ops.json` stores `formatVersion: 2` twelve times (re-record only that field, or strip it before comparing, and say so in the commit); the save migration 10→11 must rewrite every embedded blueprint (vessels, `docked[].partner.blueprint` at any depth, both revert points) and be idempotent (game.ts ~133 already writes the current version into old blueprints); workbench loose pieces must go through the same version step. One helper does the version step for `migratedBlueprint`, the 10→11 migration and the loose-piece reader.
- **Commits:** B1 (schema, migrations, fixtures) alone; then B2a. Proof for old designs: every golden record, `mission.test.ts`, `progression.test.ts`, every save fixture v1–v10 and `workbench-v1.json`, and a new test comparing `assemblyFigures` of every design in `designs.ts`, `docking.ts`, `landers.ts`, `rcs.ts` and the starter before and after, with `Object.is`.

## User changes of 2026-11-17 (built)

Click to pick up and click to set down now work **in addition to** drag and drop (a click on the parts list or on a placed part or a loose piece picks it up; it follows the pointer until the next click; Esc, right click or a click on another panel puts it back; a click on the parts list deletes a lifted part; the capsule only selects). Loose and not-yet-snapped sections are drawn at 75% instead of 45%. The rocket no longer moves when parts are added or removed: the workbench's `rocket` offset is adjusted on every design change so the capsule keeps its table position (undo restores the earlier offset with the earlier design).

## B0 and B1 built (2026-11-17)

B0: `goldenFreePlacement.test.ts` (records in `golden/free-placement/`, helper `src/sim/testing/assemblyFigures.ts`). B1: blueprint, design and save formats. Blueprint format 3 (`upgradeBlueprint` turns a format 1 or 2 blueprint into format 3: the one place the version step lives, used by `parseBlueprint`, the design migration 2→3, the save migration 10→11 and the builder's loose pieces); design format 3; save format 11 (every vessel's and docked partner's blueprint, safe to apply twice). The new attachment rules (a main part on the side of a tank or capsule, cone sizes) come with the assembly in B2a so no blueprint can be built that assembles wrongly. New fixtures written once: `save-v10-docked.json` (with its continuation record), `design-v2.json`; `workbench-v1.json` stands. Existing tests changed because they state a version number: `format9`, `target`, `builder`, `sideParts`, `blueprintSchema` (an unknown version is now 4), `careerSave3b` (blueprint version compared as 2 as saved); `golden/builder-ops.json` re-recorded only in its `formatVersion` fields (2→3); the literals `formatVersion: 2` in test designs and `data/starter-rocket.json` became 3. No golden flight record changed.

## B2a–B2c built (2026-11-17)

Assembly: a main part on the left or right of a tank or capsule (not a radial decoupler) starts a column of its own through `placeSideColumn` with a virtual anchor of no thickness flush against the parent at its height, after the existing side parts and columns (existing assemblies are bit for bit: every golden, B0 record and `mission.test.ts` pass unchanged). Columns may hang from columns. The nose cone has a `resize` block in `data/parts.json` (0.5–5 m wide and long): at its catalog size (with or without params) its mass, price and size are exactly the catalog's; away from it, mass and price scale with volume (`d² × length`), and it needs the tank research only when wider than both its catalog size and the researched tank width. Rules: `stackIssues` allows a main part (not a capsule) on a tank or capsule side with a height within the parent. Feed (B2b): `feed.ts` is unchanged on purpose (it already walks the tree both ways and tanks without a decoupler between them share a drop number); `surfaceFlight.test.ts` proves one tier, one pool, equal-fraction burn and a mirrored pair that never turns. Separation (B2c): a stack decoupler above its parent pushes the leaving piece upward (`split.ts` `decouplerPushes`, `separation.ts`); the core and every decoupler below its parent are unchanged. Tests changed because they state rules that changed in format 3: two in `sideParts.test.ts` (a tank on a tank's side now needs a height; the height message) and one in `vessel.test.ts` (the resize message).

## B3–B5 built (2026-11-17)

B3, the builder for free placement: a column hanging from the side of a tank or capsule is keyed by its held part's id (`columnParts`, `columnOfPart`, `heldIndexOf`, `rechain` take the catalog to tell it from a decoupler's column; `columnKeys` in the view follows); `removePart` of a held part takes only its own column (not the parent tank); `attachSection` places a main part on a `side` place (not a capsule), mirror twins as for side parts; dropping a main part beside a tank or the capsule snaps it to the side at its centre's height (`surfaceTargetAt`, inner edge within 0.6 m, steps of 0.1 m, Alt for exact), a free radial decoupler's face still wins, over the column it still goes in a gap; the nose cone has the tank's size handles and menu items (capped by the tank research only beyond its catalog size). Checked in the browser: a tank dragged beside the capsule hangs from it with its mirrored twin. Tests: `surfaceBuilder.test.ts`; `sections.test.ts` and `builderDrop.test.ts` each had a refusal that no longer holds in format 3 (a tank on a tank's side is placed) and were changed. B4: the drawing, mass, drag, feed and flight of such rockets use the assembly, so they follow without change; `surfaceFlight.test.ts` flies a mirrored pair of side tanks with engines and no decoupler (equal-fraction burn, no turning) and a lone one (off-centre warning). B5: free placement needs no research (user decision); `progression.test.ts` and `mission.test.ts` pass unchanged.

## The 5b review (Opus advisor, 2026-11-17) and what it changed

Verified: every golden, the B0 records, the docking records, `mission.test.ts` and `progression.test.ts` unchanged; migrations safe to apply twice; separation geometry conserves momentum. Fixed: a stack decoupler hanging from the side of a tank would push along or against the axis by height (refused instead: `stackIssues` and `attachSection` say to use a radial decoupler; the builder does not offer it); a format 2 loose piece is tested again; `movePart` takes the catalog; the cone's length handle no longer depends on tank research. Known limits: a turned docked partner with a stack decoupler above the held part of a hung column may push its piece the wrong way (`split.ts` keeps the old rule for turned parts); an older design with a stack decoupler above the held tank of a radial booster column now separates upward instead of into the tank (a correction, logged in `CLAUDE.md`). Not checked by the reviewer or by hand: the order `autoStage` gives a decoupler in a hung column, `portFacing` for a stack port held on a side, landing of a rocket whose side-hung engine reaches below the core.

## Gimbal built (2026-11-17)

Last, as the user decided. `gimbalDeg` on an engine (optional, up to 20°) in the part schema; the Gimbal Engine (`engine-g`: Engine A's thrust and Isp, 850 kg, 4,500 funds, 6°) unlocked by Thrust vectoring (45 science; needs Staging and reaching space). While it burns, `gimbalTorqueNm` (`src/sim/world/advanceVessel.ts`) adds thrust × lever from its nozzle to the center of mass × sin(angle) to the wheel torque before the tuned limit; with no gimbal engine burning the old line runs unchanged, so every record is bit for bit (`gimbal.test.ts` also shows a gimbal rocket turning faster under the same steering). Starting values, not tuned by hand.

## Grid placement, off-axis parts, panel changes (user, 2026-11-17: "essentially copy Spaceflight Simulator's builder")

- **Panel:** clicking a part in the list picks it up and it follows the pointer (it did, now checked again in the pane); dragging a part onto, or clicking with a part in hand anywhere on, the side panel (not just the list) deletes it (a new part is just dropped).
- **Grid:** a "Snap to grid" setting (default on). Positions snap to a 0.05 m grid, 0.01 m with Shift held, exact with Alt or with the setting off (`GRID_M`, `FINE_GRID_M`, `onGrid` in `src/render/builderView/targets.ts`). This replaces the fixed 0.1 m side step.
- **Off-axis parts:** a main part can hang off the axis on the bottom or top face of any part (`attachedTo.acrossM`, to the vessel's left, negative right; the face must touch the parent's): several engines off-center under a wide tank, a tank off-center from the capsule. Each such part starts a column of its own (`placeColumnAt` in `assemble.ts`; the core column ignores them; the builder keys the column by its held part; nothing goes between it and its face; deleting the held part removes its column). Dropping a part with its face near a face and its axis off the grid-snapped center gives it an off-axis place (yellow bar and dot); on the axis it still joins the column. Mirror (R) puts a twin at the opposite offset, so two engines too close together are refused as overlapping: turn mirror off or move them apart. Every main part now has sides that parts can hang from (engines, cones, decouplers too; side parts such as legs do not).
- **Format:** `acrossM` is an optional field of format 3 added before anything of format 3 was released (nothing pushed); older files load unchanged, so no version bump (a departure from "every format change bumps the version", for the user to confirm).
- **Tests:** `offAxis.test.ts`, `surfaceFlight.test.ts` (symmetric pair never turns, a lone engine does and warns); three rule tests changed (an engine's side is no longer refused: `sideParts`, `sections`, `surfaceColumns`). Every golden record unchanged.
- **Not Spaceflight Simulator yet:** parts still join by attachment links (a part that touches nothing stays loose, it does not attach by adjacency alone); no rotating parts; a side-mounted part cannot also be moved off the grid vertically except along its parent; the grid is not drawn finer on screen.
