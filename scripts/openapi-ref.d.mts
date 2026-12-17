// Types for scripts/openapi-ref.mjs, which lib/openapi.ts and the tests import.

/** A key as a `$ref` segment: `~` and `/` escaped. */
export function escapeKey(key: string): string;
/** The node a `$ref` string points at and the keys leading to it, or undefined when there's nothing there. */
export function findRef(root: unknown, ref: string): { node: any; keys: string[] } | undefined;
