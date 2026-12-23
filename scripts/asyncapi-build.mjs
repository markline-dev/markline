// What a content folder's AsyncAPI document adds to the reference's plan, with the
// same rules for the pages (lib/openapi.ts) and the build (build-search.mjs): the
// page channels with nowhere else to go make ("WebSockets", after api.tags), its
// `x-tagGroups`, the tag names it makes known, and its warnings, which the build
// prints once because the page workers don't.
import fs from "node:fs";
import path from "node:path";
import { attachChannels, hideChannelFields, readAsyncApiFile, WEBSOCKETS_TAG } from "./asyncapi-core.mjs";
import { DEFAULT_HIDE_EXTENSIONS, NO_EXTRAS, resolveTag, resourcePages, resourcePlan, slugifyOpId } from "./openapi-order.mjs";
import { joinUrl } from "./asyncapi-core.mjs";
import { pageAnchors } from "./apiref-anchors.mjs";
import { eventAnchor, pageEvents } from "./openapi-events.mjs";
import { pruneSpec } from "./openapi-prune.mjs";
import { readOpenApiFile } from "./openapi-read.mjs";

// Same rule as tagSlug in lib/openapi-tags.ts (accents dropped from their letters).
const slug = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** `api.asyncapi.file` under `dir` (the content root, or a version's folder), else the first of `api/asyncapi.json`, `.yaml`, `.yml` there. */
export function asyncApiFile(dir, api) {
  if (api?.asyncapi?.file) return path.join(dir, api.asyncapi.file);
  return asyncApiDefaults(dir).find((f) => fs.existsSync(f)) ?? asyncApiDefaults(dir)[0];
}

/** api.asyncapi.file names a file that isn't there: said, rather than quietly showing no channels. */
export function missingFileWarnings(dir, api) {
  const file = api?.asyncapi?.file;
  return file && !fs.existsSync(path.join(dir, file)) ? [`[markline] api.asyncapi.file is "${file}", which doesn't exist, so no channels are shown.`] : [];
}

/** Where a folder's AsyncAPI document is looked for, in order, without api.asyncapi.file. */
const asyncApiDefaults = (dir) => ["asyncapi.json", "asyncapi.yaml", "asyncapi.yml"].map((f) => path.join(dir, "api", f));

/** The default-named documents in `dir` that aren't read because an earlier one is. */
function ignoredAsyncApi(dir, api) {
  if (api?.asyncapi?.file) return [];
  return asyncApiDefaults(dir).filter((f) => fs.existsSync(f)).slice(1);
}

// The specs readApiSpec() stands in for a folder with only an AsyncAPI document:
// tracked here, not by a key in the spec, which a real openapi.json could carry.
const standIns = new WeakSet();

/** Whether `spec` is readApiSpec()'s stand-in for a folder with only an AsyncAPI document. */
export const isStandIn = (spec) => !!spec && typeof spec === "object" && standIns.has(spec);

/**
 * The OpenAPI spec in `dir` (the content root, or a version's folder), parsed; a
 * spec with no operations when there's only an AsyncAPI document, so its channels
 * still get pages; null when there's neither. A YAML spec that can't be read counts
 * as none (openApiWarnings() says why).
 */
export function readApiSpec(dir, api) {
  const read = readOpenApiFile(dir);
  if (read && !read.error) return read.spec;
  if (!fs.existsSync(asyncApiFile(dir, api))) return null;
  const spec = { openapi: "3.0.0", info: { title: "", version: "" }, paths: {} };
  standIns.add(spec);
  return spec;
}

/**
 * `spec`: the OpenAPI spec beside the document, or null. `read` is the document
 * as read (null when there's none); `extras` is what it adds to resourcePlan().
 */
export function channelExtras(dir, spec, api) {
  const file = asyncApiFile(dir, api);
  const read = readAsyncApiFile(file, {
    perspective: api?.asyncapi?.perspective,
    showDeprecated: api?.showDeprecated,
    hideExtensions: api?.hideExtensions ?? DEFAULT_HIDE_EXTENSIONS,
  });
  if (!read) return { read: null, placed: new Map(), extras: NO_EXTRAS };
  // Two documents by the default names: the first is read, and the build says so.
  for (const other of ignoredAsyncApi(dir, api)) {
    read.warnings.push(`[markline] api/${path.basename(file)} and api/${path.basename(other)} both exist; ${path.basename(file)} is read and ${path.basename(other)} is ignored.`);
  }
  const plan = spec ? resourcePlan(spec, api) : { tags: [], ops: [] };
  const resources = plan.tags.map((name) => ({ name, paths: plan.ops.filter((o) => o.tag === name).map((o) => o.path) }));
  const plannedAs = (name) => plan.tags.find((t) => slug(t) === slug(name));

  // Declared tags (the document's own tag list) have pages, like OpenAPI tags: each
  // after api.tags (renamed, merged, hidden), or hidden by a flag on the tag object.
  // One that's already a page by its URL (an OpenAPI tag "speech" for "Speech") is that page.
  const declared = (read.tags ?? []).filter((t) => !t.hidden);
  const hiddenTags = new Set((read.tags ?? []).filter((t) => t.hidden).map((t) => t.name));
  // Two declared tags of one URL ("Real time", "real-time") are one page, the first's.
  const declaredPage = new Map();
  for (const t of declared) {
    const r = resolveTag(t.name, api);
    if (r === null) continue;
    const sameUrl = [...declaredPage.values()].find((p) => slug(p) === slug(r));
    declaredPage.set(t.name, plannedAs(r) ?? sameUrl ?? r);
  }
  const pageOfTag = (tag) => (hiddenTags.has(tag) ? null : declaredPage.has(tag) ? declaredPage.get(tag) : resolveTag(tag, api));
  const candidates = [...new Set(declaredPage.values())].filter((p) => !plan.tags.includes(p));

  // A channel joins the first of its tags that names a page (an OpenAPI resource or
  // a declared tag's), else the resource its path shares most with, else the rest.
  const first = attachChannels(read.channels, [...resources, ...candidates.map((name) => ({ name, paths: [] }))], pageOfTag);
  // A declared tag's page exists when a channel is on it.
  const tagPages = candidates.filter((p) => first.byResource.get(p)?.length);

  // The WebSockets page, as api.tags has it: renamed, merged into another page, or
  // hidden. A page the spec already has (its own "WebSockets" tag, a mergeInto
  // target, or a name of the same slug) keeps its place and just takes the channels.
  const page = first.rest.length ? resolveTag(WEBSOCKETS_TAG, api) : null;
  const planned = page === null ? undefined : plan.tags.find((t) => slug(t) === slug(page)) ?? tagPages.find((t) => slug(t) === slug(page));
  // A label on "WebSockets" can't reach a page the spec names differently ("websockets").
  const label = api?.tags && Object.prototype.hasOwnProperty.call(api.tags, WEBSOCKETS_TAG) ? api.tags[WEBSOCKETS_TAG]?.label : undefined;
  const warnings =
    planned !== undefined && planned !== page && page === WEBSOCKETS_TAG && typeof label === "string" && label.trim()
      ? [`[markline] api.tags: "${WEBSOCKETS_TAG}" has a label, but the WebSocket channels are on the spec's "${planned}" page, which it doesn't rename. Put the label on "${planned}".`]
      : [];
  // Where each channel lands. This is the one placement: the pages (placeChannels in
  // lib/openapi.ts) put channels where it says. A new WebSockets page is a resource
  // too, so a channel tagged for it joins it by tag: attach again with every page.
  const home = planned ?? page;
  const pages = [...resources, ...tagPages.map((name) => ({ name, paths: [] }))];
  if (page && planned === undefined) pages.push({ name: page, paths: [] });
  const final = attachChannels(read.channels, pages, pageOfTag);
  const placed = new Map(final.byResource);
  if (home && final.rest.length) placed.set(home, [...(placed.get(home) ?? []), ...final.rest]);
  // The channels as every output shows them: without the fields api.hideExtensions
  // hides. Pages, search and the llms files all take them from here.
  const exts = api?.hideExtensions ?? DEFAULT_HIDE_EXTENSIONS;
  for (const [name, list] of placed) placed.set(name, list.map((c) => hideChannelFields(c, exts)));

  // Labels and descriptions for the pages only channels make, as OpenAPI tags get
  // theirs: the title only from the tag the page is named after (a tag merged into
  // it, or renamed by mergeInto, doesn't title it); the description from that tag,
  // else the first tag merged into it.
  const labels = { [WEBSOCKETS_TAG]: WEBSOCKETS_TAG };
  const descriptions = {};
  for (const p of tagPages) {
    const own = declared.find((t) => t.name === p);
    if (own?.displayName) labels[p] = own.displayName;
    const description = own?.description ?? declared.find((t) => declaredPage.get(t.name) === p && t.description)?.description;
    if (description) descriptions[p] = description;
  }
  return {
    read,
    placed,
    extras: {
      pages: [...tagPages, ...(page && planned === undefined ? [page] : [])],
      warnings,
      groups: read.tagGroups,
      // Names api.tags, tagOrder and sections may use without a warning: the channels'
      // tags, the declared ones (with or without channels), and WebSockets.
      known: [WEBSOCKETS_TAG, ...new Set([...read.channels.flatMap((c) => c.tags), ...(read.tags ?? []).map((t) => t.name)])],
      labels,
      descriptions,
    },
  };
}

/** The document's warnings, and the resource pages only its channels make (as resourcePages() lists them). */
export function asyncApiReport(dir, spec, api) {
  const { read, extras } = channelExtras(dir, spec, api);
  if (!read) return { warnings: missingFileWarnings(dir, api), pages: [] };
  const before = new Set(spec ? resourcePlan(spec, api).tags : []);
  const pages = resourcePages(spec ?? {}, api, extras)
    .filter((p) => !before.has(p.name))
    .map(({ name, slug, title, section }) => ({ name, slug, title, section }));
  return { warnings: read.warnings, pages };
}

// Each spec's page events, computed once per build for its settings: search and
// both llms files ask channelPages for the same spec.
const eventsCache = new WeakMap();

/** The events on each page (their anchors are the page's own ids), by the pages' rule: pageEvents over the pruned spec. */
function eventsOfPages(spec, api, extras) {
  const key = JSON.stringify([api ?? null, extras.pages]);
  const bySettings = eventsCache.get(spec) ?? new Map();
  eventsCache.set(spec, bySettings);
  if (!bySettings.has(key)) {
    const pruned = pruneSpec(spec, api?.hideExtensions ?? DEFAULT_HIDE_EXTENSIONS);
    const prunedPlan = resourcePlan(pruned, api, extras);
    bySettings.set(
      key,
      pageEvents(pruned, {
        tags: Array.isArray(pruned.tags) ? pruned.tags.filter((t) => typeof t?.name === "string") : [],
        ops: prunedPlan.ops.map((o) => ({ page: o.tag, op: o.op })),
        pageOf: (t) => {
          const r = resolveTag(t, api);
          return r && (prunedPlan.alias.get(r) ?? r);
        },
      }),
    );
  }
  return bySettings.get(key);
}

/**
 * Every channel with the page it's on and its id there: `url` is
 * `/api-reference/<page>#<id>`, the anchor the page renders (pageAnchors, after
 * the page's operations in their order, and its events' anchors reserved).
 */
export function channelPages(dir, spec, api) {
  const { read, placed, extras } = channelExtras(dir, spec, api);
  if (!read || !spec) return [];
  const plan = resourcePlan(spec, api, extras);
  const events = eventsOfPages(spec, api, extras);
  const out = [];
  for (const page of resourcePages(spec, api, extras)) {
    const channels = placed.get(page.name) ?? [];
    if (!channels.length) continue;
    // The page's operations in its order: `x-nav-order` first, the rest as in the spec.
    const ops = plan.ops
      .filter((o) => o.tag === page.name)
      .map((o, i) => ({ i, navOrder: typeof o.op["x-nav-order"] === "number" ? o.op["x-nav-order"] : Infinity, o }))
      .sort((a, b) => a.navOrder - b.navOrder || a.i - b.i)
      .map(({ o }) => ({ summary: o.op.summary, operationId: o.op.operationId ?? slugifyOpId(o.method, o.path) }));
    const eventIds = (events.get(page.name) ?? []).map((e) => eventAnchor(e.name));
    const ids = pageAnchors(page.slug, ops, channels, eventIds).channels;
    channels.forEach((c, i) => out.push({ channel: c, page, id: ids[i], url: `/api-reference/${page.slug}#${ids[i]}` }));
  }
  return out;
}

/** Search records for the channels, beside apiSearchRecords()' operations. */
export function channelRecords(dir, spec, api, toPlainText = (s) => s) {
  return channelPages(dir, spec, api).map(({ channel: c, url }) => ({
    url,
    title: c.title ?? c.address,
    content: toPlainText(
      [c.title, c.description, `WSS ${c.address}`, ...c.messages.map((m) => [m.title ?? m.name, m.description ?? m.summary].filter(Boolean).join(" "))]
        .filter(Boolean)
        .join(" "),
    ),
    meta: "API reference",
  }));
}

const DIRECTION = { send: "Send", receive: "Receive", unspecified: "Message" };

// llms-full.txt's channel section is bounded, as a document can describe hundreds
// of channels whose messages share one large schema. Constants, not settings.

/** Example lines llms-full.txt shows before cutting (at a line, with "…"). */
export const LLMS_EXAMPLE_LINES = 20;
/** Items a list shows (fields, parameters) before "And N more on the page." */
export const LLMS_FIELDS = 30;
/** Message names listed for a channel the budget ran out in. */
export const LLMS_NAMES = 100;
/**
 * Bytes of the channel section printed in full, checked before each channel and
 * each message. Once it's passed, the channel it was passed in lists its other
 * messages by name, and the rest are listed with their links, as llms.txt lists them.
 */
export const LLMS_CHANNEL_BUDGET = 250_000;

/** A list of lines, its first LLMS_FIELDS when longer, then a sentence (not a list item) saying how many more. */
function capped(lines) {
  if (lines.length <= LLMS_FIELDS) return lines.join("\n");
  const more = lines.length - LLMS_FIELDS;
  return `${lines.slice(0, LLMS_FIELDS).join("\n")}\n\nAnd ${more} more on the page.`;
}

/** A schema's top-level fields as markdown list lines: name, type, required, deprecated, description. */
function fieldLines(schema) {
  const props = schema && typeof schema === "object" && schema.properties && typeof schema.properties === "object" ? schema.properties : {};
  const required = new Set(Array.isArray(schema?.required) ? schema.required : []);
  return Object.entries(props).map(([name, s]) => {
    const type = Array.isArray(s?.type) ? s.type.join(" | ") : s?.type;
    const notes = [type, required.has(name) ? "required" : null, s?.deprecated === true ? "deprecated" : null].filter(Boolean);
    const desc = typeof s?.description === "string" && s.description.trim() ? `: ${s.description.trim().replace(/\s*\n\s*/g, " ")}` : "";
    return `- \`${name}\`${notes.length ? ` (${notes.join(", ")})` : ""}${desc}`;
  });
}

/** An example as a json fence, its first LLMS_EXAMPLE_LINES lines when longer. */
function exampleFence(value) {
  const lines = (JSON.stringify(value, null, 2) ?? "").split("\n");
  const shown = lines.length > LLMS_EXAMPLE_LINES ? [...lines.slice(0, LLMS_EXAMPLE_LINES), "…"] : lines;
  return `\`\`\`json\n${shown.join("\n")}\n\`\`\``;
}

/** What a message's fields and example say, and the words for pointing back at them. */
function messageBody(m) {
  const fields = fieldLines(m.payload);
  const example = m.examples.length ? exampleFence(m.examples[0]) : "";
  const text = [fields.length ? `${capped(fields)}\n\n` : "", example ? `${example}\n\n` : ""].join("");
  const what = fields.length && example ? "fields and example" : fields.length ? "fields" : "example";
  // Compared uncut, so two that differ past a cap are both printed.
  const key = JSON.stringify([m.payload?.properties ?? null, m.payload?.required ?? null, m.examples.length ? m.examples[0] : null, text]);
  return { text, what, key };
}

const byteLength = (s) => Buffer.byteLength(s, "utf8");

/**
 * llms.txt's list of channels and llms-full.txt's section on them: each channel's
 * page link, connection URL, description, path and query parameters and headers,
 * and its messages: direction, name, description, fields and first example. The
 * channels come from channelExtras() with api.hideExtensions already applied, so
 * nothing the pages hide is printed here. `abs` makes a path absolute.
 *
 * Bounded: a message whose fields and example read exactly like an earlier one's
 * points back at it; field lists and examples are capped; and once the section
 * passes LLMS_CHANNEL_BUDGET, the remaining channels get their llms.txt line only.
 */
export function channelLlms(dir, spec, api, abs = (u) => u, limits = { budget: LLMS_CHANNEL_BUDGET }) {
  const pages = channelPages(dir, spec, api);
  if (!pages.length) return { index: "", full: "" };
  let index = "\n### WebSocket channels\n\n";
  let full = "";
  let size = 0;
  const add = (text) => {
    full += text;
    size += byteLength(text);
  };
  const over = () => size > limits.budget;
  add("\n\n---\n\n# WebSocket channels\n");
  // Each body printed so far, with the message and channel it was printed for.
  const printed = new Map();
  const linkOnly = [];
  for (const { channel: c, page, url } of pages) {
    const title = c.title ?? c.address;
    const wss = joinUrl(c.servers[0] ?? "", c.address);
    const line = `- [${title}](${abs(url)}): \`${wss}\`\n`;
    index += line;
    if (over()) {
      linkOnly.push(line);
      continue;
    }
    add(`\n## ${title}\n\n`);
    add(`[${page.title} › ${title}](${abs(url)}) · \`WSS ${wss}\`${c.deprecated ? " · deprecated" : ""}\n\n`);
    if (c.description) add(`${c.description}\n\n`);
    if (c.parameters.length) {
      add(`Path parameters:\n\n${capped(c.parameters.map((p) => `- \`${p.name}\`${p.description ? `: ${p.description}` : ""}`))}\n\n`);
    }
    const query = fieldLines(c.query);
    if (query.length) add(`Query parameters:\n\n${capped(query)}\n\n`);
    const headers = fieldLines(c.headers);
    if (headers.length) add(`Headers:\n\n${capped(headers)}\n\n`);
    for (const [i, m] of c.messages.entries()) {
      if (over()) {
        // One socket can carry hundreds of event types: the rest by name only.
        const rest = c.messages.slice(i).map((r) => `${DIRECTION[r.direction]}: ${r.title ?? r.name}`);
        const shown = rest.slice(0, LLMS_NAMES).join(", ");
        const more = rest.length > LLMS_NAMES ? `, and ${rest.length - LLMS_NAMES} more` : "";
        add(`${rest.length} more message${rest.length === 1 ? "" : "s"}, full reference on the page: ${shown}${more}.\n\n`);
        break;
      }
      const name = m.title ?? m.name;
      add(`### ${DIRECTION[m.direction]}: ${name}${m.deprecated ? " (deprecated)" : ""}\n\n`);
      if (m.description ?? m.summary) add(`${m.description ?? m.summary}\n\n`);
      const body = messageBody(m);
      if (!body.text) continue;
      const first = printed.get(body.key);
      if (first) {
        add(`Same ${body.what} as [${first.name} in ${first.title}](${first.link}).\n\n`);
      } else {
        printed.set(body.key, { name, title, link: abs(url) });
        add(body.text);
      }
    }
  }
  if (linkOnly.length) {
    const n = linkOnly.length;
    add(`\n## More channels\n\n${n} more channel${n === 1 ? " is" : "s are"} listed with links only; their full reference is on their pages.\n\n${linkOnly.join("")}`);
  }
  return { index, full };
}
