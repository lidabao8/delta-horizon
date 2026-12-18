import { Container, Graphics } from 'pixi.js';
import type { Blueprint } from '../../sim/data/blueprintSchema';
import type { Catalog } from '../../sim/data/catalog';
import { assemble, type Assembly } from '../../sim/vessel/assemble';
import { drawVessel, plumeSources, type PlumeSource } from '../flightView/vesselGraphic';
import { drawPlume } from '../flightView/plume';
import { PartLightingFilter, lightInDrawing, litShapes } from '../partLighting';

export interface MenuShipOptions {
  /** Panels (radiators, arrays) out, by part id: 0 folded to 1 out. */
  readonly panels?: Readonly<Record<string, number>>;
  /** Landing legs out (0 to 1). */
  readonly legsOut?: number;
  /** Engines burning, by part id, at this output (0 to 1). Absent: none. */
  readonly burning?: Readonly<Record<string, number>>;
}

/**
 * One of the main menu's ships (2026-12-18): a design drawn exactly as flight draws it (`drawVessel`), lit by the part-lighting
 * filter, with its engines' plumes. The drawing is made once; each frame only places it and redraws the flames.
 */
export class MenuShip {
  readonly container = new Container();
  readonly assembly: Assembly;
  private readonly hull = new Graphics();
  private readonly lighting = new PartLightingFilter();
  private readonly plumes: { readonly source: PlumeSource; readonly g: Graphics }[] = [];
  /** The drawing's extent in metres: x across (drawn), y up the axis from the base of the core. */
  readonly bounds: { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number };

  constructor(catalog: Catalog, blueprint: Blueprint, options: MenuShipOptions = {}) {
    this.assembly = assemble(blueprint, catalog);
    drawVessel(this.hull, this.assembly, options.legsOut ?? 0, false, options.panels ?? {}, 2);
    this.lighting.setShapes(litShapes(this.assembly));
    this.hull.filters = [this.lighting];
    const burning = Object.entries(options.burning ?? {}).map(([id, output]) => ({ id, output, spool: 1 }));
    for (const source of plumeSources(this.assembly, burning)) {
      const g = new Graphics();
      g.position.set(source.x, source.y);
      if (source.up) g.rotation = Math.PI + (source.turnRad ?? 0);
      this.plumes.push({ source, g });
      this.container.addChild(g);
    }
    this.container.addChild(this.hull);
    const b = this.hull.getLocalBounds();
    this.bounds = { minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY };
  }

  /** Its length along the axis (m). */
  get lengthM(): number {
    return this.bounds.maxY - this.bounds.minY;
  }

  /**
   * Places the ship: the middle of its length at (`x`, `y`) on screen, `lengthPx` long, its nose pointing `angleRad` (y up,
   * counterclockwise from +x, as in the sim), lit by a star in direction `sunRad` (same frame) at `sun` strength.
   */
  place(x: number, y: number, lengthPx: number, angleRad: number, sunRad: number, sun: number, timeS: number, flicker = true): void {
    const zoom = lengthPx / Math.max(1, this.lengthM);
    const midY = (this.bounds.minY + this.bounds.maxY) / 2;
    this.container.pivot.set(0, midY);
    this.container.position.set(x, y);
    this.container.scale.set(zoom, -zoom);
    this.container.rotation = -(angleRad - Math.PI / 2);
    this.lighting.setLight(this.hull, lightInDrawing(sunRad, angleRad), sun);
    for (const { source, g } of this.plumes) {
      drawPlume(g, {
        output: source.output,
        vacuum: 1,
        nozzleWidthM: source.nozzleWidthM,
        timeS,
        clearanceM: Infinity,
        flicker,
        ...(source.fusion ? { fusion: true, spool: 1 } : {}),
        ...(source.electric ? { electric: true } : {}),
        ...(source.beamCore ? { beamCore: true } : {}),
      });
    }
  }
}
