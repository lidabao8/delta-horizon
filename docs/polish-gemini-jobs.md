# Polish jobs for Gemini (2026-12-04)

> **Done** (wave 2). Kept because `npm run bundle` reads this file.

Small jobs that change only how the game looks and reads, never how a rocket flies. Each is one Gemini chat with one attached
file, `gemini-bundle/job-pN.md`. The flight changes from the same list (drag, solid fuel, fusion thrust, rotating parts, tank
attachment, revert timing) are for Claude.

## What already works (don't redo)
- The flight view draws re-entry heating and sparks (`render/flightView/reentry.ts`, `flowFx.ts`, `effects/`).
- The camera turns from "ground up" to "north up" as you zoom out (`render/camera.ts`).
- The Inflatable Sphere is drawn packed or inflated (`render/parts/fusion.ts`); it inflates at once when its stage fires.
- Loose sections on the builder table are drawn faded (`LOOSE_ALPHA` in `render/builderView/builderView.ts`).
- The builder's pre-launch checklist (`sim/vessel/launchChecklist.ts`) lists warnings before launch.

## How to run each job
1. Run `npm run bundle -- --job pN` (for example `--job p1`, or `--job p6b`). It writes `gemini-bundle/job-pN.md`.
2. Start a new chat in the Gem, attach that one file, and paste: "Do job pN from docs/polish-gemini-jobs.md in the attached file. Answer with one unified diff (git format, paths starting with a/ and b/), all files in a single code block. New files must appear in the diff too. Then a "Wiring for Claude" section."
3. Paste Gemini's answer to the Claude session that applies diffs (Sonnet), with the job name above it.
4. **If its tests fail**, have Gemini fix them, keeping the diff applied:
   - Run `npm run bundle -- --job pN --fix`. It writes `gemini-bundle/job-pN-fix.md`: the job and every file changed since the last checkpoint, so Gemini sees the code its diff made.
   - Run the job's failing test with `2>&1 | tail -80 | pbcopy` on the end, to copy the failures.
   - New chat: attach `job-pN-fix.md` and paste: "Your diff for job pN from docs/polish-gemini-jobs.md is applied: the attached files are the code as it is now. These tests fail (output below). Fix the code, or the test where the test is wrong, so they pass. Answer with one unified diff against the attached files, in a single code block." Then paste the failures under it.
   - Apply that diff on top, without undoing the first.

## Jobs (any order; all can run at once)

**Job p1: re-entry effects**
- Make re-entry heating more variable and flickery: the glow's size, brightness and colour should vary from frame to frame and along the hull, not hold steady.
- Remove the stutter when the craft rotates during re-entry: the effect should follow the hull smoothly as it turns.
- Sparks fly off much faster (about 3–4× today's speed) and fade sooner.
- Tests: `npx vitest run src/render`

**Job p2: in-game dialogs instead of browser popups**
- A new file, `src/ui/gameDialog.ts`, with `askConfirm(message, { confirmLabel, cancelLabel })` returning `Promise<boolean>`, and `askText(title, initial)` returning `Promise<string | null>`. Styled like the game's own panels (`components.css`, `overlay.css`), keyboard friendly (Enter confirms, Escape cancels), focus in the text box.
- Its CSS in `overlay.css`. A test with a fake DOM if the project's other UI tests do that, otherwise tests of any pure helpers.
- Don't edit `src/app/game.ts` (not attached). Under "Wiring for Claude", list how its five uses of `window.confirm` and `window.prompt` should call these instead.

**Job p3: faster camera turn to the orbit view**
- When zooming out from the ground, the camera's turn from "ground up" to "north up" (the orbit view) should happen over a much shorter zoom range, finishing at about a third of the zoom it finishes at today.
- Keep the change in `src/render/camera.ts`; update `camera.test.ts` to match.
- Tests: `npx vitest run src/render/camera.test.ts`

**Job p4: inflation animation**
- When an Inflatable Sphere goes from packed to inflated, animate it over about 1.5 seconds: the fabric unfolds and the sphere grows from the packed bundle to its full size, with a slight overshoot and settle.
- Draw-only: the sim already switches the part's size at once. Keep track, in the drawing code, of when each part was first seen inflated (by part instance id) and draw the in-between size from that.
- Tests: the in-between size as a pure function of time since inflating.

**Job p5: loose parts in the builder**
- Draw loose sections (not attached to the rocket) at full opacity, exactly like attached parts (`LOOSE_ALPHA` and anything else that fades them).
- Add a way to highlight given loose sections: a pulsing outline in a warning colour, switched on by a new field on the builder frame (for example `highlightLoose: boolean`).
- In `launchChecklist`, add an optional `looseSections` count; when above 0, add the warning "N parts are not attached to the rocket and will stay behind." Test it.
- Under "Wiring for Claude": where the builder should pass the loose count and switch the highlight on when the player tries to launch.

**Job p6: main menu revamp**
- Make the main menu easier to navigate and better looking: clear hierarchy (one main action, the others secondary), larger click targets, keyboard navigation (arrow keys and Enter), and a consistent look with the game's panels.
- Keep every existing button and what it does. Don't change the dev menu.
- Tests: `npx vitest run src/ui`

**Job p6b: pause menu revamp**
- The same for the pause menu: grouped actions (resume first and largest; revert options together; settings and quit last), keyboard navigation, consistent look.
- Keep every existing action and what it does.
- Tests: `npx vitest run src/ui`
