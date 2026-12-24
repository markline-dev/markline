import type { JSONSchema, OpenAPIDoc, OpenAPIEvent, OpenAPIOperation, OpenAPIParameter, OpenAPITag } from "./openapi";
import { eventAnchor, hasApiReference, resolveSchema, sampleFromSchema } from "./openapi";
import { allResponses, codeSamples, colorizeJson, successResponse, type CodeRail } from "./openapi-codegen";
import { buildPlaygroundSpec } from "./playground-spec";
import { mdToHtml } from "./md-desc";
import { hoistEndpoints } from "./apiref-payload";
import { pageAnchors } from "@/scripts/apiref-anchors.mjs";
import { joinUrl, type AsyncChannel } from "./asyncapi";
import type { PlaygroundSpec } from "@/components/docs/api/playground";
import { loadConfig, playgroundMode } from "./config";
import { tagSlug, parseOpenApiTag, buildTagTree, segmentDisplayName, type TagTreeNode } from "./openapi-tags";
import { normalizeField, paramField, schemaFields, type FieldView } from "./openapi-schema";

// Re-export so existing imports (`@/lib/apiref-view`) keep resolving tagSlug.
export { tagSlug, parseOpenApiTag, segmentDisplayName } from "./openapi-tags";

/**
 * Builds the serializable view-model consumed by the API reference
 * client component (components/docs/api/reference/markline-apiref.tsx). Pure
 * data — no JSX — so it can cross the server→client boundary. The per-resource
 * MDX summary is rendered separately (in the route) and passed as a node.
 */

/** A field row: type with null stripped (`nullable` says so), nested
 *  `children` for objects and `variants` for unions of objects. */
export type AttrView = FieldView;

export type ParamGroup = { title: string; attrs: AttrView[] };

/** A message on a WebSocket channel: which way it goes, and what it carries. */
export type ChannelMessageView = {
  name: string;
  direction: "send" | "receive" | "unspecified";
  /** The description as sanitised HTML, the way a lead is, and its markdown. */
  description?: string;
  descriptionMd?: string;
  deprecated?: boolean;
  /** One line of the example, for the collapsed row. */
  preview: string;
  /** The whole example, colourised. */
  html: string;
  attrs: AttrView[];
};

/** A WebSocket channel's section on its resource page. */
export type ChannelView = {
  id: string;
  title: string;
  address: string;
  /** The URL a client connects to: the first server, then the address. */
  url: string;
  deprecated?: boolean;
  /** Rendered from markdown to sanitized HTML. */
  lead?: string;
  leadMd?: string;
  /** Path parameters, query parameters and headers of the handshake. */
  groups: ParamGroup[];
  messages: ChannelMessageView[];
};

/** A single documented response, for the status-code switcher on a code card. */
export type ResponseView = { status: string; label: string; tone: "g" | "r"; html: string };

export type EndpointView = {
  id: string;
  opId: string;
  summary: string;
  method: string;
  verb: string;
  path: string;
  baseUrl: string;
  deprecated?: boolean;
  /** Streams its reply (STREAM badge). */
  streaming?: boolean;
  /** Operation description, rendered from markdown to sanitized HTML. */
  lead?: string;
  /** Raw operation description markdown, kept for the Markdown copy actions. */
  leadMd?: string;
  groups: ParamGroup[];
  /** Write/path endpoints get the interactive explorer; reads get code cards. */
  explorer: boolean;
  code: CodeRail;
  /** The success response, used as the live-explorer fallback. */
  response?: { status: string; label: string; html: string };
  /** All documented responses (success + errors) for the status-code switcher. */
  responses: ResponseView[];
  /** First editable field surfaced in the explorer (besides Authorization). */
  field?: { label: string; value: string };
  hasBearer: boolean;
  /** Drives the live proxy explorer (PlaygroundProvider) on write endpoints. */
  playground?: PlaygroundSpec;
  /** Events this endpoint emits — chips that link up to the resource catalog. */
  triggers: { name: string; id: string; tone: "g" | "r" | "n" }[];
};

export type NavOp = { id: string; verb: string | null; name: string; opId: string; evt?: "g" | "r" | "n"; deprecated?: boolean; streaming?: boolean };

/** A routable resource (a leaf tag). When active, `ops` carries its in-page jumps. */
export type NavResource = { kind: "resource"; name: string; slug: string; active: boolean; ops: NavOp[] };
/** A nav-only accordion grouping nested tags (e.g. "Tools"). May itself be a real
 *  tag (then `tag` is set and the header links to its page) when a prefix is also
 *  tagged. `expanded` is true when it contains — or is — the active resource. */
export type NavParent = {
  kind: "group";
  name: string;
  slug: string;
  tag?: string;
  active: boolean;
  expanded: boolean;
  children: NavTreeNode[];
  /** When the group is itself the active tag: its own operations, as on a resource. */
  ops?: NavOp[];
};
export type NavTreeNode = NavResource | NavParent;

/** A sidebar section: its caption (none for pages in no section) and its tree. */
export type NavSection = { title: string | null; nav: NavTreeNode[] };

export type ObjectView = { name: string; attrs: AttrView[]; sampleHtml: string };

export type EventView = {
  id: string;
  name: string;
  summary?: string;
  description?: string;
  guideHref?: string;
  attrs: AttrView[];
  sampleHtml: string;
  /** Status-dot tone derived from the event name (success / failure / neutral). */
  tone: "g" | "r" | "n";
  /** Endpoints in this resource that emit the event (title + section anchor). */
  emittedBy: { title: string; id: string; verb: string }[];
};

export type ResourceView = {
  name: string;
  slug: string;
  /** Parent group display names for the header breadcrumb, e.g. ["Tools"]. */
  crumbs: string[];
  /** The sidebar section the resource is in (x-tagGroups / api.sections), if any. */
  section?: string;
  /** Tag description, rendered from markdown to sanitized HTML. */
  lead?: string;
  /** Raw tag description markdown, kept for the Markdown copy actions. */
  leadMd?: string;
  /** Endpoint-list card rows. */
  endpoints: { title: string; verb: string; path: string; id: string; deprecated?: boolean; streaming?: boolean }[];
  /** Webhook / async events for this resource (`x-events`). */
  events: EventView[];
  object?: ObjectView;
  sections: EndpointView[];
  /** The resource's WebSocket channels, after its operations. */
  channels: ChannelView[];
};

export type SearchEntry = {
  title: string;
  crumbs: string[];
  snippet: string;
  verb?: string;
  href: string;
};

/** A configured version, for the reference's version picker. The first is the default. */
export type VersionEntry = {
  id: string;
  label: string;
  current: boolean;
  /** The first configured version, served without a prefix. */
  default: boolean;
};

/** Resolved event-dot coloring strategy, passed to the client for rendering.
 *  `colors` maps each active-resource event name to a concrete color (palette
 *  mode only) — assigned by position so events on a page never collide. */
export type EventColors = { mode: "status" | "palette" | "none"; palette: string[]; colors: Record<string, string> };

/** Brand palette used when `api.events.dots: "palette"` and no custom palette is
 *  set. Ordered to avoid leading with red/green (which would imply status). */
export const DEFAULT_EVENT_PALETTE = [
  "var(--c-purple)",
  "var(--c-cyan)",
  "var(--c-pink)",
  "var(--c-tan)",
  "var(--c-green)",
  "var(--c-orange)",
  "var(--c-yellow)",
  "var(--c-red)",
];

export type ApiRefView = {
  title: string;
  /** Route base for all api-reference links: "/api-reference" for the default
   *  version, "/api-reference/<id>" for a non-default version. */
  base: string;
  servers: string[];
  nav: NavTreeNode[];
  /** `nav` split under section captions; one uncaptioned section when there are none. */
  navSections: NavSection[];
  resource: ResourceView;
  /** Command-palette index across all resources. */
  search: SearchEntry[];
  /** Every operation, for the Try it endpoint switcher. Sent once per page;
   *  the sections' playground specs leave it out. */
  endpoints: NonNullable<PlaygroundSpec["endpoints"]>;
  /** The configured versions, when there are two or more; else empty and no picker. */
  versions: VersionEntry[];
  /** How to color event status dots (status / palette / none). */
  eventColors: EventColors;
};

const VERB: Record<string, string> = {
  get: "GET",
  post: "POST",
  put: "PUT",
  patch: "PATCH",
  delete: "DEL",
};


/**
 * Each operation's id on its resource's page: its own slug, with
 * repeats numbered and the page's own ids (the resource, its object, its endpoint
 * list and its events) left alone. Everything that links to an operation uses it.
 */
export function operationAnchors(tag: OpenAPITag, doc: Pick<OpenAPIDoc, "webhooks">): Map<OpenAPIOperation | AsyncChannel, string> {
  const slug = tagSlug(tag.name);
  // The page's events, by the one rule the build uses too (pageEvents, set by normalize).
  const events = (tag.events ?? []).map((e) => e.name);
  // Operations, then the resource's WebSocket channels: one set of ids, none repeated.
  const channels = tag.channels ?? [];
  const ids = pageAnchors(slug, tag.operations, channels, events.map(eventAnchor));
  return new Map<OpenAPIOperation | AsyncChannel, string>([
    ...tag.operations.map((op, i) => [op, ids.operations[i]] as const),
    ...channels.map((c, i) => [c, ids.channels[i]] as const),
  ]);
}

export function displayName(s: string): string {
  return s
    .replace(/[-_]/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

function attrsFromSchema(schema: JSONSchema | undefined, root: unknown): AttrView[] {
  return schemaFields(schema ? resolveSchema(schema, root) : undefined);
}

/** A path/query parameter row. */
function paramAttr(p: OpenAPIParameter, root: unknown, required: boolean): AttrView {
  return paramField({ ...p, schema: p.schema ? resolveSchema(p.schema, root) : undefined }, required);
}

/**
 * Heuristic: the resource's canonical object schema — the richest object among
 * its operations' 2xx responses, unwrapping list envelopes ({ data: [obj] }).
 */
function pickObjectSchema(ops: OpenAPIOperation[], root: unknown): JSONSchema | undefined {
  let best: JSONSchema | undefined;
  let bestCount = 0;
  for (const op of ops) {
    for (const r of op.responses) {
      if (!/^2/.test(r.status) || !r.schema) continue;
      let s = resolveSchema(r.schema, root);
      // unwrap list envelopes
      if (s?.type === "array") s = resolveSchema(s.items, root);
      else if (s?.properties?.data) {
        const data = resolveSchema(s.properties.data, root);
        if (data?.type === "array") s = resolveSchema(data.items, root);
        else if (data?.type === "object") s = data;
      }
      const count = s?.properties ? Object.keys(s.properties).length : 0;
      if (count > bestCount) {
        best = s;
        bestCount = count;
      }
    }
  }
  return best;
}

function paramGroups(op: OpenAPIOperation, root: unknown): ParamGroup[] {
  const groups: ParamGroup[] = [];
  if (op.parameters.path.length) {
    groups.push({
      title: "Path parameters",
      attrs: op.parameters.path.map((p) => ({ ...paramAttr(p, root, true), optional: undefined })),
    });
  }
  if (op.requestBody?.schema) {
    const attrs = attrsFromSchema(op.requestBody.schema, root);
    if (attrs.length) groups.push({ title: "Parameters", attrs });
  }
  if (op.parameters.query.length) {
    groups.push({
      title: "Query parameters",
      attrs: op.parameters.query.map((q) => paramAttr(q, root, !!q.required)),
    });
  }
  return groups;
}

/** The handshake's parameters and the messages, ready to render. */
const DIRECTION_ORDER = { send: 0, receive: 1, unspecified: 2 } as const;

export { joinUrl };

function buildChannel(c: AsyncChannel, id: string, root: unknown): ChannelView {
  const groups: ParamGroup[] = [];
  if (c.parameters.length) {
    groups.push({
      title: "Path parameters",
      attrs: c.parameters.map((p) => ({ ...paramField({ name: p.name, description: p.description, schema: p.schema }, true), optional: undefined })),
    });
  }
  const query = attrsFromSchema(c.query, root);
  if (query.length) groups.push({ title: "Query parameters", attrs: query });
  const headers = attrsFromSchema(c.headers, root);
  if (headers.length) groups.push({ title: "Headers", attrs: headers });
  return {
    id,
    title: c.title ?? c.address,
    address: c.address,
    url: joinUrl(c.servers[0] ?? "", c.address),
    deprecated: c.deprecated,
    lead: mdToHtml(c.description),
    leadMd: c.description,
    groups,
    // What the client sends first, then what it receives, each in the document's order.
    messages: [...c.messages].sort((a, b) => DIRECTION_ORDER[a.direction] - DIRECTION_ORDER[b.direction]).map((m) => {
      const sample = m.examples.length ? m.examples[0] : m.payload ? sampleFromSchema(m.payload, root) : null;
      const line = sample === null || sample === undefined ? "" : JSON.stringify(sample);
      return {
        name: m.title ?? m.name,
        direction: m.direction,
        description: mdToHtml(m.description ?? m.summary),
        descriptionMd: m.description ?? m.summary,
        deprecated: m.deprecated,
        preview: line.length > 90 ? `${line.slice(0, 89)}…` : line,
        html: sample === null || sample === undefined ? "" : colorizeJson(sample),
        attrs: attrsFromSchema(m.payload, root),
      };
    }),
  };
}

function buildEndpoint(
  op: OpenAPIOperation,
  doc: OpenAPIDoc,
  root: unknown,
  baseUrl: string,
  langs: ReadonlyArray<"curl" | "node" | "python" | "go">,
  interactive: boolean,
  base: string,
  anchor: string,
): EndpointView {
  const groups = paramGroups(op, root);
  const code = codeSamples(op, doc, root, baseUrl, langs, { sdkNaming: loadConfig().api.sdkNaming });
  const response = successResponse(op, root) ?? undefined;
  const responses = allResponses(op, root);
  const hasBearer = op.security.some((s) => s.scheme.type === "http" && s.scheme.scheme === "bearer");
  // Every operation gets an interactive "Try it" modal (unless the playground is
  // off); `explorer` still flags writes, which historically rendered inline.
  const explorer = op.method !== "get";

  // First editable field for the explorer: a required body prop, else a query/path param.
  let field: EndpointView["field"];
  const bodyAttrs = op.requestBody?.schema ? attrsFromSchema(op.requestBody.schema, root) : [];
  const firstBody = bodyAttrs.find((a) => a.required) ?? bodyAttrs[0];
  if (firstBody) field = { label: `Body · ${firstBody.name}`, value: sampleString(firstBody) };
  else if (op.parameters.path[0]) field = { label: `Path · ${op.parameters.path[0].name}`, value: "" };
  else if (op.parameters.query[0]) field = { label: `Query · ${op.parameters.query[0].name}`, value: "" };

  return {
    id: anchor,
    opId: op.operationId,
    summary: op.summary ?? op.operationId,
    method: op.method,
    verb: VERB[op.method] ?? op.method.toUpperCase(),
    path: op.path,
    baseUrl,
    deprecated: op.deprecated,
    streaming: op.streaming,
    lead: mdToHtml(op.description),
    leadMd: op.description,
    groups,
    explorer,
    code,
    response,
    responses,
    field,
    hasBearer,
    playground: interactive ? buildPlaygroundSpec(op, doc, root, base) : undefined,
    triggers: [...new Map(op.events.map((e) => [e.name, e])).values()].map((e) => ({
      name: e.name,
      id: eventAnchor(e.name),
      tone: eventTone(e.name),
    })),
  };
}

function sampleString(attr: AttrView): string {
  if (attr.enums?.length) return attr.enums[0];
  if (attr.type.startsWith("integer") || attr.type.startsWith("number")) return "100";
  if (attr.type.startsWith("boolean")) return "true";
  return "value";
}

/** Whether a nav subtree contains — or is — the active resource. */
function navContainsActive(n: NavTreeNode): boolean {
  return n.kind === "resource" ? n.active : n.active || n.children.some(navContainsActive);
}

/**
 * The sidebar's sections: a nested tree derived from slash-separated tags. Each
 * leaf tag stays a routable resource; shared prefixes become nav-only accordion
 * groups. The active leaf carries `activeOps`; so does an active group (a prefix
 * that is also a tag) when `groupOps` is set, as the tag page lists a group's
 * own operations in the page instead.
 */
function buildNavSections(doc: OpenAPIDoc, activeTag: OpenAPITag | undefined, activeOps: NavOp[], groupOps = false): NavSection[] {
  const activeSlug = activeTag ? tagSlug(activeTag.name) : "";
  const labels = doc.tagLabels;
  const toNav = (node: TagTreeNode): NavTreeNode => {
    if (node.type === "leaf") {
      const active = !!node.tag && tagSlug(node.tag) === activeSlug;
      return { kind: "resource", name: node.name, slug: node.slug, active, ops: active ? activeOps : [] };
    }
    const children = node.children.map(toNav);
    const selfActive = !!node.tag && tagSlug(node.tag) === activeSlug;
    return {
      kind: "group",
      name: node.name,
      slug: node.slug,
      tag: node.tag,
      active: selfActive,
      expanded: selfActive || children.some(navContainsActive),
      children,
      ...(selfActive && groupOps ? { ops: activeOps } : {}),
    };
  };
  // Each section's pages as their own tree, under its caption; the pages in no
  // section follow, uncaptioned. Without sections it's the one uncaptioned tree.
  const docSections = doc.sections ?? [];
  const inSection = new Set(docSections.flatMap((s) => s.tags));
  return [
    ...docSections.map((s) => ({ title: s.title, nav: buildTagTree(s.tags, labels).map(toNav) })),
    { title: null, nav: buildTagTree(doc.tags.map((t) => t.name).filter((n) => !inSection.has(n)), labels).map(toNav) },
  ].filter((s) => s.nav.length);
}

/**
 * The sidebar alone, for a per-operation page: the tree with `tag`'s operations
 * listed under it (each links to its own page). Builds none of the tag page's
 * views (code samples, playground specs, search entries).
 */
export function buildApiNav(doc: OpenAPIDoc, tag: string): NavSection[] {
  const activeTag = doc.tags.find((t) => tagSlug(t.name) === tagSlug(tag));
  const ops: NavOp[] = (activeTag?.operations ?? []).map((op) => ({
    id: op.operationId,
    verb: VERB[op.method] ?? op.method.toUpperCase(),
    name: op.summary ?? op.operationId,
    opId: op.operationId,
    deprecated: op.deprecated,
    streaming: op.streaming,
  }));
  return buildNavSections(doc, activeTag, ops, true);
}

export function buildApiRefView(doc: OpenAPIDoc, root: unknown, activeSlug?: string, variantId?: string): ApiRefView {
  const activeTag =
    doc.tags.find((t) => tagSlug(t.name) === activeSlug) ?? doc.tags[0];

  // All api-reference links hang off this base: "/api-reference" for the default
  // version, "/api-reference/<id>" for a non-default version.
  const base = variantId ? `/api-reference/${variantId}` : "/api-reference";

  // Base URL for samples/URL bars: explicit config wins, then the spec's first
  // server, then a placeholder. Languages: config, else all four generated.
  const api = loadConfig().api;
  const baseUrl = api.baseUrl ?? doc.servers[0]?.url ?? "https://api.example.com";
  const langs = api.codeSamples ?? ["curl", "node", "python", "go"];
  const interactive = playgroundMode(api) !== "off";

  const labels = doc.tagLabels;
  const activeParsed = activeTag ? parseOpenApiTag(activeTag.name, labels) : undefined;
  // Full event catalog for the active resource (tag events + matching root
  // webhooks, with emittedBy). Shared by the nav jumps and the Events tab.
  const events = buildResourceEvents(activeTag, doc, root);
  // One id per operation on this page; every link to an operation uses it.
  const anchors = activeTag ? operationAnchors(activeTag, doc) : new Map<OpenAPIOperation, string>();
  const activeOps: NavOp[] = activeTag
    ? [
        // No jump to the resource's intro here: its heading above is that jump,
        // so the resource's name isn't listed twice.
        ...activeTag.operations.map((op) => ({
          id: anchors.get(op)!,
          verb: VERB[op.method] ?? op.method.toUpperCase(),
          name: op.summary ?? op.operationId,
          opId: op.operationId,
          deprecated: op.deprecated,
          streaming: op.streaming,
        })),
        ...(activeTag.channels ?? []).map((c) => ({ id: anchors.get(c)!, verb: "WSS", name: c.title ?? c.address, opId: "", deprecated: c.deprecated })),
        ...events.map((ev) => ({ id: ev.id, verb: null, name: ev.name, opId: "", evt: ev.tone })),
      ]
    : [];

  const navSections = buildNavSections(doc, activeTag, activeOps);
  const nav: NavTreeNode[] = navSections.flatMap((s) => s.nav);

  const objSchema = activeTag ? pickObjectSchema(activeTag.operations, root) : undefined;
  const objAttrs = attrsFromSchema(objSchema, root);
  const object: ObjectView | undefined =
    objAttrs.length && objSchema
      ? {
          // A spec-authored label is shown as written, never re-inflected.
          name: `The ${activeTag!.displayName ?? singularDisplay(activeParsed!.leaf)} object`,
          attrs: objAttrs,
          sampleHtml: colorizeJson(objectSample(objSchema, root)),
        }
      : undefined;

  const resource: ResourceView = {
    name: activeParsed ? activeParsed.displayName : "API",
    slug: tagSlug(activeTag?.name ?? ""),
    crumbs: activeParsed?.parentDisplayNames ?? [],
    section: activeTag ? (doc.sections ?? []).find((sec) => sec.tags.includes(activeTag.name))?.title : undefined,
    lead: mdToHtml(activeTag?.description),
    leadMd: activeTag?.description,
    endpoints: [
      ...(activeTag?.operations ?? []).map((op) => ({
        title: op.summary ?? op.operationId,
        verb: VERB[op.method] ?? op.method.toUpperCase(),
        path: op.path,
        id: anchors.get(op)!,
        deprecated: op.deprecated,
        streaming: op.streaming,
      })),
      ...(activeTag?.channels ?? []).map((c) => ({
        title: c.title ?? c.address,
        verb: "WSS",
        path: c.address,
        id: anchors.get(c)!,
        deprecated: c.deprecated,
      })),
    ],
    events,
    object,
    sections: [],
    channels: (activeTag?.channels ?? []).map((c) => buildChannel(c, anchors.get(c)!, root)),
  };
  const hoisted = hoistEndpoints<ApiRefView["endpoints"][number], EndpointView>((activeTag?.operations ?? []).map((op) => buildEndpoint(op, doc, root, baseUrl, langs, interactive, base, anchors.get(op)!)));
  resource.sections = hoisted.sections;

  return {
    title: doc.info.title || "API reference",
    base,
    servers: doc.servers.map((s) => s.url),
    nav,
    navSections,
    resource,
    search: buildSearchIndex(doc, base),
    endpoints: hoisted.endpoints,
    versions: versionEntries(loadConfig().versions, variantId, (id, i) => hasApiReference(i === 0 ? undefined : id)),
    eventColors: ((): EventColors => {
      const mode = api.events?.dots ?? "palette";
      const palette = api.events?.palette?.length ? api.events.palette : DEFAULT_EVENT_PALETTE;
      // Assign by position in the resource's (sorted) event list so adjacent
      // events always differ, then cycle the palette.
      const colors: Record<string, string> = {};
      if (mode === "palette" && palette.length) {
        events.forEach((ev, i) => { colors[ev.name] = palette[i % palette.length]; });
      }
      return { mode, palette, colors };
    })(),
  };
}

/** Full-reference command-palette index (every resource + operation). */
function buildSearchIndex(doc: OpenAPIDoc, base = "/api-reference"): SearchEntry[] {
  const out: SearchEntry[] = [];
  const labels = doc.tagLabels;
  for (const tag of doc.tags) {
    const parsed = parseOpenApiTag(tag.name, labels);
    const slug = parsed.slug;
    const name = parsed.displayName;
    const groupCrumbs = ["API", ...parsed.parentDisplayNames];
    out.push({
      title: name,
      crumbs: groupCrumbs,
      snippet: tag.description || `${name} resource and its endpoints.`,
      href: `${base}/${slug}#${slug}`,
    });
    const anchors = operationAnchors(tag, doc);
    for (const op of tag.operations) {
      out.push({
        title: op.summary ?? op.operationId,
        crumbs: [...groupCrumbs, name],
        snippet: op.description || `${op.method.toUpperCase()} ${op.path}`,
        verb: (VERB[op.method] ?? op.method.toUpperCase()).toLowerCase(),
        href: `${base}/${slug}#${anchors.get(op)}`,
      });
    }
    for (const c of tag.channels ?? []) {
      out.push({
        title: c.title ?? c.address,
        crumbs: [...groupCrumbs, name],
        snippet: c.description || `WebSocket ${c.address}`,
        verb: "wss",
        href: `${base}/${slug}#${anchors.get(c)}`,
      });
    }
    for (const ev of tag.events ?? []) {
      out.push({
        title: ev.name,
        crumbs: [...groupCrumbs, name, "Events"],
        snippet: ev.summary || ev.description || `Webhook event ${ev.name}`,
        href: `${base}/${slug}#${eventAnchor(ev.name)}`,
      });
    }
  }
  return out;
}

/**
 * Status-dot tone for an event, inferred from its name: a terminal-failure word
 * → red, a success/progress word → green, otherwise neutral. Failure is checked
 * first so e.g. `create_failed` reads as red, not green.
 */
export function eventTone(name: string): "g" | "r" | "n" {
  const n = name.toLowerCase();
  if (/(fail|declin|error|cancel|void|terminat|reject|expir|delet|disput|frozen|freeze|revok|suspend|chargeback|charge_back|lock|close|block)/.test(n)) return "r";
  if (/(succeed|success|complet|created|create|activ|approv|link|ready|paid|captur|confirm|deliver|settl|verif|enabl|resolv|publish|deploy)/.test(n)) return "g";
  return "n";
}

function buildEventView(ev: OpenAPIEvent, root: unknown): EventView {
  const schema = ev.payloadSchema ? resolveSchema(ev.payloadSchema, root) : undefined;
  return {
    id: eventAnchor(ev.name),
    name: ev.name,
    summary: ev.summary,
    description: ev.description,
    guideHref: ev.guideHref,
    attrs: attrsFromSchema(schema, root),
    sampleHtml: colorizeJson(objectSample(schema, root)),
    tone: eventTone(ev.name),
    emittedBy: [],
  };
}

/**
 * The resource's full event catalog: the tag's merged `x-events`/`callbacks`
 * and any root `webhooks`/`x-webhooks` tagged for this (all on `tag.events`, by pageEvents)
 * resource, with `emittedBy` back-links derived from each operation's events.
 */
function buildResourceEvents(activeTag: OpenAPITag | undefined, doc: OpenAPIDoc, root: unknown): EventView[] {
  if (!activeTag) return [];

  // The page's events, by the one rule the build uses too (pageEvents, in normalize).
  const merged = new Map<string, OpenAPIEvent>();
  for (const ev of activeTag.events ?? []) merged.set(ev.name, ev);

  // Which operations emit each event (from per-operation events).
  const anchors = operationAnchors(activeTag, doc);
  const emittedBy = new Map<string, { title: string; id: string; verb: string }[]>();
  for (const op of activeTag.operations) {
    for (const ev of op.events) {
      const id = anchors.get(op)!;
      const list = emittedBy.get(ev.name) ?? [];
      if (!list.some((e) => e.id === id)) {
        list.push({ title: op.summary ?? op.operationId, id, verb: VERB[op.method] ?? op.method.toUpperCase() });
      }
      emittedBy.set(ev.name, list);
    }
  }

  return [...merged.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((ev) => ({ ...buildEventView(ev, root), emittedBy: emittedBy.get(ev.name) ?? [] }));
}

/**
 * The version picker's entries: the configured versions that have an API
 * reference (`hasSpec`), labelled from config, with the one this page is in
 * marked. Fewer than two means nothing to pick, so no picker; the spec's own
 * `info.version` isn't a version of the site.
 */
export function versionEntries(
  versions: { id: string; label?: string }[] | undefined,
  variantId?: string,
  hasSpec: (id: string, index: number) => boolean = () => true,
): VersionEntry[] {
  const entries = (versions ?? [])
    .map((v, i) => ({ v, i }))
    .filter(({ v, i }) => hasSpec(v.id, i))
    .map(({ v, i }) => ({ id: v.id, label: v.label || v.id, current: i === 0 ? !variantId : v.id === variantId, default: i === 0 }));
  return entries.length < 2 ? [] : entries;
}

function singularDisplay(tag: string): string {
  const s = tag.replace(/ies$/, "y").replace(/s$/, "");
  return displayName(s);
}

/** Build a representative JSON sample object from the resolved schema. */
function objectSample(schema: JSONSchema | undefined, root: unknown): unknown {
  const resolved = schema ? resolveSchema(schema, root) : undefined;
  if (!resolved?.properties) return {};
  const out: Record<string, unknown> = {};
  for (const [k, s] of Object.entries(resolved.properties)) {
    out[k] = leaf(s);
  }
  return out;
}

function leaf(raw: JSONSchema | undefined): unknown {
  if (!raw) return null;
  const schema = normalizeField(raw).schema;
  if (schema.example !== undefined) return schema.example;
  if (schema.enum?.length) return schema.enum[0];
  if (schema.default !== undefined) return schema.default;
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  switch (type) {
    case "integer":
    case "number":
      return schema.minimum ?? 0;
    case "boolean":
      return false;
    case "array":
      return [];
    case "object":
      return {};
    default:
      if (schema.format === "date-time") return "2026-01-01T00:00:00Z";
      return "string";
  }
}
