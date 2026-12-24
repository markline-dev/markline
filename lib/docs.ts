import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { contentRoot, isSafeSlug } from "./paths";
import { loadConfig, contentPrefixIds } from "./config";
import { formatDate } from "./changelog-core";

import type { TocItem } from "./toc";

export type { TocItem };

export type DocFrontmatter = {
  title: string;
  lede?: string;
  /** SEO meta description; falls back to `lede`, then `seo.description`. */
  description?: string;
  toc?: TocItem[];
  /** `toc: steps`: "On this page" lists every <Step> title as well. */
  tocSteps?: boolean;
  last_updated?: string;
  crumbs?: { label: string; href?: string }[];
  /** Pages listed under "Related articles" at the end, by path. */
  related?: string[];
  /** Page layout: "doc" (default, sidebar + TOC), "landing" (full-width
   *  marketing) or "hub" (a full-width hero with search above the sidebar —
   *  a help-center home). */
  layout?: "doc" | "landing" | "hub";
  /** Hub layout only: the hero's image, background and search box text. */
  hero?: {
    image?: string;
    /** "contained" (default): a boxed illustration. "bleed": fills the
     *  hero's right side, top to bottom, cropped to fit. */
    imageStyle?: "contained" | "bleed";
    /** An image path or URL (cover-fitted), or any CSS background. */
    background?: string;
    /** "light" for light text on a dark background. */
    text?: "dark" | "light";
    /** "center" centres the title, lede and search; for a hero without an
     *  image beside it. */
    align?: "left" | "center";
    placeholder?: string;
  };
  /** `false` hides the sidebar on desktop, so the page uses the full width
   *  (it stays in the phone menu). For a help-center home made of cards. */
  sidebar?: boolean;
  /** Author-curated starter questions for the Ask AI panel on this page (max 3). */
  aiSuggestions?: string[];
  /** `true`: the page is reached by link only. It's left out of search, the
   *  llms.txt files, llms-full.txt and sitemap.xml (scripts/build-search.mjs),
   *  and its metadata asks search engines not to index it. */
  unlisted?: boolean;
};

export type Doc = {
  slug: string[];          // [] for root /
  pathname: string;        // "/" or "/concepts/ledger"
  fm: DocFrontmatter;
  body: string;
  sourcePath: string;      // path of the source file relative to the content root
  variant?: string;        // non-default version/locale id, when this doc belongs to one
};

/** Docs root for a content variant (version or locale). The default lives at <root>/docs. */
function docsRoot(variantId?: string): string {
  return variantId
    ? path.join(contentRoot(), variantId, "docs")
    : path.join(contentRoot(), "docs");
}

/**
 * `last_updated` as shown. An unquoted `2026-11-08` reaches us as a Date (YAML
 * reads it as one), so it's written out as that day, in UTC so no timezone can
 * move it. Anything else is shown as the author wrote it.
 */
export function lastUpdated(value: unknown): string | undefined {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : formatDate(value.toISOString().slice(0, 10));
  if (value === undefined || value === null || value === "") return undefined;
  return String(value);
}

function readMdx(filePath: string): { fm: DocFrontmatter; body: string } {
  const raw = fs.readFileSync(filePath, "utf8");
  const { data, content } = matter(raw);
  const fm: DocFrontmatter = {
    title: String(data.title ?? ""),
    lede: data.lede ? String(data.lede) : undefined,
    description: data.description ? String(data.description) : undefined,
    // A list replaces the automatic "On this page"; `toc: false` hides it.
    toc: Array.isArray(data.toc) ? (data.toc as TocItem[]) : data.toc === false ? [] : undefined,
    tocSteps: data.toc === "steps" ? true : undefined,
    last_updated: lastUpdated(data.last_updated),
    crumbs: Array.isArray(data.crumbs) ? data.crumbs : undefined,
    related: Array.isArray(data.related) ? data.related.filter((r: unknown) => typeof r === "string") : undefined,
    layout: data.layout === "landing" || data.layout === "hub" ? data.layout : undefined,
    hero:
      data.hero && typeof data.hero === "object"
        ? {
            image: typeof data.hero.image === "string" ? data.hero.image : undefined,
            imageStyle: data.hero.imageStyle === "bleed" ? "bleed" : undefined,
            background: typeof data.hero.background === "string" ? data.hero.background : undefined,
            text: data.hero.text === "light" ? "light" : undefined,
            align: data.hero.align === "center" ? "center" : undefined,
            placeholder: typeof data.hero.placeholder === "string" ? data.hero.placeholder : undefined,
          }
        : undefined,
    sidebar: data.sidebar === false ? false : undefined,
    aiSuggestions: Array.isArray(data.aiSuggestions)
      ? data.aiSuggestions.filter((s: unknown) => typeof s === "string" && s.trim()).map((s: string) => s.trim()).slice(0, 3)
      : undefined,
    unlisted: data.unlisted === true ? true : undefined,
  };
  return { fm, body: content };
}

/** The .mdx files under `dir`. A link is followed like what it points at, so
 *  shared docs can be linked in; `parents` catches a link back up the tree. */
function walk(dir: string, parents: string[] = []): string[] {
  const real = fs.realpathSync(dir);
  if (parents.includes(real)) return [];
  const out: string[] = [];
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const stat = fs.statSync(p, { throwIfNoEntry: false });
    if (stat?.isDirectory()) out.push(...walk(p, [...parents, real]));
    else if (stat?.isFile() && name.endsWith(".mdx")) out.push(p);
  }
  return out;
}

/** Relative slug within a version's docs root ([] for its index). */
function slugFromFile(root: string, filePath: string): string[] {
  const rel = path.relative(root, filePath).replace(/\.mdx$/, "");
  if (rel === "index") return [];
  // NFC, as links and requests are: a name saved decomposed ("naïve" as
  // i + diaeresis) is then prerendered under the URL its links use.
  const parts = rel.split(path.sep).map((p) => p.normalize("NFC"));
  return parts[parts.length - 1] === "index" ? parts.slice(0, -1) : parts;
}

function listVariantDocs(variantId?: string): Doc[] {
  const root = docsRoot(variantId);
  if (!fs.existsSync(root)) return [];
  return walk(root).map((filePath) => {
    const rel = slugFromFile(root, filePath);
    const slug = variantId ? [variantId, ...rel] : rel;
    const { fm, body } = readMdx(filePath);
    return {
      slug,
      pathname: slug.length === 0 ? "/" : `/${slug.join("/")}`,
      fm,
      body,
      sourcePath: path.relative(contentRoot(), filePath),
      variant: variantId,
    };
  });
}

export function listDocs(): Doc[] {
  const prefixes = contentPrefixIds(loadConfig());
  return [listVariantDocs(undefined), ...prefixes.map((p) => listVariantDocs(p))].flat();
}

/**
 * `file` as it's spelled on disk. A name with an accent can be stored composed
 * ("café") or decomposed ("cafe" + accent), and a URL can carry either, so a
 * name that isn't found as written is looked up by its NFC form.
 */
function onDisk(file: string): string | undefined {
  if (fs.existsSync(file)) return file;
  const parts = path.relative(contentRoot(), file).split(path.sep);
  let dir = contentRoot();
  for (const part of parts) {
    if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return undefined;
    const want = part.normalize("NFC");
    const match = fs.readdirSync(dir).find((n) => n.normalize("NFC") === want);
    if (!match) return undefined;
    dir = path.join(dir, match);
  }
  return fs.existsSync(dir) ? dir : undefined;
}

export function getDoc(slug: string[] | undefined): Doc | undefined {
  const s = slug ?? [];
  if (!isSafeSlug(s)) return undefined;
  const prefixes = contentPrefixIds(loadConfig());
  const variantId = s.length > 0 && prefixes.includes(s[0]) ? s[0] : undefined;
  const rest = variantId ? s.slice(1) : s;
  const root = docsRoot(variantId);

  const candidates: string[] = [];
  if (rest.length === 0) {
    candidates.push(path.join(root, "index.mdx"));
  } else {
    candidates.push(path.join(root, `${rest.join(path.sep)}.mdx`));
    candidates.push(path.join(root, rest.join(path.sep), "index.mdx"));
  }
  const found = candidates.map(onDisk).find((c): c is string => !!c);
  if (!found) return undefined;
  const { fm, body } = readMdx(found);
  return {
    slug: s,
    pathname: s.length === 0 ? "/" : `/${s.join("/")}`,
    fm,
    body,
    sourcePath: path.relative(contentRoot(), found),
    variant: variantId,
  };
}
