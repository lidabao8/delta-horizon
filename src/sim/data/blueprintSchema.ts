import { z } from 'zod';
import { parseData } from './errors';

/**
 * Version 4 (Milestone SFS) gives each part a `place` (where it sits on the
 * builder table, which way up, mirrored or not). A version 1, 2 or 3 blueprint
 * is a valid version 4 one once its version number is changed
 * (`upgradeBlueprint`); the places are then written from what the stacking
 * rules made of it, where the catalog is at hand (`withStoredPlaces`, on
 * loading a design, a save or the workbench).
 *
 * Milestone 8b widened the attachment nodes with `overlay` (a small instrument sitting inside a host part, drawn in front of it, which
 * adds mass and function but no shape). Every older blueprint is valid unchanged, so the version stays 4.
 *
 * Version 3 (Milestone 5b) lets any main part hang from the left or right of a
 * tank or capsule (with an `alongM` height), not only from a radial decoupler,
 * and lets the nose cone carry size params. A version 1 or 2 blueprint is a
 * valid version 3 one once its version number is changed (`upgradeBlueprint`).
 *
 * Version 2 (Milestone 3) added side nodes, mirror twins, stored stage
 * numbers and crossfeed. A version 1 blueprint is a valid version 2 one once
 * its version number is changed: saves and design files migrate that way.
 */
export const BLUEPRINT_FORMAT_VERSION = 5;

/** Format 5 (2026-11-30): every part is 0.8 times the size it was in format 4, so the capsule is 1 m wide and sizes fit a 0.25 m grid. */
export const SIZE_SCALE_V5 = 0.8;

/**
 * The attachment points a part offers. Main parts stack on `top` and
 * `bottom`. Tanks and capsules also have `left` and `right` side nodes for
 * side parts; a radial decoupler's `left` or `right` node (the side facing
 * away from what it is mounted on) holds a side column. Left is a quarter
 * turn counter-clockwise from the vessel's axis.
 */
export const AttachNodeSchema = z.enum(['top', 'bottom', 'left', 'right', 'overlay']);
export type AttachNode = z.infer<typeof AttachNodeSchema>;

const PartParamsSchema = z.strictObject({
  /** Procedural tank size. */
  diameterM: z.number().positive().optional(),
  lengthM: z.number().positive().optional(),
  /** Engine thrust limit as a fraction, 0.01 to 1 (shown to the player as 1–100%). */
  thrustLimit: z.number().min(0.01).max(1).optional(),
  /** Radial decouplers only: let propellant flow inward through it, from the side column to the part it is mounted on. */
  crossfeed: z.boolean().optional(),
  /** Inflatable heat shields and inflatable tanks (Milestones 12t and F): set when it has been inflated. */
  inflated: z.literal(true).optional(),
  /**
   * Fusion tanks and engines only (Milestone F): the fusion fuel it holds or burns (absent: deuterium). A widening of blueprint
   * format 5 with no version bump (no older file has it).
   */
  fuel: z.enum(['deuterium', 'helium3']).optional(),
  /** Inflatable tanks only (Milestone F): the diameter it inflates to (m). A widening of format 5 with no version bump. */
  inflatedDiameterM: z.number().positive().optional(),
  /**
   * Tanks only (Milestone LF): the colour scheme it is painted in, by name (see `render/tankSkins.ts`). Drawing only:
   * nothing in the sim reads it. A widening of blueprint format 4 with no version bump; absent means the plain white.
   */
  skin: z.string().regex(/^[a-z][a-z-]{0,23}$/).optional(),
  /**
   * Stack decouplers only: the width of the top face as a fraction of the bottom one (0.4 to 1), so one decoupler can step
   * from a wide tank down to a narrow one like an adapter. Absent means a plain cylinder. A widening of blueprint format 4
   * with no version bump (no older file has it).
   */
  topFraction: z.number().min(0.4).max(1).optional(),
  /**
   * Landing legs only: set when the player chose "deployed at launch" in the part menu. Without it a vessel with legs
   * leaves the pad with them retracted. A widening of blueprint format 4 with no version bump (no older file has it).
   */
  deployedAtLaunch: z.literal(true).optional(),
  /**
   * Struts placed end to end (2026-11-30): the vector from the strut's first end to its second, in metres on the builder table (x to
   * the right, y up). Its `place` is the middle of the two ends, and it hangs off its host as a surface-mounted part (node `overlay`):
   * it has no shape, so it may cross gaps and empty space. Absent on a strut stacked or hung from a side node as before. A widening of
   * blueprint format 5 with no version bump (no older file has it).
   */
  strutDx: z.number().finite().optional(),
  strutDy: z.number().finite().optional(),
  /**
   * Beams and panels only (2026-12-20, the user: let each structural part draw in front of or behind other parts): where it is drawn.
   * Drawing only: drag, heat and the flow effects ignore it. Absent means the catalog's `beam.layer`. A widening of blueprint format 5
   * with no version bump (no older file has it).
   */
  layer: z.enum(['front', 'behind']).optional(),
});

/**
 * Where a part sits on the builder table (Milestone SFS): `x` to the right and
 * `y` up, in meters from the centre of the root part; `rot` in quarter turns
 * counter-clockwise from upright (a part's top is its up); `flip` mirrors it
 * left for right. The table's up is the rocket's frame.
 */
export const PlaceSchema = z.strictObject({
  x: z.number().finite(),
  y: z.number().finite(),
  rot: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  flip: z.boolean(),
});
export type Place = z.infer<typeof PlaceSchema>;

const PartInstanceSchema = z.strictObject({
  /** Unique within the blueprint. */
  id: z.string().min(1),
  /** The action group the part answers to (Milestone UX): keys 1 to 9 in flight. Absent: none. */
  group: z.number().int().min(1).max(9).optional(),
  /** Which part from the catalog this is. */
  partId: z.string().min(1),
  params: PartParamsSchema.optional(),
  /**
   * The instance this part hangs off, and which of that instance's nodes it
   * uses. Null for the one root part.
   */
  attachedTo: z
    .strictObject({
      instanceId: z.string().min(1),
      node: AttachNodeSchema,
      /** On a side node of a tank or capsule: distance from the parent's top face down to this part's centre (m). */
      alongM: z.number().nonnegative().optional(),
      /**
       * On a top or bottom node: the part's axis is this far to the vessel's left of its parent's axis (negative: right),
       * so the part starts a column of its own flush against that face. Absent or 0: on the axis, in the parent's column.
       */
      acrossM: z.number().finite().optional(),
    })
    .nullable(),
  /** Where the part sits. Absent in a blueprint nothing has placed yet (the assembler then places it by the stacking rules). */
  place: PlaceSchema.optional(),
  /** The other part of a mirrored pair. The builder edits twins together; the sim ignores this. */
  mirror: z.string().min(1).optional(),
  /**
   * The stage this part fires in (0 is the first press). Only for parts the
   * stage key fires. Optional in designs; every flying vessel has them.
   */
  stage: z.number().int().nonnegative().optional(),
});

/**
 * The structure of a blueprint. This checks that the links form one tree; it
 * knows nothing about the part catalog. Checks that need the catalog (exactly
 * one capsule, tank sizes in range) are in `sim/vessel/blueprint.ts`.
 */
export const BlueprintSchema = z
  .strictObject({
    formatVersion: z.literal(BLUEPRINT_FORMAT_VERSION),
    name: z.string().min(1),
    parts: z.array(PartInstanceSchema).min(1),
  })
  .superRefine((blueprint, ctx) => {
    const ids = new Set<string>();
    blueprint.parts.forEach((part, index) => {
      if (ids.has(part.id)) {
        ctx.addIssue({ code: 'custom', path: ['parts', index, 'id'], message: `duplicate instance id "${part.id}"` });
      }
      ids.add(part.id);
    });

    const placed = blueprint.parts.filter((part) => part.place).length;
    if (placed !== 0 && placed !== blueprint.parts.length) {
      ctx.addIssue({ code: 'custom', path: ['parts'], message: 'either every part has a place or none does' });
    }

    const roots = blueprint.parts.filter((part) => part.attachedTo === null);
    if (roots.length !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['parts'],
        message: `exactly one part must be the root (attachedTo: null), found ${roots.length}`,
      });
    }

    const hasPlaces = placed === blueprint.parts.length;
    const parentOf = new Map(blueprint.parts.map((part) => [part.id, part.attachedTo?.instanceId]));
    const usedNodes = new Set<string>();
    blueprint.parts.forEach((part, index) => {
      const link = part.attachedTo;
      if (!link) return;
      const path = ['parts', index, 'attachedTo'];
      if (!ids.has(link.instanceId)) {
        ctx.addIssue({ code: 'custom', path, message: `attached to unknown instance "${link.instanceId}"` });
        return;
      }
      // A side node can hold several side parts (they are kept apart by not overlapping); top and bottom hold one.
      const nodeKey = `${link.instanceId}/${link.node}`;
      if (!hasPlaces && (link.node === 'top' || link.node === 'bottom') && usedNodes.has(nodeKey)) {
        ctx.addIssue({
          code: 'custom',
          path,
          message: `the ${link.node} node of "${link.instanceId}" already has a part attached`,
        });
      }
      usedNodes.add(nodeKey);

      // Follow the links up; meeting a part twice means they form a loop.
      // (Mirror links are checked after this loop.)
      const visited = new Set<string>([part.id]);
      let current: string | undefined = link.instanceId;
      while (current !== undefined) {
        if (visited.has(current)) {
          ctx.addIssue({ code: 'custom', path, message: `the attachments of "${part.id}" form a loop` });
          return;
        }
        visited.add(current);
        current = parentOf.get(current);
      }
    });

    // Mirror twins name each other and are the same kind of part.
    const byId = new Map(blueprint.parts.map((part) => [part.id, part]));
    blueprint.parts.forEach((part, index) => {
      if (part.mirror === undefined) return;
      const path = ['parts', index, 'mirror'];
      const twin = byId.get(part.mirror);
      if (!twin || twin.id === part.id) {
        ctx.addIssue({ code: 'custom', path, message: `mirror twin "${part.mirror}" is not another part of this design` });
      } else if (twin.mirror !== part.id) {
        ctx.addIssue({ code: 'custom', path, message: `mirror twin "${twin.id}" does not name "${part.id}" back` });
      } else if (twin.partId !== part.partId) {
        ctx.addIssue({ code: 'custom', path, message: `mirror twin "${twin.id}" is a different part` });
      }
    });
  });

export type Blueprint = z.infer<typeof BlueprintSchema>;
export type AttachLink = NonNullable<z.infer<typeof PartInstanceSchema>['attachedTo']>;
export type PartInstance = z.infer<typeof PartInstanceSchema>;
export type PartParams = z.infer<typeof PartParamsSchema>;

/**
 * A blueprint of format 1, 2 or 3 with its version changed to the current one;
 * anything else is returned as it is. The one place the version step lives:
 * designs, saves and the builder's loose sections all use it.
 */
export function upgradeBlueprint(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw;
  const version = (raw as { formatVersion?: unknown }).formatVersion;
  // Formats 1 to 3 are valid format 4 ones as they are; format 4 to 5 changes every length in the file by one factor.
  return version === 1 || version === 2 || version === 3 || version === 4 ? scaleBlueprintMetres(raw as Record<string, unknown>, SIZE_SCALE_V5) : raw;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A format 1 to 4 blueprint written as a format 5 one: the explicit sizes (`diameterM`, `lengthM`), the heights along a
 * parent (`alongM`), the offsets across (`acrossM`) and the table places are multiplied by `factor`. Tanks always carry
 * their sizes, so their volume scales by factor³ and the game's propellant density (÷ factor³) keeps their propellant.
 */
export function scaleBlueprintMetres(raw: Record<string, unknown>, factor: number): Record<string, unknown> {
  const scale = (value: unknown): unknown => (typeof value === 'number' ? value * factor : value);
  const parts = Array.isArray(raw['parts']) ? raw['parts'] : [];
  return {
    ...raw,
    formatVersion: BLUEPRINT_FORMAT_VERSION,
    parts: parts.map((part: unknown) => {
      if (!isRecord(part)) return part;
      const out: Record<string, unknown> = { ...part };
      if (isRecord(part['params'])) {
        const params: Record<string, unknown> = { ...part['params'] };
        if ('diameterM' in params) params['diameterM'] = scale(params['diameterM']);
        if ('lengthM' in params) params['lengthM'] = scale(params['lengthM']);
        out['params'] = params;
      }
      if (isRecord(part['attachedTo'])) {
        const link: Record<string, unknown> = { ...part['attachedTo'] };
        if ('alongM' in link) link['alongM'] = scale(link['alongM']);
        if ('acrossM' in link) link['acrossM'] = scale(link['acrossM']);
        out['attachedTo'] = link;
      }
      if (isRecord(part['place'])) out['place'] = { ...part['place'], x: scale(part['place']['x']), y: scale(part['place']['y']) };
      return out;
    }),
  };
}

/** Validates the structure of a blueprint (upgrading an older format first), or throws a DataError naming `source`. */
export const parseBlueprint = (raw: unknown, source: string): Blueprint =>
  parseData(BlueprintSchema, upgradeBlueprint(raw), source);
