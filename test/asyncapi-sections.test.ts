import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// lib/ imports resolve via test/setup.mjs, which `npm test` loads first.
import { normalize, placeChannels, type NormalizeOptions } from "../lib/openapi.ts";
import { parseOpenApiTag, tagSlug } from "../lib/openapi-tags.ts";
// The build's planner is plain JS without types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { resourcePages, resourcePlan, specWarnings } = (await import("../scripts/openapi-order.mjs" as string)) as any;
import { channelExtras, isStandIn, readApiSpec, type ChannelExtras } from "../scripts/asyncapi-build.mjs";

// The WebSockets page in the plan: ordered, labelled, sectioned, renamed, merged
// or hidden by the same settings as any resource, identically for the pages
// (normalize) and the build (resourcePlan). Synthetic specs only.

const op = (id: string, tags: string[]) => ({ operationId: id, tags, responses: { 200: { description: "ok" } } });
const spec = {
  openapi: "3.0.0",
  info: { title: "t", version: "1" },
  tags: [{ name: "things" }, { name: "others" }],
  paths: { "/things": { get: op("things", ["things"]) }, "/others": { get: op("others", ["others"]) }, "/zed": { get: op("zed", ["zed"]) } },
  "x-tagGroups": [{ name: "Core", tags: ["things"] }],
};
/** No AsyncAPI document. */
const NONE: ChannelExtras = { pages: [], known: [], labels: {} };
/** As channelExtras() gives them: `pages` already resolved through api.tags. */
const extras = (groups?: unknown[], pages = ["WebSockets"]): ChannelExtras => ({ pages, groups, known: ["WebSockets", "live"], labels: { WebSockets: "WebSockets" } });

/** The plan both sides make: page order, sections, labels and warnings. */
function both(api: Record<string, unknown>, ex: ChannelExtras = extras(), raw: object = spec) {
  const doc = normalize(raw, { ...(api as NormalizeOptions), extras: ex });
  const plan = resourcePlan(raw, api, ex);
  const pages = resourcePages(raw, api, ex);
  const lib = {
    order: doc.tags.map((t) => t.name),
    sections: doc.sections.map((s) => [s.title, s.tags]),
    titles: doc.tags.map((t) => parseOpenApiTag(t.name, doc.tagLabels).displayName),
    slugs: doc.tags.map((t) => tagSlug(t.name)),
    descriptions: doc.tags.map((t) => t.description),
    warnings: doc.warnings,
  };
  const build = {
    order: plan.tags,
    sections: plan.sections.map((s: { title: string; tags: string[] }) => [s.title, s.tags]),
    titles: pages.map((p: { title: string }) => p.title),
    slugs: pages.map((p: { slug: string }) => p.slug),
    descriptions: pages.map((p: { description?: string }) => p.description),
    warnings: plan.warnings,
  };
  assert.deepEqual(build, lib);
  return lib;
}

test("WebSockets comes after the other pages, labelled as written, unless tagOrder pins it", () => {
  // Undeclared "zed" sorts with the undeclared; WebSockets still comes last.
  assert.deepEqual(both({}).order, ["things", "others", "zed", "WebSockets"]);
  assert.equal(both({}).titles.at(-1), "WebSockets");
  // The spec's "Core" section leads; the rest follow tagOrder.
  assert.deepEqual(both({ tagOrder: ["WebSockets", "others"] }).order, ["things", "WebSockets", "others", "zed"]);
  assert.deepEqual(both({ tagOrder: ["WebSockets"], sections: [] }).order, ["WebSockets", "things", "others", "zed"]);
  // Known, so api.tags and tagOrder naming it don't warn.
  assert.deepEqual(both({ tagOrder: ["WebSockets"], tags: { WebSockets: { label: "Realtime" } } }).warnings, []);
});

test("api.tags renames, merges or hides the WebSockets page", () => {
  const renamed = both({ tags: { WebSockets: { label: "Realtime" } } });
  assert.equal(renamed.titles.at(-1), "Realtime");
  assert.equal(renamed.slugs.at(-1), "websockets");
  // Merged into an existing page: no page of its own.
  assert.deepEqual(both({ tags: { WebSockets: { mergeInto: "others" } } }, extras(undefined, ["others"])).order, ["things", "others", "zed"]);
  // Merged into a new name: a page of that name, still last.
  const moved = both({ tags: { WebSockets: { mergeInto: "Live feeds" } } }, extras(undefined, ["Live feeds"]));
  assert.deepEqual([moved.order.at(-1), moved.slugs.at(-1)], ["Live feeds", "live-feeds"]);
  // Hidden: no page.
  assert.deepEqual(both({ tags: { WebSockets: { hidden: true } } }, extras(undefined, [])).order, ["things", "others", "zed"]);
});

test("sections: api.sections places it; the AsyncAPI document's x-tagGroups follow the spec's", () => {
  assert.deepEqual(both({ sections: [{ title: "Live", tags: ["WebSockets", "others"] }] }).sections, [["Live", ["WebSockets", "others"]]]);
  // The spec's groups first; a same-titled AsyncAPI group joins it, a new one follows.
  assert.deepEqual(
    both({}, extras([{ name: "Core", tags: ["WebSockets"] }])).sections,
    [["Core", ["things", "WebSockets"]]],
  );
  assert.deepEqual(
    both({}, extras([{ name: "Realtime", tags: ["WebSockets", "things"] }])).sections,
    // "things" stays in Core, the first group that names it.
    [["Core", ["things"]], ["Realtime", ["WebSockets"]]],
  );
  // api.sections replaces both, an empty list included.
  assert.deepEqual(both({ sections: [] }, extras([{ name: "Realtime", tags: ["WebSockets"] }])).sections, []);
  // Without an AsyncAPI document, nothing changes.
  const plain = normalize(spec, {});
  assert.deepEqual(plain.tags.map((t) => t.name), ["things", "others", "zed"]);
});

test("channelExtras: the page only when a channel has nowhere to go, and the document's groups", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "markline-asyncapi-sections-"));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "api"));
  const write = (doc: object) => fs.writeFileSync(path.join(dir, "api", "asyncapi.json"), JSON.stringify({ asyncapi: "2.6.0", info: { title: "t", version: "1" }, ...doc }));
  write({ channels: { "/things/live": { subscribe: { message: { name: "m" } } } } });
  assert.deepEqual(channelExtras(dir, spec, {}).extras.pages, []);
  write({ "x-tagGroups": [{ name: "Realtime", tags: ["WebSockets"] }], channels: { "/feed": { subscribe: { tags: [{ name: "live" }], message: { name: "m" } } } } });
  const { extras: ex } = channelExtras(dir, spec, {});
  assert.deepEqual(ex.pages, ["WebSockets"]);
  assert.deepEqual(ex.groups, [{ name: "Realtime", tags: ["WebSockets"] }]);
  assert.deepEqual(ex.known, ["WebSockets", "live"]);
  assert.deepEqual(channelExtras(dir, spec, { tags: { WebSockets: { mergeInto: "Realtime" } } }).extras.pages, ["Realtime"]);
  assert.deepEqual(channelExtras(dir, spec, { tags: { WebSockets: { hidden: true } } }).extras.pages, []);
  assert.equal(channelExtras(path.join(dir, "none"), spec, {}).read, null);
});

// Through the real document: channelExtras() for the plan, placeChannels() for the channels.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "markline-asyncapi-place-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
/** A content folder holding one AsyncAPI document with a channel that joins no resource. */
function homeless(): string {
  const dir = path.join(tmp, String(n++));
  fs.mkdirSync(path.join(dir, "api"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "api", "asyncapi.json"),
    JSON.stringify({ asyncapi: "2.6.0", info: { title: "t", version: "1" }, channels: { "/firehose": { subscribe: { message: { name: "all" } } } } }),
  );
  return dir;
}
/** Pages and build agree on the plan; returns the page order and which page holds the channel. */
function place(raw: object, api: Record<string, unknown>) {
  const placement = channelExtras(homeless(), raw, api);
  const ex = placement.extras;
  const lib = both(api, ex, raw);
  const doc = normalize(raw, { ...(api as NormalizeOptions), extras: ex });
  placeChannels(doc, placement);
  return { ...lib, home: doc.tags.filter((t) => t.channels?.some((c) => c.id === "/firehose")).map((t) => t.name) };
}
const undeclared = {
  openapi: "3.0.0",
  info: { title: "t", version: "1" },
  tags: [{ name: "things" }],
  paths: { "/things": { get: op("things", ["things"]) }, "/alpha": { get: op("alpha", ["alpha"]) }, "/zed": { get: op("zed", ["zed"]) } },
};

test("mergeInto a page the spec already has: the channels join it there, and nothing moves", () => {
  const r = place(undeclared, { tags: { WebSockets: { mergeInto: "alpha" } } });
  assert.deepEqual([r.order, r.home], [["things", "alpha", "zed"], ["alpha"]]);
  assert.deepEqual(r.warnings, []);
});

test("rename, mergeInto a new name, hide: the channels follow api.tags", () => {
  const renamed = place(undeclared, { tags: { WebSockets: { label: "Realtime" } } });
  assert.deepEqual([renamed.order.at(-1), renamed.titles.at(-1), renamed.home], ["WebSockets", "Realtime", ["WebSockets"]]);
  const moved = place(undeclared, { tags: { WebSockets: { mergeInto: "Live feeds" } } });
  assert.deepEqual([moved.order.at(-1), moved.home], ["Live feeds", ["Live feeds"]]);
  const hidden = place(undeclared, { tags: { WebSockets: { hidden: true } } });
  assert.deepEqual([hidden.order, hidden.home], [["things", "alpha", "zed"], []]);
});

test("a spec's own WebSockets page keeps its place and takes the channels", () => {
  // Undeclared, with operations: sorted with the other undeclared pages, not forced last.
  const own = { ...undeclared, paths: { ...undeclared.paths, "/ws": { get: op("ws", ["WebSockets"]) } } };
  const o = place(own, {});
  assert.deepEqual([o.order, o.home], [["things", "alpha", "WebSockets", "zed"], ["WebSockets"]]);
  // Same slug, other spelling: no collision warning about a name the user never wrote.
  const lower = { ...undeclared, paths: { ...undeclared.paths, "/ws": { get: op("ws", ["websockets"]) } } };
  const r = place(lower, {});
  assert.deepEqual([r.order, r.home, r.warnings], [["things", "alpha", "websockets", "zed"], ["websockets"], []]);
  // Declared without operations: where the spec declares it, with its x-displayName.
  const declared = { ...undeclared, tags: [{ name: "WebSockets", "x-displayName": "Live" }, { name: "things" }] };
  const d = place(declared, {});
  assert.deepEqual([d.order, d.titles[0], d.home], [["WebSockets", "things", "alpha", "zed"], "Live", ["WebSockets"]]);
});

test("the build's warnings know the WebSockets page, for the default spec and each version", () => {
  const cfg = { versions: [{ id: "v2" }, { id: "v1" }], api: { tags: { WebSockets: { label: "Realtime" } }, tagOrder: ["WebSockets"] } };
  const read = () => undeclared;
  const dirs: Record<string, string> = { default: homeless(), v1: homeless() };
  const extrasOf = (id: string | undefined, s: object) => channelExtras(dirs[id ?? "default"], s, cfg.api).extras;
  assert.deepEqual(specWarnings(undeclared, cfg, read, extrasOf), []);
  // Without what the AsyncAPI document adds, both would warn about an unknown tag.
  const bare = specWarnings(undeclared, cfg, read);
  assert.equal(bare.filter((w: string) => /"WebSockets" matches no tag/.test(w)).length, 4, bare.join("\n"));
});

test("mergeInto a page by another spelling joins it, and says so rather than 'creates a new page'", () => {
  const r = place(undeclared, { tags: { WebSockets: { mergeInto: "Alpha" } } });
  assert.deepEqual([r.order, r.home], [["things", "alpha", "zed"], ["alpha"]]);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /"WebSockets" merges into "Alpha", which has the same URL as "alpha", so it joins that page/);
  assert.doesNotMatch(r.warnings[0], /creates a new page/);
});

test("a label on WebSockets that can't reach the spec's own websockets page is reported", () => {
  const lower = { ...undeclared, paths: { ...undeclared.paths, "/ws": { get: op("ws", ["websockets"]) } } };
  const r = place(lower, { tags: { WebSockets: { label: "Realtime" } } });
  assert.deepEqual(r.home, ["websockets"]);
  assert.deepEqual(r.warnings, [
    `[markline] api.tags: "WebSockets" has a label, but the WebSocket channels are on the spec's "websockets" page, which it doesn't rename. Put the label on "websockets".`,
  ]);
  // On the page itself, the label works and nothing is said.
  const ok = place(lower, { tags: { websockets: { label: "Realtime" } } });
  assert.deepEqual([ok.titles[ok.order.indexOf("websockets")], ok.warnings], ["Realtime", []]);
});

test("a mergeInto target that's a new page, not a same-URL one, still says 'creates a new page'", () => {
  const spec2 = {
    openapi: "3.0.0",
    info: { title: "t", version: "1" },
    tags: [{ name: "Users" }, { name: "Billing" }],
    paths: { "/a": { get: op("a", ["Admin"]) }, "/u": { get: op("u", ["Users"]) }, "/b": { get: op("b", ["Billing"]) } },
  };
  for (const tags of [{ Admin: { mergeInto: "users" }, Users: { hidden: true } }, { Admin: { mergeInto: "users" }, Users: { mergeInto: "Billing" } }]) {
    const r = both({ tags }, NONE, spec2);
    assert.ok(r.order.includes("users"), r.order.join());
    assert.ok(r.warnings.some((w) => /"Admin" merges into "users", which isn't a tag in the spec, so it creates a new page\. Did you mean "Users"\?/.test(w)), r.warnings.join("\n"));
    assert.ok(!r.warnings.some((w) => /joins that page/.test(w)), r.warnings.join("\n"));
  }
});

test("a spec's own WebSockets tag with a label: renamed, and nothing said", () => {
  const own = { ...undeclared, paths: { ...undeclared.paths, "/ws": { get: op("ws", ["WebSockets"]) } } };
  const r = place(own, { tags: { WebSockets: { label: "Realtime" } } });
  assert.deepEqual([r.titles[r.order.indexOf("WebSockets")], r.home, r.warnings], ["Realtime", ["WebSockets"], []]);
});

test("a mergeInto that only respells a tag is reported once, not again as a URL collision", () => {
  const spec3 = {
    openapi: "3.0.0",
    info: { title: "t", version: "1" },
    tags: [{ name: "voices" }],
    paths: { "/v": { get: op("v", ["voices"]) }, "/b": { get: op("b", ["billing"]) } },
  };
  const r = both({ tags: { billing: { mergeInto: "Voices" } } }, NONE, spec3);
  assert.deepEqual(r.order, ["voices"]);
  assert.equal(r.warnings.length, 1, r.warnings.join("\n"));
  assert.match(r.warnings[0], /"billing" merges into "Voices", which has the same URL as "voices", so it joins that page/);
  // Two spec tags that collide on their own are still reported.
  const spec4 = { ...spec3, paths: { ...spec3.paths, "/V": { get: op("V", ["Voices"]) } } };
  assert.ok(both({}, NONE, spec4).warnings.some((w) => /share the URL \/api-reference\/voices/.test(w)));
});

test("a version with only an AsyncAPI document doesn't repeat the api.tags, tagOrder and section checks", () => {
  const cfg = {
    versions: [{ id: "v2" }, { id: "v1" }],
    api: { tags: { nosuch: { label: "N" } }, tagOrder: ["nothere"], sections: [{ title: "S", tags: ["absent"] }] },
  };
  // homeless() folders hold an AsyncAPI document and no openapi.json.
  const dirs: Record<string, string> = { default: homeless(), v1: homeless() };
  const read = (id: string) => readApiSpec(dirs[id], cfg.api);
  const extrasOf = (id: string | undefined, s: object) => channelExtras(dirs[id ?? "default"], s, cfg.api).extras;
  const warnings: string[] = specWarnings(undeclared, cfg, read, extrasOf, isStandIn);
  // Said for the default version's spec, not again for v1, which has no spec.
  assert.equal(warnings.filter((w) => /"nosuch" matches no tag/.test(w)).length, 1, warnings.join("\n"));
  assert.equal(warnings.filter((w) => /"nothere" matches no tag/.test(w)).length, 1);
  assert.equal(warnings.filter((w) => /"absent" in "S" matches no tag/.test(w)).length, 1);
  assert.ok(!warnings.some((w) => w.includes("(version v1)")), warnings.join("\n"));
  // The pages agree: loadOpenApi() normalizes such a version with configChecks off.
  const stand = readApiSpec(dirs.v1, cfg.api) as object;
  const doc = normalize(stand, { ...(cfg.api as NormalizeOptions), extras: extrasOf("v1", stand), configChecks: false });
  assert.deepEqual(doc.warnings, []);
  assert.deepEqual(doc.tags.map((t) => t.name), ["WebSockets"]);
});

test("a site whose only reference is AsyncAPI still gets its typos reported", () => {
  const dir = path.join(tmp, "typos");
  fs.mkdirSync(path.join(dir, "api"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "api", "asyncapi.json"),
    JSON.stringify({ asyncapi: "2.6.0", info: { title: "t", version: "1" }, channels: { "/chat": { subscribe: { tags: [{ name: "Chat" }], message: { name: "m" } } } } }),
  );
  const api = { tags: { Chatt: { label: "C" }, WebSocket: { label: "W" }, Realtime: { mergeInto: "WebSockest" } }, tagOrder: ["Chatt"] };
  const stand = readApiSpec(dir, api) as object;
  const { extras: ex } = channelExtras(dir, stand, api);
  // The build, for the default version (a stand-in): the checks run.
  const built: string[] = specWarnings(stand, { api }, () => null, () => ex, isStandIn);
  // The pages, as loadOpenApi() normalizes the default version: the checks run there too.
  const page = normalize(stand, { ...(api as NormalizeOptions), extras: ex }).warnings;
  for (const warnings of [built, page]) {
    const all = warnings.join("\n");
    assert.match(all, /"Chatt" matches no tag/);
    assert.match(all, /"WebSocket" matches no tag/);
    assert.match(all, /tagOrder: "Chatt" matches no tag/);
    assert.match(all, /"Realtime" merges into "WebSockest", which isn't a tag in the spec, so it creates a new page\. Did you mean "WebSockets"\?/);
  }
  assert.deepEqual(built, page);
});

test("spec tags that collide are still reported when a mergeInto respells one of them", () => {
  const base = { openapi: "3.0.0", info: { title: "t", version: "1" }, tags: [{ name: "voices" }] };
  for (const other of ["Voices", "VOICES"]) {
    const s3 = { ...base, paths: { "/v": { get: op("v", ["voices"]) }, "/V": { get: op("V", [other]) }, "/b": { get: op("b", ["billing"]) } } };
    const r = both({ tags: { billing: { mergeInto: "Voices" } } }, NONE, s3);
    assert.ok(r.warnings.some((w) => /share the URL \/api-reference\/voices/.test(w)), `${other}: ${r.warnings.join("\n")}`);
  }
});

// ── Pages for the tags an AsyncAPI document declares ──────────────────────────

const speechSpec = {
  openapi: "3.0.0",
  info: { title: "t", version: "1" },
  tags: [{ name: "speech" }, { name: "other" }],
  paths: { "/v1/speech/{id}": { get: op("speech", ["speech"]) }, "/v1/other": { get: op("other", ["other"]) } },
};
/** A content folder with this AsyncAPI document (2.x tags; `v3` moves them to info.tags). */
function declaring(tags: unknown[], channels: Record<string, unknown>, extra: Record<string, unknown> = {}, v3 = false): string {
  const dir = path.join(tmp, String(n++));
  fs.mkdirSync(path.join(dir, "api"), { recursive: true });
  const doc = v3
    ? { asyncapi: "3.0.0", info: { title: "t", version: "1", tags }, channels, ...extra }
    : { asyncapi: "2.6.0", info: { title: "t", version: "1" }, tags, channels, ...extra };
  fs.writeFileSync(path.join(dir, "api", "asyncapi.json"), JSON.stringify(doc));
  return dir;
}
/** Pages and build agree; returns the plan and where each channel landed. */
function declaredPlace(dir: string, api: Record<string, unknown> = {}) {
  const placement = channelExtras(dir, speechSpec, api);
  const lib = both(api, placement.extras, speechSpec);
  const doc = normalize(speechSpec, { ...(api as NormalizeOptions), extras: placement.extras });
  placeChannels(doc, placement);
  const where = Object.fromEntries(doc.tags.flatMap((t) => (t.channels ?? []).map((c) => [c.id, t.name])));
  return { ...lib, where };
}
const sub = (tags?: string[]) => ({ subscribe: { ...(tags ? { tags: tags.map((name) => ({ name })) } : {}), message: { name: "m" } } });
const TAGS = [
  { name: "Realtime", description: "Live **streams**.", "x-displayName": "Real time" },
  { name: "Unused", description: "No channels use it." },
  { name: "Secret", "x-internal": true },
  { name: "Speech", description: "Not a new page: the spec has speech." },
];
const CHANNELS = {
  // A declared tag beats the path, which would put it on speech.
  "/v1/speech/{id}/live": sub(["Realtime"]),
  // No tag: the path decides, as before.
  "/v1/speech/{id}/stream": sub(),
  // Its only tag is hidden: hidden with it.
  "/feed": sub(["Secret"]),
  // Declared as "Speech", the spec's "speech" page by its URL.
  "/x": sub(["Speech"]),
  // An undeclared tag: as before, path or WebSockets.
  "/y": sub(["loose"]),
};

test("a declared tag with channels gets a page: after the spec's, before WebSockets, with its label and description", () => {
  const r = declaredPlace(declaring(TAGS, CHANNELS));
  assert.deepEqual(r.order, ["speech", "other", "Realtime", "WebSockets"]);
  assert.deepEqual(r.titles, ["Speech", "Other", "Real time", "WebSockets"]);
  assert.equal(r.descriptions[2], "Live **streams**.");
  assert.deepEqual(r.where, {
    "/v1/speech/{id}/live": "Realtime",
    "/v1/speech/{id}/stream": "speech",
    "/x": "speech",
    "/y": "WebSockets",
  });
  // Declared but unused, or hidden: no page, and naming them isn't a mistake.
  assert.deepEqual(r.warnings, []);
  const named = declaredPlace(declaring(TAGS, CHANNELS), { tags: { Unused: { label: "U" }, Secret: { label: "S" } } });
  assert.deepEqual(named.warnings, []);
  // tagOrder naming it says it has nothing to order, as for an OpenAPI tag without operations.
  const ordered = declaredPlace(declaring(TAGS, CHANNELS), { tagOrder: ["Unused"] });
  assert.deepEqual(ordered.warnings, ['[markline] api.tagOrder: "Unused" matches no tag with operations, so it has no effect. Check the spelling.']);
});

test("api.tags, tagOrder, sections and the document's groups arrange declared-tag pages like any page", () => {
  const dir = declaring(TAGS, CHANNELS);
  const renamed = declaredPlace(dir, { tags: { Realtime: { label: "Live", description: "Ours." } } });
  assert.deepEqual([renamed.titles[2], renamed.descriptions[2]], ["Live", "Ours."]);
  const merged = declaredPlace(dir, { tags: { Realtime: { mergeInto: "other" } } });
  assert.deepEqual([merged.order, merged.where["/v1/speech/{id}/live"]], [["speech", "other", "WebSockets"], "other"]);
  const hidden = declaredPlace(dir, { tags: { Realtime: { hidden: true } } });
  assert.deepEqual([hidden.order.includes("Realtime"), hidden.where["/v1/speech/{id}/live"]], [false, undefined]);
  assert.deepEqual(declaredPlace(dir, { tagOrder: ["Realtime"] }).order, ["Realtime", "speech", "other", "WebSockets"]);
  assert.deepEqual(declaredPlace(dir, { sections: [{ title: "Live", tags: ["Realtime"] }] }).sections, [["Live", ["Realtime"]]]);
  const grouped = declaredPlace(declaring(TAGS, CHANNELS, { "x-tagGroups": [{ name: "Streaming", tags: ["Realtime", "WebSockets"] }] }));
  assert.deepEqual(grouped.sections, [["Streaming", ["Realtime", "WebSockets"]]]);
});

test("3.0 declares tags in info.tags; nested names nest; no channels, no page", () => {
  const v3 = declaredPlace(
    declaring([{ name: "live/tts", description: "TTS." }, { name: "Empty" }], { tts: { address: "/live/tts", tags: [{ name: "live/tts" }] } }, {}, true),
  );
  assert.deepEqual(v3.order, ["speech", "other", "live/tts"]);
  assert.deepEqual(v3.where, { tts: "live/tts" });
  assert.equal(v3.descriptions[2], "TTS.");
  // A document that declares tags no channel uses changes nothing.
  const none = declaredPlace(declaring([{ name: "Realtime" }], {}));
  assert.deepEqual(none.order, ["speech", "other"]);
});

test("a declared tag merged into another doesn't title it; mergeInto a new name is titled by that name", () => {
  const tags = [
    { name: "A", "x-displayName": "AX", description: "AD" },
    { name: "B", "x-displayName": "BX", description: "BD" },
  ];
  const ch = { "/a": sub(["A"]), "/b": sub(["B"]) };
  const merged = declaredPlace(declaring(tags, ch), { tags: { A: { mergeInto: "B" } } });
  assert.deepEqual([merged.order, merged.titles[2], merged.descriptions[2]], [["speech", "other", "B"], "BX", "BD"]);
  assert.deepEqual(merged.where, { "/a": "B", "/b": "B" });
  // A tag that's merged in only lends its description when the page has none.
  const plainB = declaredPlace(declaring([tags[0], { name: "B" }], ch), { tags: { A: { mergeInto: "B" } } });
  assert.deepEqual([plainB.titles[2], plainB.descriptions[2]], ["B", "AD"]);
  const renamed = declaredPlace(declaring([tags[0]], { "/a": sub(["A"]) }), { tags: { A: { mergeInto: "Streams" } } });
  assert.deepEqual([renamed.order[2], renamed.titles[2], renamed.descriptions[2]], ["Streams", "Streams", "AD"]);
});

test("two declared tags with one URL are one page, the first's, and both their channels are on it", () => {
  const r = declaredPlace(declaring([{ name: "Real time" }, { name: "real-time" }], { "/one": sub(["Real time"]), "/two": sub(["real-time"]) }));
  assert.deepEqual(r.order, ["speech", "other", "Real time"]);
  assert.deepEqual(r.where, { "/one": "Real time", "/two": "Real time" });
  assert.deepEqual(r.warnings, []);
});

test("a declared tag is matched by its URL with accents dropped, as tagSlug drops them", () => {
  // "Spéech" is the spec's "speech" page, and "Résumé" and "Resume" are one page.
  const r = declaredPlace(
    declaring([{ name: "Spéech" }, { name: "Résumé" }, { name: "Resume" }], { "/x": sub(["Spéech"]), "/one": sub(["Résumé"]), "/two": sub(["Resume"]) }),
  );
  assert.deepEqual(r.order, ["speech", "other", "Résumé"]);
  assert.deepEqual(r.slugs, ["speech", "other", "resume"]);
  assert.deepEqual(r.where, { "/x": "speech", "/one": "Résumé", "/two": "Résumé" });
});

test("declared-tag pages keep the document's order; a name declared twice is the first declaration, hidden flag and all", () => {
  const order = declaredPlace(declaring([{ name: "Zeta" }, { name: "Alpha" }, { name: "Mid" }], { "/a": sub(["Alpha"]), "/m": sub(["Mid"]), "/z": sub(["Zeta"]) }));
  assert.deepEqual(order.order, ["speech", "other", "Zeta", "Alpha", "Mid"]);
  const dupe = declaredPlace(declaring([{ name: "Live", description: "First." }, { name: "Live", description: "Second.", "x-internal": true }], { "/l": sub(["Live"]) }));
  assert.deepEqual([dupe.order[2], dupe.descriptions[2], dupe.where["/l"]], ["Live", "First.", "Live"]);
  const dupeHidden = declaredPlace(declaring([{ name: "Live", "x-internal": true }, { name: "Live" }], { "/l": sub(["Live"]) }));
  assert.deepEqual([dupeHidden.order, dupeHidden.where["/l"]], [["speech", "other"], undefined]);
});

test("a declared WebSockets tag titles the WebSockets page; tags written as $ref name their page", () => {
  const ws = declaredPlace(declaring([{ name: "WebSockets", "x-displayName": "Sockets", description: "All of them." }], { "/w": sub(["WebSockets"]) }));
  assert.deepEqual([ws.order, ws.titles[2], ws.descriptions[2]], [["speech", "other", "WebSockets"], "Sockets", "All of them."]);
  // 3.0, the components/tags pattern: declared and used by $ref.
  const v3ref = declaredPlace(
    declaring(
      [{ $ref: "#/components/tags/Live" }],
      { live: { address: "/live", tags: [{ $ref: "#/components/tags/Live" }] } },
      { components: { tags: { Live: { name: "Live", description: "Live, by reference." } } } },
      true,
    ),
  );
  assert.deepEqual([v3ref.order, v3ref.where, v3ref.descriptions[2]], [["speech", "other", "Live"], { live: "Live" }, "Live, by reference."]);
});

test("placeChannels puts a channel's hidden fields out of its page", () => {
  const dir = declaring(
    [],
    { "/v1/speech/{id}/f": { subscribe: { message: { name: "m", payload: { type: "object", properties: { shown: { type: "string" }, secret: { type: "string", "x-internal": true } } } } } } },
  );
  const placement = channelExtras(dir, speechSpec, {});
  const doc = normalize(speechSpec, { extras: placement.extras });
  placeChannels(doc, placement);
  const payload = doc.tags.find((t) => t.name === "speech")!.channels![0].messages[0].payload!;
  assert.deepEqual(Object.keys(payload.properties ?? {}), ["shown"]);
  // What channelExtras read still has it: hiding fields is the page's step.
  assert.ok(placement.read!.channels[0].messages[0].payload!.properties!.secret);
});
