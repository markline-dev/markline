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

/**
 * Links to pages of the site ("](/quickstart)", href="/otp") made absolute
 * against `base`, the site's URL: read out of context by an agent, or under a
 * base path, a site-relative link leads nowhere. Code (fenced or inline) is
 * left as written. No `base`, no change.
 */
export function absoluteLinks(md, base) {
  if (!base) return md;
  const b = String(base).replace(/\/$/, "");
  const prose = (s) => s.replace(/\]\(\/(?!\/)/g, `](${b}/`).replace(/href="\/(?!\/)/g, `href="${b}/`);
  return md
    .split(/(^(?:```|~~~)[^\n]*\n[\s\S]*?^(?:```|~~~)[ \t]*$)/m)
    .map((part, i) => (i % 2 ? part : part.split(/(`[^`\n]*`)/).map((s, j) => (j % 2 ? s : prose(s))).join("")))
    .join("");
}

/** A page as one Markdown document: its title, lede, then its body, with
 *  links to the site absolute when `opts.base` (the site's URL) is known. */
export function pageMarkdown(doc, opts = {}) {
  let md = `# ${doc.title}\n\n`;
  if (doc.lede) md += `${doc.lede}\n\n`;
  md += mdxToMarkdown(doc.body);
  return `${absoluteLinks(md.trim(), opts.base)}\n`;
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
