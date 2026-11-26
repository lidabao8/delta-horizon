import type { Blueprint } from '../../sim/data/blueprintSchema';
import type { Catalog } from '../../sim/data/catalog';
import { DataError } from '../../sim/data/errors';
import { deserializeDesign, serializeDesign, type DesignFile } from '../../sim/save/design';
import { deserializeWorkbench, serializeWorkbench, type Workbench, type WorkbenchFile } from '../../sim/save/workbench';
import { DESIGN_STORE, deleteRecord, getAllRecords, getRecord, putRecord } from './db';

/** A stored design as the library lists it. */
export interface DesignEntry {
  readonly id: string;
  readonly name: string;
  /** Milliseconds since 1970, for sorting. */
  readonly updatedAt: number;
  /** The starter rocket is always present and cannot be renamed or deleted. */
  readonly builtIn: boolean;
  /** A subassembly (Milestone UX): a section saved to add to other rockets, not a rocket to fly. */
  readonly subassembly: boolean;
}

interface DesignRecord {
  readonly id: string;
  readonly name: string;
  readonly updatedAt: number;
  /** A design file; the workbench record (version 2) holds a workbench file instead. */
  readonly file: DesignFile | WorkbenchFile;
  /** Saved as a subassembly (Milestone UX): kept on the record, not in the design file, so the file format is unchanged. */
  readonly subassembly?: true;
}

/** The design open in the builder is kept under this id, apart from the named designs. */
const WORKBENCH_ID = '@workbench';
export const STARTER_ID = '@starter';
const LIBRARY_EXPORT_KIND = 'delta-horizon-designs';

/**
 * The design library: named rocket designs kept in browser storage, shared
 * by every save game. The starter rocket is always in it.
 */
export class DesignLibrary {
  constructor(
    private readonly catalog: Catalog,
    private readonly starter: Blueprint,
  ) {}

  async list(): Promise<DesignEntry[]> {
    const records = await getAllRecords<DesignRecord>(DESIGN_STORE);
    const saved = records
      .filter((record) => record.id !== WORKBENCH_ID)
      .map((record) => ({ id: record.id, name: record.name, updatedAt: record.updatedAt, builtIn: false, subassembly: record.subassembly === true }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    return [{ id: STARTER_ID, name: this.starter.name, updatedAt: 0, builtIn: true, subassembly: false }, ...saved];
  }

  /** Loads a design, validating it against the current parts. Throws a DataError if it is corrupt. */
  async load(id: string): Promise<Blueprint> {
    if (id === STARTER_ID) return this.starter;
    const record = await getRecord<DesignRecord>(DESIGN_STORE, id);
    if (!record) throw new Error('That design is no longer in the library.');
    // A subassembly (Milestone UX) may have no capsule: it is a section to add to a rocket.
    return deserializeDesign(record.file, this.catalog, `design "${record.name}"`, record.subassembly === true);
  }

  /** Saves a design under its name, replacing any saved design with the same name. Returns its id. */
  async save(blueprint: Blueprint): Promise<string> {
    // A subassembly of the same name is a different thing: it is never replaced by a design (Milestone UX).
    const existing = (await this.list()).find((entry) => !entry.builtIn && !entry.subassembly && entry.name === blueprint.name);
    const id = existing?.id ?? `design-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
    await this.put(id, blueprint);
    return id;
  }

  /** Saves a section of a rocket as a subassembly (Milestone UX) under its name, replacing a subassembly of the same name. Returns its id. */
  async saveSubassembly(piece: Blueprint): Promise<string> {
    const existing = (await this.list()).find((entry) => entry.subassembly && entry.name === piece.name);
    const id = existing?.id ?? `assembly-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
    await this.put(id, piece, true);
    return id;
  }

  async rename(id: string, name: string): Promise<void> {
    const trimmed = name.trim();
    if (id === STARTER_ID || !trimmed) return;
    const blueprint = await this.load(id);
    const record = await getRecord<DesignRecord>(DESIGN_STORE, id);
    await this.put(id, { ...blueprint, name: trimmed }, record?.subassembly === true);
  }

  async delete(id: string): Promise<void> {
    if (id !== STARTER_ID) await deleteRecord(DESIGN_STORE, id);
  }

  /** Remembers what is on the builder's table (the design and any loose sections), so it is still there after a reload. */
  async saveWorkbench(workbench: Workbench): Promise<void> {
    const record: DesignRecord = { id: WORKBENCH_ID, name: workbench.design.name, updatedAt: Date.now(), file: serializeWorkbench(workbench) };
    await putRecord(DESIGN_STORE, record);
  }

  /** What was on the builder's table last time, or null if there is nothing or it can no longer be read. A record from before loose sections is a design alone. */
  async loadWorkbench(): Promise<Workbench | null> {
    try {
      const record = await getRecord<DesignRecord>(DESIGN_STORE, WORKBENCH_ID);
      return record ? deserializeWorkbench(record.file, this.catalog, 'the design in the builder') : null;
    } catch {
      return null;
    }
  }

  /** Every saved design (not the built-in starter) as one object, ready to be written to a file. */
  async exportAll(): Promise<unknown> {
    const records = await getAllRecords<DesignRecord>(DESIGN_STORE);
    return {
      kind: LIBRARY_EXPORT_KIND,
      formatVersion: 1,
      designs: records.filter((record) => record.id !== WORKBENCH_ID).map((record) => record.file),
    };
  }

  /**
   * Imports designs from an exported file, adding them to the library. Each
   * is validated first; if any is corrupt, nothing is imported. Returns how
   * many were added.
   */
  async importAll(raw: unknown, source: string): Promise<number> {
    const file = raw as { kind?: unknown; designs?: unknown } | null;
    if (!file || typeof file !== 'object' || file.kind !== LIBRARY_EXPORT_KIND || !Array.isArray(file.designs)) {
      throw new DataError(source, ['this is not an exported Delta Horizon design library']);
    }
    const designs = file.designs.map((design, index) =>
      deserializeDesign(design, this.catalog, `${source}, design ${index + 1}`),
    );
    for (const design of designs) await this.save(design);
    return designs.length;
  }

  private async put(id: string, blueprint: Blueprint, subassembly = false): Promise<void> {
    const record: DesignRecord = { id, name: blueprint.name, updatedAt: Date.now(), file: serializeDesign(blueprint), ...(subassembly ? { subassembly: true as const } : {}) };
    await putRecord(DESIGN_STORE, record);
  }
}
