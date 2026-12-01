import type { PartInstance } from '../data/blueprintSchema';
import type { PartDef } from '../data/partSchema';

/**
 * Whether a part instance is surface-mounted: it sits on a host part with no shape of its own (node `overlay`). Instruments, cells and
 * fairings always are (their part is an overlay part); a strut is when it was placed end to end (it carries `strutDx`/`strutDy`), and an
 * older strut stacked or hung from a side node is not. Decided per instance, so older designs keep their struts as they were.
 */
export const isSurfaceMounted = (def: PartDef | undefined, instance: Pick<PartInstance, 'params'>): boolean =>
  Boolean(def?.overlay || (def?.strut && instance.params?.strutDx !== undefined));
