import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import { safeHref } from "@/scripts/safe-href.mjs";

// Descriptions come from the OpenAPI spec and are injected via
// dangerouslySetInnerHTML, so the output is sanitized: raw HTML in the source
// is already dropped (no rehype-raw), and rehype-sanitize's default (GitHub)
// schema keeps only the elements and attributes GFM produces (links, code,
// tables, lists). A link's href follows the rule every link does
// (scripts/safe-href.mjs): javascript:, data:, vbscript: and file: go, while
// mailto:, tel: or an app's own scheme stay. A link or image to a path of the
// site ("/guide", "/a.png") gets the base path, as in pages: unlike next/link,
// a plain <a> or <img> doesn't. Write it without the base path.
type Hast = { type: string; properties?: Record<string, unknown>; children?: Hast[] };
const schema = { ...defaultSchema, protocols: { ...defaultSchema.protocols, href: undefined } };
const withBasePath = (href: string) => {
  const base = process.env.NEXT_PUBLIC_MARKLINE_BASE_PATH ?? "";
  return base && href.startsWith("/") && !href.startsWith("//") ? `${base}${href}` : href;
};
const rehypeSafeHrefs = () => (tree: Hast) => {
  const walk = (n: Hast) => {
    if (n.type === "element" && n.properties && "href" in n.properties) {
      if (!safeHref(n.properties.href)) delete n.properties.href;
      else if (typeof n.properties.href === "string") n.properties.href = withBasePath(n.properties.href);
    }
    if (n.type === "element" && typeof n.properties?.src === "string") n.properties.src = withBasePath(n.properties.src);
    n.children?.forEach(walk);
  };
  walk(tree);
};
const mdProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype)
  .use(rehypeSanitize, schema)
  .use(rehypeSafeHrefs)
  .use(rehypeStringify);

/** Render markdown from spec descriptions to sanitized HTML. Unwraps single paragraphs to keep inline flow. */
export function mdToHtml(s: string): string;
export function mdToHtml(s?: string): string | undefined;
export function mdToHtml(s?: string): string | undefined {
  if (!s) return s;
  try {
    const html = String(mdProcessor.processSync(s)).trim();
    const m = html.match(/^<p>([\s\S]*)<\/p>$/);
    return m && !m[1].includes("<p>") ? m[1] : html;
  } catch {
    return s;
  }
}

/**
 * Plain-text rendition of a markdown description, for `meta`/OG/Twitter tags.
 * Renders the markdown and strips the markup, so constructs that carry their
 * meaning in the syntax (`code`, [links](url), **bold**) degrade to their text
 * instead of reaching a search snippet raw. Collapsed to one line and truncated
 * on a word boundary.
 */
export function mdToText(s: string, max?: number): string;
export function mdToText(s?: string, max?: number): string | undefined;
export function mdToText(s?: string, max = 160): string | undefined {
  if (!s) return s;
  const text = (mdToHtml(s) ?? "")
    .replace(/<[^>]+>/g, " ")
    // Decode after tag-stripping, and &amp; last, so a literal "&lt;b&gt;" in
    // the source can't reappear as a tag.
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#(?:39|x27);/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    // Tags become spaces so block boundaries still separate words, which leaves
    // a gap where an inline tag closed before punctuation (`code`. → "code .").
    .replace(/\s+([,.;:!?)\]])/g, "$1")
    .replace(/([(\[])\s+/g, "$1")
    .trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.]+$/, "") + "…";
}
