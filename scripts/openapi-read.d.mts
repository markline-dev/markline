// Types for scripts/openapi-read.mjs, which lib/openapi.ts and the tests import.

/** The spec of a content folder: `api/openapi.json`, `.yaml` or `.yml`, the first there. */
export function openApiFile(dir: string): string;
/** The spec parsed, or why a YAML one can't be read; null when there's none. Don't change `spec`: it's shared. */
export function readOpenApiFile(dir: string): { spec?: any; error?: string } | null;
export function openApiWarnings(dir: string): string[];
