import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// lib/ imports resolve via test/setup.mjs, which `npm test` loads first.
import { hiddenPathParams, pruneSpec } from "../scripts/openapi-prune.mjs";
import { escapeKey, findRef } from "../scripts/openapi-ref.mjs";
import { buildApiRefView } from "../lib/apiref-view.ts";
import { codeSamples } from "../lib/openapi-codegen.ts";
import { normalize, resolveRef, resolveSchema } from "../lib/openapi.ts";
import { buildPlaygroundSpec } from "../lib/playground-spec.ts";

// A `$ref` can point anywhere in the document: into a list, at a name with a slash
// in it, inside something hidden. The pages and the pruner must follow it to the
// same node, or what api.hideExtensions hides is shown. Hidden details carry a
// SECRET_ marker; synthetic specs only.

const EXTS = ["x-internal"];
const HIDE = { "x-internal": true };
const json = (schema: unknown) => ({ content: { "application/json": { schema } } });
const op = (operationId: string, extra: Record<string, unknown> = {}) => ({ operationId, tags: ["voices"], responses: { "200": { description: "OK" } }, ...extra });
const q = (name: string, extra: Record<string, unknown> = {}) => ({ name, in: "query", description: `About ${name}.`, schema: { type: "string" }, ...extra });
const secret = (extra: Record<string, unknown> = {}) => ({ type: "string", description: "SECRET_FIELD", example: "SECRET_EXAMPLE", ...extra });
const leaky = { type: "object", properties: { shown: { type: "string", description: "Shown." }, SECRET_key: secret(HIDE) } };
const doc = (paths: Record<string, unknown>, rest: Record<string, unknown> = {}) => ({
  openapi: "3.1.0",
  info: { title: "t", version: "1" },
  servers: [{ url: "https://api.acme.test" }],
  tags: [{ name: "voices" }],
  paths,
  ...rest,
});

/** Everything the pages make of a spec: their view, each operation's samples and Try it form, and the root behind them. */
function rendered(spec: unknown): string {
  const d = normalize(spec, { hideExtensions: EXTS });
  const root = pruneSpec(spec, EXTS);
  const ops = Object.values(d.operationsById).map((o) => [o, codeSamples(o, d, root, "https://api.acme.test"), buildPlaygroundSpec(o, d, root)]);
  return JSON.stringify([root, buildApiRefView(d, root, "voices"), ops]);
}
const params = (spec: unknown, id: string) => {
  const p = normalize(spec, { hideExtensions: EXTS }).operationsById[id].parameters;
  return [...p.path, ...p.query, ...p.header];
};

// Each hides something behind a `$ref` in `getA`, which keeps a visible parameter or field.
const useParam = (ref: string) => op("getA", { parameters: [{ $ref: ref }, q("open")] });
const useBody = (ref: string) => op("getA", { requestBody: json({ type: "object", properties: { via: { $ref: ref }, shown: { type: "string" } } }) });
const hiddenSpecs: Record<string, unknown> = {
  "a flagged parameter in another operation's list": doc({
    "/b": { get: op("getB", { parameters: [q("SECRET_p", HIDE)] }) },
    "/a": { post: useParam("#/paths/~1b/get/parameters/0") },
  }),
  "a flagged parameter in a path item's list": doc({
    "/b/{id}": { parameters: [q("SECRET_p", HIDE)], get: op("getB") },
    "/a": { post: useParam("#/paths/~1b~1%7Bid%7D/parameters/0") },
  }),
  "a flagged parameter in a list outside components": doc({ "/a": { post: useParam("#/x-shared/0") } }, { "x-shared": [q("SECRET_p", HIDE)] }),
  "a parameter whose schema is hidden, in a list": doc({
    "/b": { get: op("getB", { parameters: [q("SECRET_p", { schema: secret(HIDE) })] }) },
    "/a": { post: useParam("#/paths/~1b/get/parameters/0") },
  }),
  "a parameter of a hidden operation": doc({
    "/b": { get: op("getB", { ...HIDE, parameters: [q("SECRET_p")] }) },
    "/a": { post: useParam("#/paths/~1b/get/parameters/0") },
  }),
  "a parameter in a hidden path item": doc({
    "/b": { ...HIDE, parameters: [q("SECRET_p")], get: op("getB") },
    "/a": { post: useParam("#/paths/~1b/parameters/0") },
  }),
  "a parameter component with a slash in its name": doc(
    { "/a": { post: useParam("#/components/parameters/in~1ternal") } },
    { components: { parameters: { "in/ternal": q("SECRET_p", HIDE) } } },
  ),
  "a parameter component with a tilde in its name": doc(
    { "/a": { post: useParam("#/components/parameters/in~0ternal") } },
    { components: { parameters: { "in~ternal": q("SECRET_p", HIDE) } } },
  ),
  "a flag on a step between two refs": doc(
    { "/a": { post: useParam("#/components/parameters/One") } },
    { components: { parameters: { One: { $ref: "#/x-shared/0" } } }, "x-shared": [{ $ref: "#/x-shared/1", ...HIDE }, q("SECRET_p")] },
  ),
  "a schema component with a slash in its name": doc(
    { "/a": { post: useBody("#/components/schemas/Acme~1Internal") } },
    { components: { schemas: { "Acme/Internal": { ...HIDE, type: "object", properties: { SECRET_key: secret() } } } } },
  ),
  "a schema with nothing visible left, with a slash in its name": doc(
    { "/a": { post: useBody("#/components/schemas/Acme~1List") } },
    { components: { schemas: { "Acme/List": { type: "array", description: "SECRET_list", items: { $ref: "#/components/schemas/Acme~1Item" } }, "Acme/Item": { ...HIDE, type: "string" } } } },
  ),
  "a flagged member of an allOf": doc(
    { "/a": { post: useBody("#/components/schemas/Both/allOf/1") } },
    { components: { schemas: { Both: { allOf: [{ type: "object", properties: { ok: { type: "string" } } }, { ...HIDE, type: "object", properties: { SECRET_key: secret() } }] } } } },
  ),
  "a hidden field in a member of an anyOf": doc(
    { "/a": { post: useBody("#/components/schemas/Either/anyOf/0") } },
    { components: { schemas: { Either: { anyOf: [leaky, { type: "string" }] } } } },
  ),
  "a hidden field in a schema's $defs": doc(
    { "/a": { post: useBody("#/components/schemas/Outer/$defs/Inner") } },
    { components: { schemas: { Outer: { type: "object", $defs: { Inner: leaky } } } } },
  ),
  "a field of a hidden schema": doc(
    { "/a": { post: useBody("#/components/schemas/Hidden/properties/field") } },
    { components: { schemas: { Hidden: { ...HIDE, type: "object", properties: { field: secret() } } } } },
  ),
  "a part of a schema with nothing visible left": doc(
    { "/a": { post: useBody("#/components/schemas/Gone/$defs/Part") } },
    { components: { schemas: { Gone: { anyOf: [{ $ref: "#/components/schemas/Hidden" }], $defs: { Part: secret() } }, Hidden: { ...HIDE, type: "string" } } } },
  ),
  "a schema with nothing visible left, kept outside components": doc(
    { "/a": { post: useBody("#/x-shared/0") } },
    { components: { schemas: { Hidden: { ...HIDE, type: "string" } } }, "x-shared": [{ type: "array", description: "SECRET_list", items: { $ref: "#/components/schemas/Hidden" } }] },
  ),
  "a hidden field in a webhook's operation kept outside components": doc(
    { "/a": { post: op("getA", { parameters: [q("open")] }) } },
    { webhooks: { "voice.done": { post: { $ref: "#/x-shared/0" } } }, "x-shared": [{ tags: ["voices"], requestBody: json(leaky) }] },
  ),
  "a hidden field in a request body kept outside components": doc(
    { "/a": { post: op("getA", { parameters: [q("open")], requestBody: { $ref: "#/x-shared/bodies/0" } }) } },
    { "x-shared": { bodies: [json(leaky)] } },
  ),
  "a hidden field in a response kept outside components": doc(
    { "/a": { post: op("getA", { parameters: [q("open")], responses: { "200": { $ref: "#/x-shared/ok~1200" } } }) } },
    { "x-shared": { "ok/200": { description: "OK", ...json(leaky) } } },
  ),
  "a hidden field in a webhook kept outside components": doc(
    { "/a": { post: op("getA", { parameters: [q("open")] }) } },
    { webhooks: { "voice.done": { $ref: "#/x-shared/0" } }, "x-shared": [{ post: { tags: ["voices"], requestBody: json(leaky) } }] },
  ),
  "a hidden field in a callback kept outside components": doc(
    { "/a": { post: op("getA", { parameters: [q("open")], callbacks: { done: { $ref: "#/x-shared/0" } } }) } },
    { "x-shared": [{ "{$request.body#/url}": { post: { requestBody: json(leaky) } } }] },
  ),
};

/** The spec without its `x-shared`, which only its `$ref`s give a meaning: their targets are pruned and checked where they're moved to. */
const withoutShared = (text: string) => {
  const [root, ...rest] = JSON.parse(text);
  delete root["x-shared"];
  return JSON.stringify([root, ...rest]);
};

for (const [name, spec] of Object.entries(hiddenSpecs)) {
  test(`not shown through a $ref: ${name}`, () => {
    const before = JSON.stringify(spec);
    const out = withoutShared(rendered(spec));
    assert.doesNotMatch(out, /SECRET_/);
    assert.match(out, /open|shown/);
    assert.equal(JSON.stringify(spec), before, "the input is left alone");
  });
}

test("what a $ref shows when nothing hides it is all there", () => {
  // The same specs with the flag's name changed: every marker is on the page, so the tests above look in the right places.
  for (const [name, spec] of Object.entries(hiddenSpecs)) {
    const open = JSON.parse(JSON.stringify(spec).replaceAll('"x-internal"', '"x-other"'));
    const d = normalize(open, { hideExtensions: EXTS });
    const root = pruneSpec(open, EXTS);
    const ops = Object.values(d.operationsById).map((o) => buildPlaygroundSpec(o, d, root));
    const text = JSON.stringify([buildApiRefView(d, root, "voices"), ops]);
    assert.match(text, /SECRET_/, name);
  }
});

test("the build's search index and llms files show none of it either", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "markline-ref-pointers-"));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const names = Object.keys(hiddenSpecs);
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  write("site/docs/index.mdx", "---\ntitle: Hi\n---\n\nHi.\n");
  write("site/markline.json", JSON.stringify({ name: "t", api: { hideExtensions: EXTS } }));
  fs.mkdirSync(path.join(dir, "public"));
  for (const name of names) {
    write("site/api/openapi.json", JSON.stringify(hiddenSpecs[name]));
    const script = path.join(import.meta.dirname, "..", "scripts", "build-search.mjs");
    const r = spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8", env: { ...process.env, MARKLINE_CONTENT: path.join(dir, "site"), MARKLINE_CONFIG: path.join(dir, "site", "markline.json"), NODE_TEST_CONTEXT: "" } });
    assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    assert.doesNotMatch(r.stdout + r.stderr, /SECRET_/, name);
    const files = fs.readdirSync(path.join(dir, "public"), { recursive: true, encoding: "utf8" }).filter((f) => /\.(txt|md|json|xml)$/.test(f));
    assert.ok(files.includes("llms-full.txt"), files.join());
    for (const f of files) assert.doesNotMatch(fs.readFileSync(path.join(dir, "public", f), "utf8"), /SECRET_/, `${name}: ${f}`);
  }
});

test("a $ref into a list keeps its target when hiding takes an earlier entry", () => {
  const spec = doc(
    {
      "/b": { get: op("getB", { parameters: [q("gone", HIDE), q("first"), q("second")] }) },
      // The path's list is split into its operations, as one of them hides `shared`.
      "/c": { parameters: [q("shared"), q("third")], get: op("getC", { parameters: [q("shared", HIDE)] }) },
      "/a": {
        post: op("getA", {
          parameters: [{ $ref: "#/paths/~1b/get/parameters/1" }, { $ref: "#/paths/~1c/parameters/1" }],
          requestBody: json({ $ref: "#/components/schemas/Parts/allOf/1" }),
        }),
      },
    },
    { components: { schemas: { Parts: { allOf: [{ ...HIDE, type: "object" }, { type: "object", properties: { kept: { type: "string" } } }, { type: "object", properties: { other: { type: "string" } } }] } } } },
  );
  assert.deepEqual(params(spec, "getA").map((p) => p.name), ["first", "third"]);
  const root = pruneSpec(spec, EXTS);
  const body = normalize(spec, { hideExtensions: EXTS }).operationsById.getA.requestBody!.schema;
  assert.deepEqual(Object.keys(resolveSchema(body, root)!.properties!), ["kept"]);
});

test("a hidden path parameter reached through a list is its name only, and the build says so", () => {
  const spec = doc({
    "/b/{id}": { get: op("getB", { parameters: [{ name: "id", in: "path", required: true, ...HIDE, description: "SECRET_DESC", schema: secret() }] }) },
    "/a/{id}": { get: op("getA", { parameters: [{ $ref: "#/paths/~1b~1{id}/get/parameters/0" }, q("open")] }) },
  });
  assert.deepEqual(params(spec, "getA")[0], { name: "id", in: "path", required: true });
  assert.doesNotMatch(rendered(spec), /SECRET_/);
  assert.deepEqual(hiddenPathParams(spec, EXTS), [{ name: "id", where: ["GET /b/{id}", "GET /a/{id}"] }]);
});

test("a path parameter component with a slash in its name leaves the root once only hidden uses named it", () => {
  const spec = doc(
    { "/a/{id}": { get: op("getA", { parameters: [{ $ref: "#/components/parameters/a~1id", ...HIDE }] }), post: op("b", { parameters: [{ $ref: "#/components/parameters/open" }] }) } },
    { components: { parameters: { "a/id": { name: "id", in: "path", required: true, description: "SECRET_DESC" }, open: q("open") } } },
  );
  const left = (s: unknown) => Object.keys((pruneSpec(s, EXTS) as any).components.parameters);
  assert.deepEqual(left(spec), ["open"]);
  // However the hidden use writes the name, and kept while a visible use names it, however that's written.
  const written = (from: string, to: string) => JSON.parse(JSON.stringify(spec).replace(from, to));
  assert.deepEqual(left(written("parameters/a~1id", "parameters/a%2Fid")), ["open"]);
  assert.deepEqual(left(written("#/components/parameters/open", "#/components/parameters/a%2Fid")), ["a/id", "open"]);
});

test("a discriminator doesn't name a hidden schema, however its $ref is written", () => {
  const mapping = { open: "#/components/schemas/Open", slash: "#/components/schemas/Acme~1Hidden", percent: "#/components/schemas/Acme%2FHidden" };
  const spec = doc({}, { components: { schemas: { "Acme/Hidden": { ...HIDE, type: "object" }, Open: { type: "object" }, Pet: { type: "object", discriminator: { propertyName: "kind", mapping } } } } });
  assert.deepEqual((pruneSpec(spec, EXTS) as any).components.schemas.Pet.discriminator.mapping, { open: mapping.open });
});

test("schemas that contain themselves through a list are still shown once, and end", () => {
  const spec = doc(
    { "/a": { post: op("getA", { requestBody: json({ $ref: "#/components/schemas/Node/anyOf/0" }) }) } },
    { components: { schemas: { Node: { anyOf: [{ type: "object", properties: { SECRET_key: secret(HIDE), name: { type: "string" }, next: { $ref: "#/components/schemas/Node/anyOf/0" } } }, { type: "null" }] }, Loop: { $ref: "#/components/schemas/Loop" }, Pair: { anyOf: [{ $ref: "#/components/schemas/Pair/anyOf/0" }] } } } },
  );
  assert.doesNotMatch(rendered(spec), /SECRET_/);
  const body = normalize(spec, { hideExtensions: EXTS }).operationsById.getA.requestBody!.schema;
  assert.deepEqual(Object.keys(resolveSchema(body, pruneSpec(spec, EXTS))!.properties!), ["name", "next"]);
});

test("a name that happens to be a flag's isn't a flag on the way to a target", () => {
  const spec = doc(
    { "/a": { post: useBody("#/components/schemas/Outer/properties/kept") } },
    { components: { schemas: { Outer: { type: "object", properties: { "x-internal": { type: "string" }, kept: { type: "string", description: "KEPT" } } } } } },
  );
  assert.match(JSON.stringify(buildApiRefView(normalize(spec, { hideExtensions: EXTS }), pruneSpec(spec, EXTS), "voices")), /KEPT/);
});

test("findRef reads each way to write a pointer, and nothing from a malformed one", () => {
  const root = { "a/b": { "~1": 1, "~": 2, "c d": 3, "100%": 4 }, list: ["x", { y: 5 }], "/v1/{id}": 7, text: "abc", nil: null };
  const at = (ref: string) => findRef(root, ref)?.node;
  for (const [ref, node] of [
    ["#/a~1b/~01", 1], ["#/a~1b/~0", 2], ["#/a~1b/c%20d", 3], ["#/a~1b/100%", 4], ["#/a~1b/100%25", 4],
    ["#/list/0", "x"], ["#/list/1/y", 5], ["#/~1v1~1{id}", 7], ["#/~1v1~1%7Bid%7D", 7], ["#/nil", null],
  ] as const) assert.equal(at(ref), node, ref);
  for (const ref of [
    "", "#", "#/", "/", "#/nope", "#/a/b", "#/a~1b/", "#/a~2b", "#/a~", "#/%", "#/%zz", "#/%E0%A4%A", "#/list/-", "#/list/2", "#/list/-1", "#/list/01", "#/list/1.0",
    "#/list/length", "#/list/1/y/z", "#/text/0", "#/text/length", "#/nil/x", "#/constructor", "#/__proto__", "#/list/map", "#/toString/name",
    "other.yaml#/list/0", "https://acme.test/spec.json#/list/0", "#list",
  ]) assert.equal(findRef(root, ref), undefined, ref);
  assert.equal(findRef({ "": { z: 6 } }, "#//z")?.node, 6);
  for (const key of ["a/b", "~", "~1", "a~1/b", ""]) assert.equal(findRef({ [key]: 1 }, `#/${escapeKey(key)}`)?.node, 1);
});

test("a malformed $ref doesn't break the pages, and shows nothing hidden", () => {
  const bad = ["", "#", "#/", "#/%", "#/paths/~1b/get/parameters/9", "#/paths/~1b/get/parameters/-", "#/paths/~1b/get/parameters/00", "#/paths//b/get/parameters/0", "#/__proto__", "#/constructor", "other.yaml#/x", "#/paths/~1a/post/parameters/0"];
  for (const $ref of [...bad, 5, null, {}, []]) {
    const spec = doc({
      "/b": { get: op("getB", { parameters: [q("SECRET_p", HIDE)] }) },
      "/a": { post: op("getA", { parameters: [{ $ref }, q("open")], requestBody: json({ type: "object", properties: { via: { $ref }, shown: { type: "string" } } }) }) },
    });
    const out = rendered(spec);
    assert.doesNotMatch(out, /SECRET_/, String($ref));
    assert.ok(params(spec, "getA").some((p) => p.name === "open"), String($ref));
    if (typeof $ref === "string") resolveRef({ $ref }, spec);
  }
});
