# Milestone 6b: Beyond drawing (the user's own requests)

> Written 2026-11-20. The user said "build it" without naming an order, so the order is **after Milestone 6, before S** unless they say otherwise. Items that touch `src/sim/` follow the advisor-first rule and must leave every golden unchanged (or stop and ask before re-recording).

1. **Touchdown to landed-screen delay** (app only). `src/app/touchdownPause.ts` waits `TOUCHDOWN_PAUSE_S` = 1.5 s. Check it in the browser; lengthen to about 2.5 to 3 s, cancelled by a key press or lift-off.
2. **Decoupled stages persist and collide [sim].** Find why a dropped stage disappears (`manageRange` in `src/sim/world/step.ts`, `fleet.ts`, the renderer), check that debris collides with the ground and the pad (`collision.ts`), and keep debris simulated until a set distance or time away. Advisor first; goldens must hold.
3. **Predicted path updates every few frames while thrusting** (app, pure read of the sim). Cache the patch search, limit work per frame, measure.
4. **"Center view on this part"** in the right-click flight menu (`src/ui/partMenu.ts`, `src/app/game.ts`): a camera offset in the render layer with a way back; no sim change.

## Built

(Filled in as items are finished.)
