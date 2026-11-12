import { z } from 'zod';
import { parseData } from './errors';

export const BLUEPRINT_FORMAT_VERSION = 1;

/** The attachment points a part offers. Milestone 1 stacks parts, so only these two exist. */
export const AttachNodeSchema = z.enum(['top', 'bottom']);
export type AttachNode = z.infer<typeof AttachNodeSchema>;

const PartParamsSchema = z.strictObject({
  /** Procedural tank size. */
  diameterM: z.number().positive().optional(),
  lengthM: z.number().positive().optional(),
  /** Engine thrust limit as a fraction, 0.01 to 1 (shown to the player as 1–100%). */
  thrustLimit: z.number().min(0.01).max(1).optional(),
});

const PartInstanceSchema = z.strictObject({
  /** Unique within the blueprint. */
  id: z.string().min(1),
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
    })
    .nullable(),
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

    const roots = blueprint.parts.filter((part) => part.attachedTo === null);
    if (roots.length !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['parts'],
        message: `exactly one part must be the root (attachedTo: null), found ${roots.length}`,
      });
    }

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
      const nodeKey = `${link.instanceId}/${link.node}`;
      if (usedNodes.has(nodeKey)) {
        ctx.addIssue({
          code: 'custom',
          path,
          message: `the ${link.node} node of "${link.instanceId}" already has a part attached`,
        });
      }
      usedNodes.add(nodeKey);

      // Follow the links up; meeting a part twice means they form a loop.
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
  });

export type Blueprint = z.infer<typeof BlueprintSchema>;
export type PartInstance = z.infer<typeof PartInstanceSchema>;
export type PartParams = z.infer<typeof PartParamsSchema>;

/** Validates the structure of a blueprint, or throws a DataError naming `source`. */
export const parseBlueprint = (raw: unknown, source: string): Blueprint =>
  parseData(BlueprintSchema, raw, source);
