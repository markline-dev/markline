import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stringify } from "yaml";
// lib/ imports resolve via test/setup.mjs, which `npm test` loads first.
import { openApiFile, openApiWarnings, readOpenApiFile } from "../scripts/openapi-read.mjs";
import { asyncApiReport, channelExtras, channelLlms, isStandIn, readApiSpec } from "../scripts/asyncapi-build.mjs";
import { readProxySettings } from "../scripts/proxy-settings.mjs";
const { apiSearchRecords, specWarnings } = (await import("../scripts/openapi-order.mjs" as string)) as any;

// OpenAPI specs written in YAML: read as their JSON twins, safely, and found as
// api/openapi.json, .yaml or .yml, the same everywhere a spec is read.

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "markline-openapi-yaml-")));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const write = (dir: string, files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
};
let n = 0;
const folder = (files: Record<string, string>) => write(path.join(root, String(n++)), files);

const spec = (tag = "voices", origin = "https://api.acme.test") => ({
  openapi: "3.1.0",
  info: { title: "t", version: "1.0" },
  servers: [{ url: origin }],
  tags: [{ name: tag, description: "Desc." }],
  paths: {
    [`/v1/${tag}/{id}`]: {
      parameters: [{ $ref: "#/components/parameters/Id" }],
      get: {
        operationId: `get_${tag}`,
        tags: [tag],
        parameters: [{ name: "secret", in: "query", "x-internal": true, schema: { type: "string" } }],
        responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/Voice" } } } }, "404": { description: "None" } },
      },
    },
  },
  components: {
    parameters: { Id: { name: "id", in: "path", required: true, schema: { type: "string", example: "0123" } } },
    schemas: { Voice: { type: "object", properties: { on: { type: "string", enum: ["yes", "no"] }, made: { type: "string", example: "2024-01-01" }, parent: { $ref: "#/components/schemas/Voice" } } } },
  },
});
const asyncDoc = JSON.stringify({ asyncapi: "2.6.0", info: { title: "t", version: "1" }, channels: { "/live": { subscribe: { message: { name: "m" } } } } });
const BROKEN = "openapi: 3.1.0\npaths: {}\npaths: {}\n";

test("a YAML spec is read exactly as its JSON twin, with unquoted status codes", () => {
  const json = readApiSpec(folder({ "api/openapi.json": JSON.stringify(spec()) }), {});
  assert.deepEqual(json, spec());
  for (const ext of ["yaml", "yml"]) assert.deepEqual(readApiSpec(folder({ [`api/openapi.${ext}`]: stringify(spec()) }), {}), json);
  const read = readOpenApiFile(folder({ "api/openapi.yaml": "paths:\n  /x:\n    get:\n      responses:\n        404: { description: No }\n        200: { description: yes }\n" }));
  assert.deepEqual(Object.entries(read!.spec.paths["/x"].get.responses), [["200", { description: "yes" }], ["404", { description: "No" }]]);
});

test("openapi.json is read first, then .yaml, then .yml, and the ignored ones are named", () => {
  const files = { "api/openapi.yaml": stringify(spec("second")), "api/openapi.yml": stringify(spec("third")) };
  const two = folder(files);
  assert.equal(openApiFile(two), path.join(two, "api", "openapi.yaml"));
  assert.deepEqual(openApiWarnings(two), ["[markline] api/openapi.yaml and api/openapi.yml both exist; openapi.yaml is read and openapi.yml is ignored."]);
  const three = folder({ ...files, "api/openapi.json": JSON.stringify(spec("first")) });
  assert.deepEqual((readApiSpec(three, {}) as any).tags[0].name, "first");
  assert.equal(openApiWarnings(three).length, 2);
  assert.deepEqual(openApiWarnings(folder({ "api/openapi.json": "{}" })), []);
  const none = folder({ "markline.json": "{}" });
  assert.deepEqual([openApiWarnings(none), readOpenApiFile(none), readApiSpec(none, {})], [[], null, null]);
  assert.equal(openApiFile(none), path.join(none, "api", "openapi.json"));
});

test("a YAML spec that can't be read says why, with the line, and counts as none", () => {
  const cases: [string, RegExp][] = [
    [BROKEN, /^\[markline\] openapi\.yaml isn't valid YAML \(line 3: Map keys must be unique\), so its operations aren't shown\.$/],
    ["a: [1,\n", /isn't valid YAML \(line 2: /],
    ["a: &a\n  b: *a\n", /openapi\.yaml has an alias that refers to itself/],
    ["", /isn't an OpenAPI document/],
    ["- a\n", /isn't an OpenAPI document/],
    ["just text\n", /isn't an OpenAPI document/],
  ];
  for (const [text, says] of cases) {
    const dir = folder({ "api/openapi.yaml": text });
    assert.equal(readApiSpec(dir, {}), null);
    const said = openApiWarnings(dir);
    assert.equal(said.length, 1);
    assert.match(said[0], says);
  }
  // A folder by that name is said, not thrown.
  const dir = folder({ "api/openapi.yaml/x": "" });
  assert.match(openApiWarnings(dir)[0], /openapi\.yaml can't be read \(EISDIR\)/);
  // Channels beside a broken spec still have a reference to be on.
  assert.equal(isStandIn(readApiSpec(folder({ "api/openapi.yaml": BROKEN, "api/asyncapi.json": asyncDoc }), {})), true);
  // A broken openapi.json still fails the build.
  assert.throws(() => readApiSpec(folder({ "api/openapi.json": "{ broken" }), {}), SyntaxError);
});

test("a YAML spec is parsed once, until it's edited, and nothing that reads it changes it", async () => {
  const dir = folder({ "api/openapi.yaml": stringify(spec()), "api/asyncapi.json": asyncDoc });
  const read = readApiSpec(dir, {}) as any;
  assert.equal(readApiSpec(dir, {}), read);
  const freeze = (v: any): any => {
    if (v && typeof v === "object" && !Object.isFrozen(v)) Object.values(Object.freeze(v)).forEach(freeze);
    return v;
  };
  freeze(read);
  const { normalize } = await import("../lib/openapi.ts");
  normalize(read, { extras: channelExtras(dir, read, {}).extras });
  apiSearchRecords(read, {});
  specWarnings(read, {}, () => null);
  asyncApiReport(dir, read, {});
  channelLlms(dir, read, {});
  write(dir, { "api/openapi.yaml": stringify(spec("edited")) });
  assert.equal((readApiSpec(dir, {}) as any).tags[0].name, "edited");
});

test("the Try it proxy takes its servers from a YAML spec, and refuses when one can't be read", () => {
  const config = JSON.stringify({ name: "t", versions: [{ id: "v2" }, { id: "v1" }] });
  const good = folder({ "markline.json": config, "api/openapi.yaml": stringify(spec()), "v1/api/openapi.yml": stringify(spec("old", "https://old.acme.test")) });
  const settings = (dir: string) => readProxySettings({ MARKLINE_CONTENT: dir }, dir);
  assert.deepEqual(settings(good).origins, ["https://api.acme.test", "https://old.acme.test"]);
  write(good, { "v1/api/openapi.yml": BROKEN });
  assert.deepEqual(settings(good), { origins: [], found: true, problem: "v1/api/openapi.yml couldn't be read" });
  write(good, { "v1/api/openapi.json": "{ broken" });
  assert.equal(settings(good).problem, "v1/api/openapi.json couldn't be read");
  // The first version is the root folder: one named after it isn't read, so it adds no host.
  const spare = folder({ "markline.json": config, "api/openapi.yaml": stringify(spec()), "v2/api/openapi.yaml": stringify(spec("spare", "https://spare.acme.test")) });
  assert.deepEqual(settings(spare).origins, ["https://api.acme.test"]);
});

const site = write(path.join(root, "site"), {
  "markline.json": JSON.stringify({ name: "t", versions: [{ id: "v9", label: "v9" }, { id: "yml" }, { id: "bad" }, { id: "badlive" }, { id: "both" }] }),
  "docs/index.mdx": "---\ntitle: Hi\n---\n\nHi.\n",
  "api/openapi.yaml": stringify(spec()),
  "yml/api/openapi.yml": stringify(spec("ymltag")),
  "bad/api/openapi.yaml": BROKEN,
  "badlive/api/openapi.yaml": BROKEN,
  "badlive/api/asyncapi.json": asyncDoc,
  "both/api/openapi.json": JSON.stringify(spec("jsontag")),
  "both/api/openapi.yaml": stringify(spec("yamltag")),
});

test("the pages read YAML specs per version; a broken one gives no reference, said once in dev", async () => {
  process.env.MARKLINE_CONTENT = site;
  process.env.MARKLINE_CONFIG = path.join(site, "markline.json");
  const said: string[] = [];
  const warn = console.warn;
  console.warn = (w: string) => void said.push(w);
  try {
    const { hasApiReference, hasOpenApiSpec, loadOpenApi, loadOpenApiRoot } = await import("../lib/openapi.ts");
    const tags = (id?: string) => loadOpenApi(id).tags.map((t) => t.name);
    assert.deepEqual([tags(), tags("yml"), tags("both"), tags("bad"), tags("badlive")], [["voices"], ["ymltag"], ["jsontag"], [], ["WebSockets"]]);
    assert.deepEqual([undefined, "yml", "both", "bad", "badlive"].map((id) => hasApiReference(id)), [true, true, true, false, true]);
    assert.deepEqual([undefined, "yml", "both", "bad", "badlive"].map((id) => hasOpenApiSpec(id)), [true, true, true, false, false]);
    // The root is pruned like a JSON spec's.
    assert.deepEqual(loadOpenApiRoot().paths["/v1/voices/{id}"].get.parameters, []);
    assert.deepEqual(loadOpenApiRoot("bad"), {});
  } finally {
    console.warn = warn;
  }
  const line = (id: string) => said.filter((w) => w.includes(`(version ${id})`));
  for (const id of ["bad", "badlive"]) assert.deepEqual(line(id), [`[markline] (version ${id}) openapi.yaml isn't valid YAML (line 3: Map keys must be unique), so its operations aren't shown.`]);
  assert.deepEqual(line("both"), ["[markline] (version both) api/openapi.json and api/openapi.yaml both exist; openapi.json is read and openapi.yaml is ignored."]);
});

test("a YAML spec fixed while `next dev` runs is read without a restart, beside channels too", async () => {
  const { hasApiReference, loadOpenApi, loadOpenApiRoot } = await import("../lib/openapi.ts");
  for (const id of ["late", "latelive"]) {
    const dir = write(path.join(site, id), { "api/openapi.yaml": BROKEN, ...(id === "latelive" ? { "api/asyncapi.json": asyncDoc } : {}) });
    const warn = console.warn;
    console.warn = () => {};
    try {
      assert.equal(hasApiReference(id), id === "latelive");
      assert.equal(loadOpenApi(id).tags.some((t) => t.name === "voices"), false);
      assert.deepEqual(loadOpenApiRoot(id), {});
    } finally {
      console.warn = warn;
    }
    write(dir, { "api/openapi.yaml": stringify(spec()) });
    assert.equal(hasApiReference(id), true);
    assert.equal(loadOpenApi(id).tags.some((t) => t.name === "voices"), true);
    assert.ok(loadOpenApiRoot(id).paths["/v1/voices/{id}"]);
    // Once read, it's remembered.
    assert.equal(loadOpenApi(id), loadOpenApi(id));
    fs.rmSync(dir, { recursive: true });
  }
});

test("the build says each once, and lists a YAML spec's pages and operations", () => {
  const script = path.join(import.meta.dirname, "..", "scripts", "build-search.mjs");
  const run = (content: string, env: Record<string, string> = {}) => {
    const cwd = fs.mkdtempSync(path.join(root, "cwd-"));
    const r = spawnSync(process.execPath, [script], { cwd, encoding: "utf8", env: { ...process.env, MARKLINE_CONTENT: content, MARKLINE_CONFIG: path.join(content, "markline.json"), NODE_TEST_CONTEXT: "", ...env } });
    assert.equal(r.status, 0, r.stderr);
    return { out: r.stdout + r.stderr, llms: fs.readFileSync(path.join(cwd, "public", "llms.txt"), "utf8") };
  };
  const { out, llms } = run(site);
  assert.equal(out.match(/isn't valid YAML/g)?.length, 2);
  assert.equal(out.match(/\(version both\) api\/openapi\.json and/g)?.length, 1);
  assert.match(llms, /\/api-reference\/voices/);
  // One broken version turns the Try it proxy off for all, which a build that can have the proxy says.
  const PROXY = /^\[markline\] bad\/api\/openapi\.yaml couldn't be read, so the Try it proxy refuses every request, for every version\.$/gm;
  assert.equal(out.match(PROXY)?.length, 1);
  assert.doesNotMatch(run(site, { MARKLINE_EXPORT: "1" }).out, /Try it proxy/);
  for (const playground of [{ proxy: "never" }, { mode: "off" }, { enabled: false }]) {
    const dir = folder({ "markline.json": JSON.stringify({ name: "t", api: { playground } }), "docs/index.mdx": "---\ntitle: Hi\n---\n\nHi.\n", "api/openapi.yaml": BROKEN });
    assert.doesNotMatch(run(dir).out, /Try it proxy/);
  }
  // The default spec broken: said, and the build still passes.
  const bad = folder({ "markline.json": '{"name":"t"}', "docs/index.mdx": "---\ntitle: Hi\n---\n\nHi.\n", "api/openapi.yml": BROKEN });
  const broken = run(bad);
  assert.equal(broken.out.match(/openapi\.yml isn't valid YAML \(line 3: /g)?.length, 1);
  assert.doesNotMatch(broken.llms, /api-reference/);
});
