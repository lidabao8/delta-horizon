import type { z } from 'zod';

/**
 * Thrown when a data file, blueprint or save does not match its schema.
 * `message` is written for the player: it names the source and lists every
 * problem, one per line. The app shows it on the error screen.
 */
export class DataError extends Error {
  readonly source: string;
  readonly issues: readonly string[];

  constructor(source: string, issues: readonly string[]) {
    super(`${source} is not valid:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`);
    this.name = 'DataError';
    this.source = source;
    this.issues = issues;
  }
}

/** Validates `raw` against `schema`, or throws a DataError naming `source`. */
export function parseData<Schema extends z.ZodType>(
  schema: Schema,
  raw: unknown,
  source: string,
): z.infer<Schema> {
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  throw new DataError(
    source,
    result.error.issues.map((issue) => describeIssue(issue, raw)),
  );
}

function describeIssue(issue: z.core.$ZodIssue, raw: unknown): string {
  const where = describePath(issue.path, raw);
  const what = describeProblem(issue);
  return where ? `${where}: ${what}` : what;
}

function describeProblem(issue: z.core.$ZodIssue): string {
  if (issue.code === 'invalid_type' && issue.message.endsWith('received undefined')) {
    return `is missing (expected ${issue.expected})`;
  }
  return issue.message;
}

/**
 * Turns ['parts', 2, 'dryMassKg'] into `parts[2] (engine-a).dryMassKg`, adding
 * the entry's id where it has one, so the player can find it in the file.
 */
function describePath(path: readonly PropertyKey[], raw: unknown): string {
  let text = '';
  let value: unknown = raw;
  for (const key of path) {
    value = isRecord(value) || Array.isArray(value) ? (value as Record<PropertyKey, unknown>)[key] : undefined;
    if (typeof key === 'number') {
      text += `[${key}]`;
      if (isRecord(value) && typeof value['id'] === 'string') text += ` (${value['id']})`;
    } else {
      text += text ? `.${String(key)}` : String(key);
    }
  }
  return text;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
