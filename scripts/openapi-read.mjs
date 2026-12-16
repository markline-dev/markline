// Finding and reading a content folder's OpenAPI spec: one rule for the pages
// (lib/openapi.ts), the build (build-search.mjs, through readApiSpec) and the
// Try it proxy's settings. Plain JS; its types are openapi-read.d.mts.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { readYaml } from "./asyncapi-core.mjs";

/** Where a folder's spec is looked for, in order. */
const candidates = (dir) => ["openapi.json", "openapi.yaml", "openapi.yml"].map((f) => path.join(dir, "api", f));

/** The spec of `dir` (the content root, or a version's folder): the first of `api/openapi.json`, `.yaml`, `.yml` there, else where the JSON would be. */
export function openApiFile(dir) {
  const all = candidates(dir);
  return all.find((f) => fs.existsSync(f)) ?? all[0];
}

/** The latest reading of each YAML file, by its contents: a build reads a spec for several outputs, and a large one is slow to parse. */
const yamlCache = new Map();

function readYamlSpec(file) {
  const name = path.basename(file);
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { error: `${name} can't be read (${e?.code ?? "error"})` };
  }
  const digest = createHash("sha1").update(text).digest("hex");
  const hit = yamlCache.get(file);
  if (hit?.digest === digest) return hit.read;
  const { value, error } = readYaml(text);
  const read = error
    ? { error: `${name} isn't valid YAML (${error})` }
    : !value || typeof value !== "object" || Array.isArray(value)
      ? { error: `${name} isn't an OpenAPI document` }
      : { spec: value };
  yamlCache.set(file, { digest, read });
  return read;
}

/**
 * The spec in `dir`, parsed, or null when there's none. A YAML file that can't be
 * read gives an `error` saying why, with the line, and no `spec`; a broken
 * openapi.json throws. Callers share a YAML spec's object, so they mustn't change it.
 */
export function readOpenApiFile(dir) {
  const file = openApiFile(dir);
  if (!fs.existsSync(file)) return null;
  return file.endsWith(".json") ? { spec: JSON.parse(fs.readFileSync(file, "utf8")) } : readYamlSpec(file);
}

/** What to say about the spec files in `dir`: a YAML one that can't be read, and any that aren't read because an earlier one is. */
export function openApiWarnings(dir) {
  const [file, ...ignored] = candidates(dir).filter((f) => fs.existsSync(f));
  if (!file) return [];
  const name = path.basename(file);
  const error = name.endsWith(".json") ? undefined : readYamlSpec(file).error;
  return [
    ...(error ? [`[markline] ${error}, so its operations aren't shown.`] : []),
    ...ignored.map((f) => `[markline] api/${name} and api/${path.basename(f)} both exist; ${name} is read and ${path.basename(f)} is ignored.`),
  ];
}
