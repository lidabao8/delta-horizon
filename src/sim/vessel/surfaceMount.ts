import type { PartInstance } from '../data/blueprintSchema';
import type { PartDef } from '../data/partSchema';

/**
 * Whether a part is placed by its two ends (a span part): the strut, and the beams and panels (2026-12-19). Placed so, it carries
 * `strutDx`/`strutDy` and is surface-mounted.
 */
export const isSpanPart = (def: PartDef | undefined): boolean => Boolean(def?.strut || def?.beam);

/** Whether a span part ties together the parts it touches: the strut and the structural beams (those with a strength). */
export const spanJoins = (def: PartDef | undefined): boolean => Boolean(def?.strut || def?.beam?.strengthN);

/** How much a span part adds to a radial joint it braces (N): the strut's or a structural beam's strength, else 0. */
export const spanStrengthN = (def: PartDef): number => def.strut?.strengthN ?? def.beam?.strengthN ?? 0;

/**
 * Whether a part instance is surface-mounted: it sits on a host part with no shape of its own (node `overlay`). Instruments, cells and
 * fairings always are (their part is an overlay part); a strut is when it was placed end to end (it carries `strutDx`/`strutDy`), and an
 * older strut stacked or hung from a side node is not. Beams and panels are placed end to end like a strut. Decided per instance, so
 * older designs keep their struts as they were.
 */
export const isSurfaceMounted = (def: PartDef | undefined, instance: Pick<PartInstance, 'params'>): boolean =>
  Boolean(def?.overlay || (isSpanPart(def) && instance.params?.strutDx !== undefined));
