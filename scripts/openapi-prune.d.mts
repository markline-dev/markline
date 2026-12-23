// Types for scripts/openapi-prune.mjs, which lib/openapi.ts, scripts/asyncapi-core.mjs and the tests import.

/** The path parameters pruneSpec() cuts to their names, each with where it's used ("GET /v1/x/{id}"). */
export function hiddenPathParams(
  raw: unknown,
  hideExtensions: readonly string[],
  skipOperation?: (op: Record<string, unknown>) => boolean,
): { name: string; where: string[] }[];
/** A path item's parameters with the operation's own replacing those of the same name and `in`. */
export function mergeParameters(shared: unknown, own: unknown, resolve: (p: unknown) => unknown): unknown[];
export function pruneSpec<T>(raw: T, hideExtensions: readonly string[]): T;
/** One schema's visible part, for a schema with no `$ref`s left. Undefined when nothing of it is visible. */
export function pruneSchema<T>(schema: T, hideExtensions: readonly string[]): T | undefined;
/** An example without the keys `schema` (no `$ref`s left) declares hidden. */
export function pruneExample(value: unknown, schema: unknown, hideExtensions: readonly string[]): unknown;
