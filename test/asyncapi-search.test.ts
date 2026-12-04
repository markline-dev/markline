import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// lib/ imports resolve via test/setup.mjs, which `npm test` loads first.
import { normalize, placeChannels, type NormalizeOptions } from "../lib/openapi.ts";
import { operationAnchors } from "../lib/apiref-view.ts";
import { tagSlug } from "../lib/openapi-tags.ts";
import { channelExtras, channelLlms, channelPages, channelRecords, LLMS_CHANNEL_BUDGET, LLMS_EXAMPLE_LINES, LLMS_FIELDS, LLMS_NAMES } from "../scripts/asyncapi-build.mjs";

// The build's links to WebSocket channels (search records, llms files) land on
// the ids the pages render: the same placement and the same anchor rule.
// Synthetic specs only.

const op = (id: string, summary: string, tags: string[], extra: Record<string, unknown> = {}) => ({ operationId: id, summary, tags, responses: { 200: { description: "ok" } }, ...extra });
const spec = {
  openapi: "3.0.0",
  info: { title: "t", version: "1" },
  tags: [{ name: "speech" }],
  paths: {
    "/v1/speech/{id}": { get: op("getSpeech", "Stream input", ["speech"]), post: op("makeSpeech", "Make speech", ["speech"], { "x-nav-order": 1 }) },
    "/v1/other": { get: op("other", "Other", ["other"]) },
  },
};
const asyncDoc = {
  asyncapi: "2.6.0",
  info: { title: "t", version: "1" },
  servers: { live: { url: "api.acme.test/", protocol: "wss" } },
  channels: {
    // Titled like an operation on its page: numbered after it.
    "/v1/speech/{id}/stream-input": { description: "Text in, **audio** out.", parameters: { id: { description: "Which one." } }, publish: { message: { name: "text", description: "Some text." } }, subscribe: { message: { name: "audio", deprecated: true } } },
    "/v1/speech/{id}/stream-input-2": { "x-title": "Stream input", subscribe: { message: { name: "audio2" } } },
    "/firehose": { subscribe: { message: { name: "all" } } },
    "/firehose2": { "x-title": "Firehose", subscribe: { message: { name: "all2" } } },
    // Tagged for the WebSockets page, though its path matches speech: it joins WebSockets.
    "/v1/speech/{id}/live": { "x-title": "Live", subscribe: { tags: [{ name: "WebSockets" }], message: { name: "live" } } },
    // Titled like an operation on another page ("Other"): not numbered past it.
    "/v1/speech/{id}/other": { "x-title": "Other", subscribe: { message: { name: "o" } } },
  },
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "markline-asyncapi-search-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
fs.mkdirSync(path.join(dir, "api"));
fs.writeFileSync(path.join(dir, "api", "asyncapi.json"), JSON.stringify(asyncDoc));

/** What the page renders: each channel's page slug and id. */
function onPages(api: Record<string, unknown>) {
  const placement = channelExtras(dir, spec, api);
  const doc = normalize(spec, { ...(api as NormalizeOptions), extras: placement.extras });
  placeChannels(doc, placement);
  return doc.tags.flatMap((tag) => {
    const ids = operationAnchors(tag, doc);
    return (tag.channels ?? []).map((c) => [c.id, `/api-reference/${tagSlug(tag.name)}#${ids.get(c)}`]);
  });
}

test("each channel's link is its page and its id there, as the page renders them", () => {
  for (const api of [
    {},
    { tags: { WebSockets: { label: "Realtime" } } },
    { tags: { WebSockets: { mergeInto: "other" } } },
    { tags: { WebSockets: { mergeInto: "Realtime" } } },
    { tagOrder: ["WebSockets"] },
  ]) {
    const built = channelPages(dir, spec, api).map((p) => [p.channel.id, p.url]);
    assert.deepEqual(built, onPages(api), JSON.stringify(api));
  }
  // Numbered past the operation it shares a title with, and past each other.
  assert.deepEqual(
    channelPages(dir, spec, {}).map((p) => p.url),
    [
      "/api-reference/speech#stream-input-1",
      "/api-reference/speech#stream-input-2",
      "/api-reference/speech#other",
      "/api-reference/websockets#live",
      "/api-reference/websockets#firehose",
      "/api-reference/websockets#firehose-1",
    ],
  );
});

test("search records: one per channel, its text, under API reference", () => {
  const records = channelRecords(dir, spec, {}, (s) => s.replace(/\*\*/g, ""));
  assert.equal(records.length, 6);
  assert.deepEqual(records[0], {
    url: "/api-reference/speech#stream-input-1",
    title: "Stream input",
    content: "Stream input Text in, audio out. WSS /v1/speech/{id}/stream-input text Some text. audio",
    meta: "API reference",
  });
});

test("llms: a list of channels for llms.txt, and a section for llms-full.txt with each message's fields and example", () => {
  const { index, full } = channelLlms(dir, spec, {}, (u) => `https://docs.test${u}`);
  assert.match(index, /### WebSocket channels\n\n- \[Stream input\]\(https:\/\/docs\.test\/api-reference\/speech#stream-input-1\): `wss:\/\/api\.acme\.test\/v1\/speech\/\{id\}\/stream-input`/);
  assert.match(full, /# WebSocket channels\n\n## Stream input\n\n\[Speech › Stream input\]\(https:\/\/docs\.test\/api-reference\/speech#stream-input-1\) · `WSS wss:\/\/api\.acme\.test\/v1\/speech\/\{id\}\/stream-input`/);
  assert.match(full, /Path parameters:\n\n- `id`: Which one\./);
  assert.match(full, /### Send: text\n\nSome text\.\n\n/);
  assert.match(full, /### Receive: audio \(deprecated\)\n\n/);
  // No document, nothing.
  assert.deepEqual(channelLlms(path.join(dir, "none"), spec, {}), { index: "", full: "" });
});

test("llms-full: query, headers and fields with type, required and deprecated; a long example cut at a line", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "markline-asyncapi-llms-"));
  after(() => fs.rmSync(d, { recursive: true, force: true }));
  fs.mkdirSync(path.join(d, "api"));
  const big = { items: Array.from({ length: 30 }, (_, i) => ({ id: i })) };
  fs.writeFileSync(
    path.join(d, "api", "asyncapi.json"),
    JSON.stringify({
      asyncapi: "2.6.0",
      info: { title: "t", version: "1" },
      channels: {
        "/v1/speech/{id}/q": {
          bindings: {
            ws: {
              query: { type: "object", required: ["token"], properties: { token: { type: "string", description: "Your key." }, mode: { type: ["string", "null"] } } },
              headers: { type: "object", properties: { "x-trace": { type: "string", deprecated: true } } },
            },
          },
          subscribe: {
            message: {
              name: "m",
              payload: { type: "object", required: ["a"], properties: { a: { type: "integer", description: "The a.\nOn two lines." }, old: { type: "string", deprecated: true } } },
              examples: [{ payload: big }],
            },
          },
        },
      },
    }),
  );
  const { full } = channelLlms(d, spec, {});
  assert.match(full, /Query parameters:\n\n- `token` \(string, required\): Your key\.\n- `mode` \(string \| null\)\n\n/);
  assert.match(full, /Headers:\n\n- `x-trace` \(string, deprecated\)\n\n/);
  assert.match(full, /- `a` \(integer, required\): The a\. On two lines\.\n- `old` \(string, deprecated\)\n\n/);
  const fence = full.match(/```json\n([\s\S]*?)\n```/)![1].split("\n");
  assert.equal(fence.length, LLMS_EXAMPLE_LINES + 1);
  assert.equal(fence[LLMS_EXAMPLE_LINES], "…");
  assert.deepEqual(fence.slice(0, LLMS_EXAMPLE_LINES), JSON.stringify(big, null, 2).split("\n").slice(0, LLMS_EXAMPLE_LINES));
});

test("llms-full prints fields and examples with the pages' hiding: hidden fields and their values never appear", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "markline-asyncapi-llms-hide-"));
  after(() => fs.rmSync(d, { recursive: true, force: true }));
  fs.mkdirSync(path.join(d, "api"));
  fs.writeFileSync(
    path.join(d, "api", "asyncapi.json"),
    JSON.stringify({
      asyncapi: "2.6.0",
      info: { title: "t", version: "1" },
      channels: {
        "/v1/speech/{id}/h": {
          bindings: { ws: { query: { type: "object", properties: { qshown: { type: "string" }, qsecret: { type: "string", "x-internal": true } } } } },
          subscribe: {
            message: {
              name: "m",
              payload: {
                type: "object",
                properties: {
                  shownfield: { type: "string" },
                  secretfield: { type: "string", "x-internal": true },
                  refsecret: { $ref: "#/components/schemas/Shared", "x-internal": true },
                  refshown: { $ref: "#/components/schemas/Shared" },
                },
              },
              examples: [{ payload: { shownfield: "seen", secretfield: "secretvalue", refsecret: { code: "refvalue" }, refshown: { code: "ok" } } }],
            },
          },
        },
      },
      components: { schemas: { Shared: { type: "object", properties: { code: { type: "string" } } } } },
    }),
  );
  const { full } = channelLlms(d, spec, {});
  for (const shown of ["`qshown`", "`shownfield`", "`refshown`", '"shownfield": "seen"', '"refshown"']) assert.ok(full.includes(shown), shown);
  assert.doesNotMatch(full, /qsecret|secretfield|secretvalue|refsecret|refvalue/);
});

test("llms-full: a oneOf kind's own examples are cleaned against that kind; a headers-only example isn't a payload", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "markline-asyncapi-llms-shapes-"));
  after(() => fs.rmSync(d, { recursive: true, force: true }));
  fs.mkdirSync(path.join(d, "api"));
  const secret = { type: "string", "x-internal": true };
  fs.writeFileSync(
    path.join(d, "api", "asyncapi.json"),
    JSON.stringify({
      asyncapi: "2.6.0",
      info: { title: "t", version: "1" },
      channels: {
        "/v1/speech/{id}/kinds": {
          publish: {
            message: {
              name: "kinds",
              payload: {
                oneOf: [
                  // An envelope kind: its example's `payload` is one of its properties, not a message example's.
                  {
                    title: "Env",
                    type: "object",
                    properties: { type: { type: "string" }, payload: { type: "object", properties: { ok: { type: "string" }, envsecret: secret } } },
                    examples: [{ type: "a", payload: { ok: "envshown", envsecret: "envsecretvalue" } }],
                  },
                ],
              },
            },
          },
        },
        "/v1/speech/{id}/hdr": {
          publish: {
            message: {
              name: "hdr",
              headers: { type: "object", properties: { hdrsecret: secret } },
              payload: { type: "object", properties: { ok: { type: "string" } } },
              examples: [{ name: "e", headers: { hdrsecret: "hdrsecretvalue" } }, { payload: { ok: "hdrshown" } }],
            },
          },
        },
        "/v1/speech/{id}/allof": {
          publish: {
            message: {
              name: "allof",
              payload: { allOf: [{ type: "object", properties: { ok: { type: "string" } } }, { type: "object", "x-internal": true, properties: { memberkey: { type: "string" } } }] },
              examples: [{ payload: { ok: "allofshown", memberkey: "membervalue" } }],
            },
          },
        },
      },
    }),
  );
  const { full } = channelLlms(d, spec, {});
  for (const shown of ['"type": "a"', '"ok": "envshown"', '"ok": "hdrshown"', '"ok": "allofshown"']) assert.ok(full.includes(shown), shown);
  assert.doesNotMatch(full, /envsecret|hdrsecret|memberkey|membervalue/);
});

test("llms-full: a custom api.hideExtensions hides what it names; an example of exactly the cap's lines isn't cut", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "markline-asyncapi-llms-ext-"));
  after(() => fs.rmSync(d, { recursive: true, force: true }));
  fs.mkdirSync(path.join(d, "api"));
  // Exactly LLMS_EXAMPLE_LINES lines when pretty-printed: { "items": [ numbers ] } with the braces and brackets.
  const atCap = { items: Array.from({ length: LLMS_EXAMPLE_LINES - 4 }, (_, i) => i) };
  assert.equal(JSON.stringify(atCap, null, 2).split("\n").length, LLMS_EXAMPLE_LINES);
  const pastCap = { items: Array.from({ length: LLMS_EXAMPLE_LINES - 3 }, (_, i) => i) };
  fs.writeFileSync(
    path.join(d, "api", "asyncapi.json"),
    JSON.stringify({
      asyncapi: "2.6.0",
      info: { title: "t", version: "1" },
      channels: {
        "/v1/speech/{id}/a": { publish: { message: { name: "a", payload: { type: "object", properties: { fernfield: { type: "string", "x-fern-ignore": true }, kept: { type: "string" } } }, examples: [{ payload: atCap }] } } },
        "/v1/speech/{id}/b": { publish: { message: { name: "b", examples: [{ payload: pastCap }] } } },
      },
    }),
  );
  // The default list doesn't name x-fern-ignore; a site's own list does.
  assert.match(channelLlms(d, spec, {}).full, /`fernfield`/);
  const { full } = channelLlms(d, spec, { hideExtensions: ["x-fern-ignore"] });
  assert.doesNotMatch(full, /fernfield/);
  assert.match(full, /`kept`/);
  const fences = [...full.matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => m[1].split("\n"));
  assert.deepEqual(fences.map((f) => [f.length, f.at(-1)]), [[LLMS_EXAMPLE_LINES, "}"], [LLMS_EXAMPLE_LINES + 1, "…"]]);
});

test("llms-full: a bare envelope or a payload with a `name` field is a payload, cleaned against the message's schema", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "markline-asyncapi-llms-bare-"));
  after(() => fs.rmSync(d, { recursive: true, force: true }));
  fs.mkdirSync(path.join(d, "api"));
  const secret = { type: "string", "x-internal": true };
  fs.writeFileSync(
    path.join(d, "api", "asyncapi.json"),
    JSON.stringify({
      asyncapi: "2.6.0",
      info: { title: "t", version: "1" },
      channels: {
        "/v1/speech/{id}/benv": {
          publish: {
            message: {
              name: "benv",
              payload: { type: "object", properties: { type: { type: "string" }, payload: { type: "object", properties: { ok: { type: "string" }, benvsecret: secret } } } },
              // Written straight under the message, not as { payload: … }: it's the payload.
              examples: [{ type: "a", payload: { ok: "benvshown", benvsecret: "benvsecretvalue" } }],
            },
          },
        },
        "/v1/speech/{id}/named": {
          publish: {
            message: {
              name: "named",
              payload: { type: "object", properties: { name: { type: "string" }, a: { type: "integer" }, namedsecret: secret } },
              examples: [{ name: "Alice", a: 1, namedsecret: "namedsecretvalue" }],
            },
          },
        },
      },
    }),
  );
  const { full } = channelLlms(d, spec, {});
  for (const shown of ['"ok": "benvshown"', '"name": "Alice"', '"a": 1']) assert.ok(full.includes(shown), shown);
  assert.doesNotMatch(full, /benvsecret|namedsecret/);
});

/* ── llms-full's channel section is bounded ──────────────────────────────────── */

/** A content folder whose AsyncAPI document has these channels, all on the speech page. */
function docWith(channels: Record<string, unknown>) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "markline-asyncapi-llms-bound-"));
  after(() => fs.rmSync(d, { recursive: true, force: true }));
  fs.mkdirSync(path.join(d, "api"));
  fs.writeFileSync(path.join(d, "api", "asyncapi.json"), JSON.stringify({ asyncapi: "2.6.0", info: { title: "t", version: "1" }, channels }));
  return d;
}
const fieldsOf = (n: number, prefix = "f") => ({ type: "object", properties: Object.fromEntries(Array.from({ length: n }, (_, i) => [`${prefix}${i}`, { type: "string" }])) });
const msg = (name: string, payload: unknown, example?: unknown) => ({ publish: { message: { name, payload, ...(example ? { examples: [{ payload: example }] } : {}) } } });

test("llms-full: a message that reads exactly like an earlier one points back at it; any difference prints both", () => {
  const shared = { type: "object", properties: { text: { type: "string", description: "Some text." } } };
  // Past the example cut, so the printed lines match but the examples don't.
  const longA = { items: Array.from({ length: LLMS_EXAMPLE_LINES + 5 }, (_, i) => i) };
  const longB = { items: [...longA.items.slice(0, -1), 999] };
  const d = docWith({
    "/v1/speech/{id}/one": msg("first", shared, { text: "hi" }),
    "/v1/speech/{id}/two": msg("again", shared, { text: "hi" }),
    "/v1/speech/{id}/three": msg("onefieldmore", { ...shared, properties: { ...shared.properties, extra: { type: "string" } } }, { text: "hi" }),
    "/v1/speech/{id}/four": msg("fieldsonly", shared),
    "/v1/speech/{id}/five": msg("fieldsonlytoo", shared),
    "/v1/speech/{id}/six": msg("longa", undefined, longA),
    "/v1/speech/{id}/seven": msg("longb", undefined, longB),
  });
  const { full } = channelLlms(d, spec, {}, (u) => `https://docs.test${u}`);
  const section = (name: string) => full.slice(full.indexOf(`: ${name}\n`), full.indexOf("\n### ", full.indexOf(`: ${name}\n`) + 1) >>> 0);
  assert.match(section("again"), /^: again\n\nSame fields and example as \[first in One\]\(https:\/\/docs\.test\/api-reference\/speech#[^)]+\)\.\n/);
  assert.doesNotMatch(section("again"), /`text`/);
  // One field more: printed in full.
  assert.match(section("onefieldmore"), /`extra`/);
  // No example: only the fields are the same.
  assert.match(section("fieldsonly"), /`text`/);
  assert.match(section("fieldsonlytoo"), /^: fieldsonlytoo\n\nSame fields as \[fieldsonly in Four\]/);
  // Alike up to the cut, different after it: both printed.
  // first, onefieldmore, longa and longb; "again" points back instead.
  assert.equal([...full.matchAll(/```json/g)].length, 4);
  assert.doesNotMatch(full, /Same example as/);
});

test("llms-full: a list shows LLMS_FIELDS items, then says how many more, outside the list", () => {
  const d = docWith({
    "/v1/speech/{id}/at": msg("at", fieldsOf(LLMS_FIELDS, "at")),
    "/v1/speech/{id}/past": msg("past", fieldsOf(LLMS_FIELDS + 1, "past")),
    "/v1/speech/{id}/many": { bindings: { ws: { query: fieldsOf(LLMS_FIELDS + 7, "q") } }, ...msg("many", undefined) },
    [`/v1/speech/{id}/${Array.from({ length: LLMS_FIELDS + 2 }, (_, i) => `{p${i}}`).join("/")}`]: {
      parameters: Object.fromEntries(Array.from({ length: LLMS_FIELDS + 2 }, (_, i) => [`p${i}`, { schema: { type: "string" } }])),
      ...msg("params", undefined),
    },
  });
  const { full } = channelLlms(d, spec, {});
  assert.ok(full.includes(`\`at${LLMS_FIELDS - 1}\``));
  assert.doesNotMatch(full, /more on the page[\s\S]*### Send: past/);
  assert.ok(full.includes(`\`past${LLMS_FIELDS - 1}\` (string)\n\nAnd 1 more on the page.\n\n`));
  assert.ok(!full.includes(`\`past${LLMS_FIELDS}\``));
  assert.ok(full.includes(`\`q${LLMS_FIELDS - 1}\` (string)\n\nAnd 7 more on the page.\n\n`));
  // Path parameters too.
  assert.ok(full.includes(`- \`p${LLMS_FIELDS - 1}\`\n\nAnd 2 more on the page.\n\n`));
  // Never as a list item, where it would read as one more field.
  assert.doesNotMatch(full, /^- .*more on the page/m);
});

test("llms-full: past the budget, the channel that crossed it is the last in full and the rest are links", () => {
  // Each channel unique and about 6 KB, so nothing is deduped and the budget is crossed partway.
  const n = Math.ceil(LLMS_CHANNEL_BUDGET / 6000) + 20;
  const channels: Record<string, unknown> = {};
  for (let i = 0; i < n; i++) {
    const payload = { type: "object", properties: Object.fromEntries(Array.from({ length: LLMS_FIELDS }, (_, j) => [`c${i}f${j}`, { type: "string", description: "x".repeat(150) }])) };
    channels[`/v1/speech/{id}/ch${String(i).padStart(4, "0")}`] = { "x-title": `Ch${String(i).padStart(4, "0")}`, ...msg(`m${i}`, payload) };
  }
  const d = docWith(channels);
  const { index, full } = channelLlms(d, spec, {}, (u) => `https://docs.test${u}`);
  const inFull = [...full.matchAll(/^## (Ch\d+)$/gm)].map((m) => m[1]);
  assert.ok(inFull.length > 1 && inFull.length < n, String(inFull.length));
  // Everything before the last full channel was under budget; with it, over.
  const lastStart = full.indexOf(`\n## ${inFull.at(-1)}\n`);
  assert.ok(Buffer.byteLength(full.slice(0, lastStart)) <= LLMS_CHANNEL_BUDGET);
  const more = full.indexOf("\n## More channels\n");
  assert.ok(Buffer.byteLength(full.slice(0, more)) > LLMS_CHANNEL_BUDGET);
  // The rest: their llms.txt lines, in order, after the note.
  const rest = n - inFull.length;
  assert.ok(full.slice(more).startsWith(`\n## More channels\n\n${rest} more channels are listed with links only; their full reference is on their pages.\n\n`));
  const links = full.slice(more).split("\n").filter((l) => l.startsWith("- ["));
  assert.equal(links.length, rest);
  assert.ok(index.endsWith(links.join("\n") + "\n"));
  // llms.txt still lists every channel.
  assert.equal(index.split("\n").filter((l) => l.startsWith("- [")).length, n);
});

test("llms-full: the section stays near the budget, whether channels share a schema or none do", () => {
  // Shared: hundreds of channels whose messages are kinds of one large schema.
  const big = fieldsOf(80, "shared");
  const kinds = Array.from({ length: 12 }, (_, k) => ({ title: `Kind${k}`, ...big }));
  const shared: Record<string, unknown> = {};
  for (let i = 0; i < 400; i++) shared[`/v1/speech/{id}/s${i}`] = msg(`m${i}`, { oneOf: kinds }, { shared0: "v" });
  // Unique: no two messages alike.
  const unique: Record<string, unknown> = {};
  for (let i = 0; i < 400; i++) unique[`/v1/speech/{id}/u${i}`] = msg(`m${i}`, fieldsOf(60, `u${i}_`), { [`u${i}_0`]: "v".repeat(500) });
  for (const [name, channels] of [["shared", shared], ["unique", unique]] as const) {
    const { full } = channelLlms(docWith(channels), spec, {});
    const bytes = Buffer.byteLength(full);
    // At most the budget, one channel past it, and a line for each channel listed after it.
    assert.ok(bytes < LLMS_CHANNEL_BUDGET + 60_000, `${name}: ${bytes}`);
  }
  // In the shared document the field list is printed once; every other kind points back at it.
  const { full } = channelLlms(docWith(shared), spec, {});
  assert.equal(full.match(/`shared0`/g)?.length, 1);
  const kindsInFull = full.match(/^### /gm)!.length;
  assert.equal(full.match(/^Same fields as \[Kind0 in S0\]/gm)?.length, kindsInFull - 1);
});

test("llms-full: a message that differs from an earlier one only past a cap is printed, not pointed back", () => {
  const base = fieldsOf(LLMS_FIELDS + 1, "f");
  // The 31st field's name differs; or only `required` names it.
  const renamed = { ...base, properties: { ...Object.fromEntries(Object.entries(base.properties).slice(0, LLMS_FIELDS)), other: { type: "string" } } };
  const needed = { ...base, required: [`f${LLMS_FIELDS}`] };
  const d = docWith({
    "/v1/speech/{id}/a": msg("first", base),
    "/v1/speech/{id}/b": msg("renamed", renamed),
    "/v1/speech/{id}/c": msg("needed", needed),
    "/v1/speech/{id}/d": msg("same", base),
  });
  const { full } = channelLlms(d, spec, {});
  assert.equal(full.match(/^Same /gm)?.length, 1);
  assert.match(full, /: same\n\nSame fields as \[first in A\]/);
});

test("llms-full: one channel with hundreds of event types stays within the budget; the rest are listed by name", () => {
  const kinds = Array.from({ length: 400 }, (_, k) => ({
    title: `Kind${k}`,
    ...fieldsOf(LLMS_FIELDS, `k${k}_`),
    examples: [{ items: Array.from({ length: 14 }, (_, i) => `k${k}-${i}`) }],
  }));
  const d = docWith({
    "/v1/speech/{id}/socket": { subscribe: { message: { name: "events", payload: { oneOf: kinds } } } },
    "/v1/speech/{id}/after": msg("after", fieldsOf(3, "after")),
  });
  const { full } = channelLlms(d, spec, {});
  const bytes = Buffer.byteLength(full);
  // The budget, one message past it, and the names of the rest.
  assert.ok(bytes < LLMS_CHANNEL_BUDGET + 15_000, String(bytes));
  const m = full.match(/^(\d+) more messages, full reference on the page: (.*)\.$/m);
  assert.ok(m, "the rest of the channel's messages, by name");
  const printedKinds = full.match(/^### Receive: Kind\d+$/gm)!.length;
  assert.equal(Number(m![1]), 400 - printedKinds);
  const names = m![2].split(", ");
  assert.equal(names[0], `Receive: Kind${printedKinds}`);
  assert.equal(names.length, LLMS_NAMES + 1);
  assert.equal(names.at(-1), `and ${400 - printedKinds - LLMS_NAMES} more`);
  // And the next channel is a link.
  assert.match(full, /## More channels\n\n1 more channel is listed with links only;[^\n]*\n\n- \[After\]/);
});

test("llms-full: the budget counts bytes, not characters", () => {
  // Three bytes a character: a budget in characters would let three times as much through.
  const channels: Record<string, unknown> = {};
  for (let i = 0; i < 120; i++) channels[`/v1/speech/{id}/m${String(i).padStart(3, "0")}`] = { description: "語".repeat(2000), ...msg(`m${i}`, undefined) };
  const { full } = channelLlms(docWith(channels), spec, {});
  const headings = [...full.matchAll(/^## (M\d+)$/gm)];
  const lastStart = full.indexOf(`\n## ${headings.at(-1)![1]}\n`);
  assert.ok(Buffer.byteLength(full.slice(0, lastStart)) <= LLMS_CHANNEL_BUDGET);
  assert.ok(Buffer.byteLength(full.slice(0, full.indexOf("\n## More channels\n"))) > LLMS_CHANNEL_BUDGET);
});

test("llms-full: a section exactly at the budget goes on; one byte over, it stops", () => {
  const d = docWith({
    "/v1/speech/{id}/one": msg("one", fieldsOf(3, "one")),
    "/v1/speech/{id}/two": msg("two", fieldsOf(3, "two")),
  });
  const whole = channelLlms(d, spec, {}).full;
  // The bytes before channel Two's heading.
  const at = Buffer.byteLength(whole.slice(0, whole.indexOf("\n## Two\n")));
  assert.match(channelLlms(d, spec, {}, undefined, { budget: at }).full, /^## Two$/m);
  const under = channelLlms(d, spec, {}, undefined, { budget: at - 1 }).full;
  assert.doesNotMatch(under, /^## Two$/m);
  assert.match(under, /## More channels\n\n1 more channel is listed/);
});
