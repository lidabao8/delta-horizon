# Prompt: bring chemical rocket parts closer to KSP (all four groups)

> **Done 2026-12-19** (commit `a7a4915`). Kept as history; the "Now" figures are from before the rebalance.

Paste this into a new Claude Code session in this repository.

---

The game feels too easy: reaching orbit and Lumen takes too little, and every rocket has too much thrust. A comparison with KSP's stock parts (2026-12-17) confirmed the cause is the **parts, not the planets**. Cradle is effectively Kerbin (640 km, 9.81 m/s², 70 km atmosphere, 5.6 km scale height, ~2.4 km/s low orbit) and Lumen is effectively the Mun, so Δv requirements already match KSP.

I want all four part groups below brought close to KSP. This is **flight-sensitive and balance-sensitive** work: follow every rule in CLAUDE.md under "Flight impact", and plan before editing (it touches many files).

## What was found

| Part (`data/parts.json`) | Now | KSP reference | Gap |
|---|---|---|---|
| `engine-a` (1 m) | 700 kg, 400 kN vac, Isp 320 vac / 280 SL | Reliant: 1.25 t, 240 kN, 310/265 | ~3× thrust per ton |
| `engine-h` (2 m) | 2400 kg, 1500 kN, 300/285 | Mainsail: 6 t, 1500 kN, 310/285 | ~2.5× thrust per ton |
| `engine-v` (vacuum) | 380 kg, 100 kN, 375/90 | Terrier: 0.5 t, 60 kN, 345/85 | ~2× thrust per ton, higher Isp |
| `engine-l` (lander) | 180 kg, 45 kN, 315/270 | Spark: 0.13 t, 20 kN, 320/265 | ~1.6× thrust per ton |
| `tank` | dryMassFraction 0.10 (full:empty 11:1) | 9:1 | ~20% better |
| `solid-motor` | Isp 250/225, dryMassFraction 0.08 + 300 kg (~13:1) | Hammer/Thumper: ~200/170, ~5:1 | far better |
| `engine-n`, `engine-ion`, capsule | already close to KSP | | leave alone |

The starter rocket (`data/starter-rocket.json`, 25.6 t) lifts off at TWR 1.39 on one 0.7 t Engine A, has an upper-stage TWR of about 3.9, and has ~4.1 km/s in its two ascent stages against a ~3.3 km/s climb (about 800 m/s spare), plus a 2.6 km/s lander. With a KSP Reliant it would not leave the pad (TWR ~0.77).

## The four changes

1. **Engines:** bring engine thrust-to-mass toward KSP's range (engine TWR roughly 15–30 rather than 25–60). Prefer adding mass over cutting thrust where that keeps the rockets the player already knows flying similarly. Starting point: Engine A about 1.3–1.5 t, Engine H about 5–6 t, Vacuum Engine about 0.6–0.8 t or about 60–70 kN, Lander Engine slightly heavier.
2. **Tanks:** `tank.dryMassFraction` 0.10 → about 0.125 (9:1). Decide with me whether `cryo-tank`, `sphere-tank` and `inflatable-tank` (fusion fuels) change too; my default is no.
3. **Solid motors:** Isp about 210 vac / 180 SL; case about 20% of propellant (dryMassFraction and/or base dryMassKg). Keep the rule that thrust and dry mass scale with volume.
4. **Vacuum engine Isp:** 375 → about 345.

"Gameplay before realism" still applies. The goal is **KSP-like difficulty, not KSP's exact numbers**. Propose final numbers in a table with a short reason for each, and wait for my OK before editing data.

## How to do it

1. **Read first:** search `docs/decisions.md` for "engine", "solid", "tank", "starter", "launchpad" and "Δv", and `docs/handoff.md` for the same. Some numbers were chosen on purpose (for example the vacuum-engine and launchpad gating, and boosters vs stacks).
2. **Plan:** list the proposed stats, then estimate their effect on the starter rocket (liftoff TWR, upper-stage TWR, Δv per stage, spare Δv to orbit). Aim for liftoff TWR about 1.3–1.6, an upper stage about 0.8–1.5, and **about 100–250 m/s spare** after reaching low orbit when flown well. The lander should still be able to land on Lumen and come back to orbit, unless I agree otherwise.
3. **Redesign the starter rocket** (`data/starter-rocket.json`) so it still flies the full Cradle → Lumen landing mission under the new numbers. Tell me if it grows past a launchpad limit.
4. **Run `npm run flight-check`** and report every check that changed, in plain words. Expect the golden records, mission tests, balance audit and balance table to change. **Do not re-record golden records or save a new baseline until I have seen the report and agreed.**
5. **Career:** career work is on hold (focus is Science and Sandbox), but report what the new numbers do to launchpad mass gating and the scripted careers. Don't re-tune `career.json` or `tech.json` unless I ask.
6. **Old saves and designs:** part stats come from `data/parts.json`, so old designs and vessels in flight will get the new masses. Tell me what that does to an old save (for example a vessel in orbit with less Δv than before). Don't add a migration unless I agree one is needed.
7. Try it in the game (browser pane, dev scenarios, `window.__dh`): fly the starter to orbit once and say how it feels.
8. After I approve: regenerate `docs/balance-table.md` (command in CLAUDE.md), add a dated line to `docs/decisions.md`, then commit.

End with the CLAUDE.md "Flight impact" line, listing every changed check.

Work on a new branch off `main`, not on `main` directly.
