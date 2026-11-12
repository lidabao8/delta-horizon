import { buildBodySystem, type BodySystem } from '../bodies/system';
import type { Catalog } from '../data/catalog';

/**
 * The read-only data every sim function needs: the validated catalog and the
 * body system derived from it. Built once at start-up and passed in; it is
 * not part of the world state and is never saved.
 */
export interface SimContext {
  readonly catalog: Catalog;
  readonly bodies: BodySystem;
}

export const createSimContext = (catalog: Catalog): SimContext => ({
  catalog,
  bodies: buildBodySystem(catalog.bodyList),
});
