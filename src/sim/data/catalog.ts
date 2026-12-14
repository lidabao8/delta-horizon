import { BodiesFileSchema, type BodyDef } from './bodySchema';
import { CareerFileSchema, TechFileSchema, type CareerData, type RetiredNode, type TechNode } from './careerSchema';
import { DataError } from './errors';
import { parseData } from './errors';
import { PartsFileSchema, type PartDef } from './partSchema';
import { TuningSchema, type Tuning } from './tuningSchema';

/** The raw contents of the data files, as parsed JSON. The app reads the files; the sim never does. */
export interface RawCatalog {
  readonly parts: unknown;
  readonly bodies: unknown;
  readonly tuning: unknown;
  readonly career: unknown;
  readonly tech: unknown;
}

/** Every piece of validated game data. Read-only: the sim receives it as an argument. */
export interface Catalog {
  readonly parts: Readonly<Record<string, PartDef>>;
  /** Parts in file order, for the builder's palette. */
  readonly partList: readonly PartDef[];
  readonly bodies: Readonly<Record<string, BodyDef>>;
  /** Bodies ordered so that every parent comes before its children. */
  readonly bodyList: readonly BodyDef[];
  readonly rootBodyId: string;
  /** The player's home world: the body flagged `home`, or the first body that is not space when none is. */
  readonly homeBodyId: string;
  readonly tuning: Tuning;
  readonly career: CareerData;
  /** Tech nodes in file order; every node's requirements come earlier in the list. */
  readonly tech: readonly TechNode[];
  /** Nodes no longer offered (Milestone 12t): what they unlocked stays unlocked for a career that researched them. */
  readonly retiredTech: readonly RetiredNode[];
}

/** Validates the three data files and builds the catalog, or throws a DataError. */
export function loadCatalog(raw: RawCatalog): Catalog {
  const partList = parseData(PartsFileSchema, raw.parts, 'data/parts.json').parts;
  const bodies = parseData(BodiesFileSchema, raw.bodies, 'data/bodies.json').bodies;
  const tuning = parseData(TuningSchema, raw.tuning, 'data/tuning.json');
  const career = parseData(CareerFileSchema, raw.career, 'data/career.json');
  const techFile = parseData(TechFileSchema, raw.tech, 'data/tech.json');
  const tech = techFile.nodes;
  const retiredTech = techFile.retired ?? [];

  const bodyList = parentsFirst(bodies);
  const root = bodyList[0]!;

  const careerIssues = Object.keys(career.science.bodies)
    .filter((id) => !bodies.some((body) => body.id === id))
    .map((id) => `science.bodies: unknown body "${id}"`);
  // A body with no entry pays no science yet (Halcyon, the bodies of Milestone 11 until their values are set).
  if (careerIssues.length > 0) throw new DataError('data/career.json', careerIssues);
  const techIssues = techTreeIssues(tech, new Set(partList.map((part) => part.id)));
  for (const node of retiredTech) {
    if (tech.some((live) => live.id === node.id)) techIssues.push(`retired (${node.id}): also a live node`);
    for (const part of node.unlocks.parts ?? []) if (!partList.some((known) => known.id === part)) techIssues.push(`retired (${node.id}).unlocks.parts: unknown part "${part}"`);
  }
  if (techIssues.length > 0) throw new DataError('data/tech.json', techIssues);

  return {
    parts: Object.fromEntries(partList.map((part) => [part.id, part])),
    partList,
    bodies: Object.fromEntries(bodyList.map((body) => [body.id, body])),
    bodyList,
    rootBodyId: root.id,
    homeBodyId: (bodyList.find((body) => body.home) ?? bodyList.find((body) => !body.space) ?? root).id,
    tuning,
    career,
    tech,
    retiredTech,
  };
}

/** Checks the tech tree hangs together: unique ids, one free starting node, known parts, requirements listed earlier. */
function techTreeIssues(nodes: readonly TechNode[], partIds: ReadonlySet<string>): string[] {
  const issues: string[] = [];
  const seen = new Set<string>();
  nodes.forEach((node, index) => {
    const at = `nodes[${index}] (${node.id})`;
    if (seen.has(node.id)) issues.push(`${at}: duplicate id`);
    for (const required of node.requires) {
      if (!seen.has(required)) issues.push(`${at}.requires: "${required}" must be a node listed earlier`);
    }
    for (const part of node.unlocks.parts ?? []) {
      if (!partIds.has(part)) issues.push(`${at}.unlocks.parts: unknown part "${part}"`);
    }
    seen.add(node.id);
  });
  const starts = nodes.filter((node) => node.requires.length === 0 && node.costScience === 0);
  if (starts.length !== 1) issues.push('there must be exactly one starting node (no requirements, costing nothing)');
  return issues;
}

function parentsFirst(bodies: readonly BodyDef[]): BodyDef[] {
  const ordered: BodyDef[] = [];
  const placed = new Set<string>();
  // The schema guarantees one root and no loops, so this always finishes.
  while (ordered.length < bodies.length) {
    for (const body of bodies) {
      if (placed.has(body.id)) continue;
      if (body.parent === null || placed.has(body.parent)) {
        ordered.push(body);
        placed.add(body.id);
      }
    }
  }
  return ordered;
}
