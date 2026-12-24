import fs from "node:fs";
import path from "node:path";
import { contentRoot } from "./paths";
import { tagSlug } from "./openapi-tags";

/** The slug tags had before accents were dropped: "Créditos" → "cr-ditos". */
function oldTagSlug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Old-name files already warned about. */
const warned = new Set<string>();

/**
 * A tag's intro file in `sectionsDir`: `<tagSlug>.mdx`, named like its page.
 * A file by the name accented tags had before (`cr-ditos-y-saldo.mdx`) is still
 * read, with a warning, once per file, to rename it. Null when there's neither.
 */
export function sectionIntroFile(sectionsDir: string, tagName: string, warn: (msg: string) => void = console.warn): string | null {
  const file = path.join(sectionsDir, `${tagSlug(tagName)}.mdx`);
  if (fs.existsSync(file)) return file;
  const old = path.join(sectionsDir, `${oldTagSlug(tagName)}.mdx`);
  if (old === file || !fs.existsSync(old)) return null;
  if (!warned.has(old)) {
    warned.add(old);
    warn(`[markline] ${path.relative(contentRoot(), old)} is the intro for the tag "${tagName}" by its old name; rename it to ${path.basename(file)}.`);
  }
  return old;
}
