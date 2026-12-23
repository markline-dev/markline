// Markdown for agents: each page's Markdown (served at <page>.md) and an
// llms.txt index per top-level section (/<section>/llms.txt). Pure, so it's
// unit-tested; build-search.mjs writes the files to public/ (static export),
// and app/api/md + app/api/llms serve the same text under `next dev` and the
// Node server, where those files may not exist yet.
//
// A "doc" here is { url, title, lede, body, layout }: body is the MDX source
// without its frontmatter.

import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import { unified } from "unified";

const parser = unified().use(remarkParse).use(remarkMdx);
// Text that is Markdown but not MDX (a lede, a spec's description), where a
// stray "<" or "{" is prose.
const markdownParser = unified().use(remarkParse);

/** MDX body → portable Markdown: drop the import/export blocks and comments,
 *  as the page itself does, and collapse blank runs. It's parsed, since neither
 *  can be told from prose or code line by line. (Authored components like <Note>
 *  stay — they read fine as context.) A page that doesn't parse can't render
 *  either, so its source is left as it is. */
export function mdxToMarkdown(md) {
  const cuts = [];
  const visit = (node) => {
    const expression = node.type === "mdxFlowExpression" || node.type === "mdxTextExpression";
    // An expression with an empty program holds nothing but comments.
    if (node.type === "mdxjsEsm" || (expression && node.data?.estree?.body.length === 0)) cuts.push(node.position);
    (node.children ?? []).forEach(visit);
  };
  try {
    visit(parser.parse(md));
  } catch {
    return md.replace(/\n{3,}/g, "\n\n").trim();
  }
  let out = md;
  for (const { start, end } of cuts.reverse()) out = out.slice(0, start.offset) + out.slice(end.offset);
  return out.replace(/\n{3,}/g, "\n\n").trim();
}

// Warnings already given, so a source read twice (llms-full.txt, then its .md) warns once.
const unparsed = new Set();

/** Is `url` a link to a page of the site: "/x", not "//cdn" or "https://…". */
const siteUrl = (url) => typeof url === "string" && url.startsWith("/") && !url.startsWith("//");

/**
 * Links to pages of the site made absolute against `base`, the site's URL:
 * read out of context by an agent, or under a base path, a site-relative link
 * leads nowhere. It's parsed, as mdxToMarkdown is, so code (fenced, indented,
 * inline, at any depth) is left as written: links (`[a](/x)`), images,
 * reference definitions (`[a]: /x`), and `href` on a component, whether
 * written `href="/x"`, `href='/x'`, `href={"/x"}` or inside a prop
 * (`items={[{ href: "/x" }]}`). With `{ mdx: false }` it's read as plain
 * Markdown. No `base`, or a source that doesn't parse, no change; the latter
 * warns once, naming `label` (a page's path) when given.
 */
export function absoluteLinks(md, base, { mdx = true, label } = {}) {
  if (!base) return md;
  const b = String(base).replace(/\/$/, "");
  // Offsets in `md` where `b` goes: just before each link's leading "/".
  const at = [];
  // In Markdown the destination follows "](" (or "]:" in a definition), maybe
  // after spaces and a "<"; it's searched from `from` so link text can't match.
  const destination = (from, end, marker) => {
    let i = md.indexOf(marker, from);
    if (i < 0 || i >= end) return;
    i += marker.length;
    while (/\s/.test(md[i]) && i < end) i++;
    if (md[i] === "<") i++;
    if (md[i] === "/") at.push(i);
  };
  // An `href` inside an expression's program: a prop's object or nested JSX.
  const program = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(program);
    const key = node.type === "Property" ? node.key : node.type === "JSXAttribute" ? node.name : null;
    if (key && (key.name ?? key.value) === "href") stringStart(node.value);
    for (const [k, v] of Object.entries(node)) if (k !== "loc" && k !== "range" && v && typeof v === "object") program(v);
  };
  const stringStart = (v) => {
    if (v?.type === "JSXExpressionContainer") v = v.expression;
    if (v?.type === "Literal" && siteUrl(v.value)) at.push(v.start + 1);
    if (v?.type === "TemplateLiteral" && !v.expressions.length && siteUrl(v.quasis[0].value.cooked)) at.push(v.quasis[0].start);
  };
  const visit = (node) => {
    const { start, end } = node.position ?? {};
    if ((node.type === "link" || node.type === "image") && siteUrl(node.url)) {
      destination(node.children?.length ? node.children.at(-1).position.end.offset : start.offset, end.offset, "](");
    } else if (node.type === "definition" && siteUrl(node.url)) {
      destination(start.offset, end.offset, "]:");
    } else if (node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement") {
      for (const a of node.attributes) {
        if (a.type !== "mdxJsxAttribute") continue;
        if (typeof a.value === "string") {
          // href="/x" or href='/x': the value starts after "=" and its quote.
          const eq = md.indexOf("=", a.position.start.offset);
          if (a.name === "href" && siteUrl(a.value)) at.push(md.slice(eq + 1).search(/\S/) + eq + 2);
        } else if (a.value?.data?.estree) {
          if (a.name === "href") stringStart(a.value.data.estree.body[0]?.expression);
          else program(a.value.data.estree);
        }
      }
    }
    (node.children ?? []).forEach(visit);
  };
  try {
    visit((mdx ? parser : markdownParser).parse(md));
  } catch {
    const message = `[markline] ${label ?? "A source"} doesn't parse, so its links to the site stay relative.`;
    if (!unparsed.has(message)) {
      unparsed.add(message);
      console.warn(message);
    }
    return md;
  }
  let out = md;
  for (const i of [...new Set(at)].sort((x, y) => y - x)) out = out.slice(0, i) + b + out.slice(i);
  return out;
}

/** A page as one Markdown document: its title, lede, then its body, with
 *  links to the site absolute when `opts.base` (the site's URL) is known. */
export function pageMarkdown(doc, opts = {}) {
  let md = `# ${doc.title}\n\n`;
  if (doc.lede) md += `${absoluteLinks(doc.lede, opts.base, { mdx: false, label: doc.url && `${doc.url} (lede)` })}\n\n`;
  md += absoluteLinks(mdxToMarkdown(doc.body), opts.base, { label: doc.url });
  return `${md.trim()}\n`;
}

/** Where a page's Markdown is served: "/a/b" → "/a/b.md", "/" → "/index.md". */
export function markdownPath(url) {
  return url === "/" ? "/index.md" : `${url.replace(/\/$/, "")}.md`;
}

/** The page a .md path asks for: the inverse of markdownPath. */
export function pathFromMarkdown(mdPath) {
  const p = mdPath.replace(/\.md$/, "");
  return p === "/index" || p === "" ? "/" : p;
}

/** Every sidebar link of the docs tabs, in sidebar order, with its tab and group. */
function sidebarEntries(cfg) {
  const tabs = (cfg.navigation?.tabs ?? []).filter((t) => !t.openapi);
  const out = [];
  const flatten = (items) => (items ?? []).flatMap((p) => [...(p.href ? [p] : []), ...flatten(p.pages)]);
  for (const tab of tabs) {
    for (const g of tab.groups ?? []) {
      for (const p of flatten(g.pages)) out.push({ href: p.href, label: p.label, tab: tab.label ?? "", group: g.group ?? "" });
    }
  }
  return out;
}

/** The top-level folders that hold pages: "/eleven-api/quickstart" → "eleven-api". */
export function sectionIds(docs) {
  const ids = [];
  for (const d of docs) {
    const parts = d.url.split("/").filter(Boolean);
    if (parts.length > 1 && !ids.includes(parts[0])) ids.push(parts[0]);
  }
  return ids;
}

const pretty = (s) => s.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());

/**
 * llms.txt for one top-level folder (`section`, e.g. "eleven-api"): the pages
 * under /<section>/, grouped and ordered as in the sidebar, with any the
 * sidebar doesn't list under "More". Undefined when the folder has no pages.
 *
 * `opts.name` is the site's name, `opts.abs` turns a path into a link.
 */
export function sectionIndex(cfg, docs, section, opts = {}) {
  const abs = opts.abs ?? ((u) => u);
  const prefix = `/${section}`;
  const inSection = (u) => u === prefix || u.startsWith(`${prefix}/`);
  const byUrl = new Map(docs.filter((d) => inSection(d.url) && d.layout !== "landing").map((d) => [d.url, d]));
  if (![...byUrl.keys()].some((u) => u !== prefix)) return undefined;

  const entries = sidebarEntries(cfg).filter((e) => byUrl.has(e.href));
  const tabs = [...new Set(entries.map((e) => e.tab))];
  // Named after the tab most of its pages sit in, else after the folder.
  const count = (t) => entries.filter((e) => e.tab === t).length;
  const title = [...tabs].sort((a, b) => count(b) - count(a))[0] || pretty(section);

  const groups = [];
  const used = new Set();
  for (const e of entries) {
    if (used.has(e.href)) continue;
    used.add(e.href);
    const heading = tabs.length > 1 ? [e.tab, e.group].filter(Boolean).join(" · ") : e.group || title;
    let g = groups.find((x) => x.heading === heading);
    if (!g) groups.push((g = { heading, pages: [] }));
    g.pages.push({ ...byUrl.get(e.href), title: e.label ?? byUrl.get(e.href).title });
  }
  const leftover = [...byUrl.values()].filter((d) => !used.has(d.url));
  if (leftover.length) groups.push({ heading: "More", pages: leftover });

  let txt = `# ${opts.name ? `${opts.name}: ` : ""}${title}\n\n`;
  txt +=
    `This index lists the pages under ${prefix}. Add \`.md\` to a page's URL for its Markdown. ` +
    `The index of the whole site is at [llms.txt](${abs("/llms.txt")}).\n\n`;
  for (const g of groups) {
    txt += `## ${g.heading}\n\n`;
    for (const p of g.pages) txt += `- [${p.title}](${abs(p.url)})${p.lede ? `: ${p.lede}` : ""}\n`;
    txt += "\n";
  }
  return `${txt.trim()}\n`;
}
