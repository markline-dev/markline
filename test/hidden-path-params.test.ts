import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// lib/ imports resolve via test/setup.mjs, which `npm test` loads first.
import { hiddenPathParams, pruneSpec } from "../scripts/openapi-prune.mjs";
// Plain JS without a declaration file, as the other tests load it.
const { pathParamWarnings, specWarnings } = (await import("../scripts/openapi-order.mjs" as string)) as {
  pathParamWarnings: (spec: unknown, exts: string[], api?: unknown) => string[];
  specWarnings: (spec: unknown, cfg: unknown, readVersion: (id: string) => unknown) => string[];
};
import { normalizeAsyncApi } from "../scripts/asyncapi-core.mjs";
import { channelLlms } from "../scripts/asyncapi-build.mjs";
import { normalize } from "../lib/openapi.ts";
import { buildPlaygroundSpec } from "../lib/playground-spec.ts";
import { codeSamples } from "../lib/openapi-codegen.ts";

// A path parameter api.hideExtensions hides can't leave the URL, so it's kept by
// name, still required, and nothing else of it is shown anywhere: the page's
// row, the samples, Try it, the llms files. The build says so once per name.
// Synthetic specs only; every hidden detail carries a SECRET_ marker.

const EXTS = ["x-internal"];
const op = (operationId: string, extra: Record<string, unknown> = {}) => ({ operationId, tags: ["voices"], responses: { "200": { description: "OK" } }, ...extra });
const secretParam = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  in: "path",
  required: true,
  description: `SECRET_DESC_${name}`,
  example: `SECRET_EXAMPLE_${name}`,
  schema: { type: "string", enum: [`SECRET_ENUM_${name}`], example: `SECRET_SCHEMA_EXAMPLE_${name}` },
  ...extra,
});
const spec = {
  openapi: "3.1.0",
  info: { title: "t", version: "1" },
  servers: [{ url: "https://api.acme.test" }],
  tags: [{ name: "voices" }],
  paths: {
    // Flagged on the parameter itself, at the path item: every operation under it.
    "/v1/voices/{voice_id}": {
      parameters: [secretParam("voice_id", { "x-internal": true })],
      get: op("getVoice"),
      delete: op("deleteVoice"),
    },
    // Flagged on the component its $ref names, and by its schema; and one not flagged at all.
    "/v1/shards/{shard}/items/{item}/{open}": {
      get: op("getItem", {
        parameters: [
          { $ref: "#/components/parameters/Shard" },
          secretParam("item", { schema: { $ref: "#/components/schemas/InternalId" } }),
          { name: "open", in: "path", required: true, description: "Shown.", schema: { type: "string", example: "open-1" } },
        ],
      }),
    },
  },
  components: {
    parameters: { Shard: secretParam("shard", { "x-internal": true }) },
    schemas: { InternalId: { type: "string", "x-internal": true, example: "SECRET_COMPONENT_EXAMPLE" } },
  },
};

test("a hidden path parameter is its name only, still required, by every route it can be flagged", () => {
  const doc = normalize(spec, { hideExtensions: EXTS });
  const get = doc.operationsById.getItem.parameters.path;
  assert.deepEqual(get.map((p) => p.name), ["shard", "item", "open"]);
  assert.deepEqual(get[0], { name: "shard", in: "path", required: true });
  assert.deepEqual(get[1], { name: "item", in: "path", required: true });
  // An unflagged one keeps everything.
  assert.equal(get[2].description, "Shown.");
  assert.equal((get[2].schema as { example?: string }).example, "open-1");
  for (const id of ["getVoice", "deleteVoice"]) assert.deepEqual(doc.operationsById[id].parameters.path, [{ name: "voice_id", in: "path", required: true }]);
});

test("nothing of a hidden path parameter is left in the root the pages, samples and Try it read", () => {
  const root = pruneSpec(spec, EXTS);
  assert.doesNotMatch(JSON.stringify(root), /SECRET_/);
});

test("Try it asks for a hidden path parameter, empty; samples use a plain placeholder", () => {
  const doc = normalize(spec, { hideExtensions: EXTS });
  const root = pruneSpec(spec, EXTS);
  for (const id of ["getItem", "getVoice"]) {
    const op = doc.operationsById[id];
    const pg = buildPlaygroundSpec(op, doc, root);
    const hidden = pg.pathParams.filter((p) => p.name !== "open");
    assert.ok(hidden.length > 0);
    for (const p of hidden) {
      assert.equal(p.required, true);
      assert.equal(p.sample, "");
      assert.equal(p.description, undefined);
      assert.equal(p.enum, undefined);
    }
    const code = JSON.stringify(codeSamples(op, doc, root, "https://api.acme.test"));
    assert.doesNotMatch(code, /SECRET_/);
    assert.match(code, /value/);
  }
  // The unflagged parameter still gives its example.
  assert.equal(buildPlaygroundSpec(doc.operationsById.getItem, doc, root).pathParams.find((p) => p.name === "open")!.sample, "open-1");
});

test("the build says once per hidden path parameter where it's used", () => {
  assert.deepEqual(hiddenPathParams(spec, EXTS), [
    { name: "voice_id", where: ["GET /v1/voices/{voice_id}", "DELETE /v1/voices/{voice_id}"] },
    { name: "shard", where: ["GET /v1/shards/{shard}/items/{item}/{open}"] },
    { name: "item", where: ["GET /v1/shards/{shard}/items/{item}/{open}"] },
  ]);
  const lines = pathParamWarnings(spec, EXTS);
  assert.equal(lines.length, 3);
  assert.equal(
    lines[0],
    '[markline] path parameter "voice_id" (GET /v1/voices/{voice_id} and 1 more) is hidden, but the URL needs it: it\'s shown by name only, without its description, schema or example.',
  );
  // From the build's own list, with the site's hideExtensions; versions are labelled.
  const all = specWarnings(spec, { api: {}, versions: [{ id: "v2" }, { id: "v1" }] }, () => spec);
  assert.equal(all.filter((w) => w.includes("path parameter")).length, 6);
  assert.ok(all.some((w) => w.startsWith('[markline] (version v1) path parameter "shard"')));
  assert.deepEqual(specWarnings(spec, { api: { hideExtensions: [] } }, () => null).filter((w) => w.includes("path parameter")), []);
  // A hidden operation's parameters aren't reported: the operation is gone.
  const gone = { ...spec, paths: { "/x/{id}": { get: op("x", { "x-internal": true, parameters: [secretParam("id", { "x-internal": true })] }) } } };
  assert.deepEqual(hiddenPathParams(gone, EXTS), []);
});

test("an AsyncAPI channel parameter that's hidden is its name only, in 2.x and 3.0, and said once", () => {
  const v2 = normalizeAsyncApi(
    {
      asyncapi: "2.6.0",
      info: { title: "t", version: "1" },
      channels: {
        "/v1/voices/{voice_id}/{shard}/{open}/stream": {
          parameters: {
            voice_id: { description: "SECRET_DESC_voice", schema: { type: "string", example: "SECRET_EX_voice" }, "x-internal": true },
            shard: { description: "SECRET_DESC_shard", schema: { $ref: "#/components/schemas/Internal" } },
            open: { description: "Shown.", schema: { type: "string" } },
          },
          subscribe: { message: { name: "m" } },
        },
        "/v1/voices/{voice_id}/other": { parameters: { voice_id: { $ref: "#/components/parameters/Voice" } }, subscribe: { message: { name: "o" } } },
      },
      components: {
        schemas: { Internal: { type: "string", "x-internal": true, enum: ["SECRET_ENUM"] } },
        parameters: { Voice: { description: "SECRET_DESC_ref", "x-internal": true } },
      },
    },
    { hideExtensions: EXTS },
  );
  const [a, b] = v2.channels;
  assert.deepEqual(a.parameters, [{ name: "voice_id" }, { name: "shard" }, { name: "open", description: "Shown.", schema: { type: "string" } }]);
  assert.deepEqual(b.parameters, [{ name: "voice_id" }]);
  assert.doesNotMatch(JSON.stringify(v2.channels), /SECRET_/);
  assert.equal(v2.warnings.filter((w) => w.includes("is hidden, but the address needs it")).length, 3);

  const v3 = normalizeAsyncApi(
    {
      asyncapi: "3.0.0",
      info: { title: "t", version: "1" },
      channels: {
        live: {
          address: "/live/{room}",
          parameters: { room: { description: "SECRET_DESC_room", enum: ["SECRET_ENUM_room"], "x-internal": true } },
          messages: { m: { payload: { type: "string" } } },
        },
      },
      operations: { r: { action: "receive", channel: { $ref: "#/channels/live" } } },
    },
    { hideExtensions: EXTS },
  );
  assert.deepEqual(v3.channels[0].parameters, [{ name: "room" }]);
  assert.doesNotMatch(JSON.stringify(v3.channels), /SECRET_/);
  assert.deepEqual(v3.warnings, ['[markline] AsyncAPI: parameter "room" (/live/{room}) is hidden, but the address needs it: it\'s shown by name only, without its description or schema.']);

  // Without the flag in the list, nothing changes.
  const shown = normalizeAsyncApi({ asyncapi: "2.6.0", info: { title: "t", version: "1" }, channels: { "/x/{id}": { parameters: { id: { description: "d", "x-internal": true } }, subscribe: { message: { name: "m" } } } } }, { hideExtensions: [] });
  assert.equal(shown.channels[0].parameters[0].description, "d");
});

test("llms-full lists a hidden channel parameter by name only", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "markline-hidden-params-"));
  after(() => fs.rmSync(d, { recursive: true, force: true }));
  fs.mkdirSync(path.join(d, "api"));
  fs.writeFileSync(
    path.join(d, "api", "asyncapi.json"),
    JSON.stringify({
      asyncapi: "2.6.0",
      info: { title: "t", version: "1" },
      channels: { "/v1/voices/{voice_id}/stream": { parameters: { voice_id: { description: "SECRET_DESC", "x-internal": true } }, subscribe: { message: { name: "m" } } } },
    }),
  );
  const { full } = channelLlms(d, spec, {});
  assert.match(full, /Path parameters:\n\n- `voice_id`\n\n/);
  assert.doesNotMatch(full, /SECRET_/);
});

// A flag beside a `$ref` hides that use only, and the component it names keeps
// nothing in the root once no visible use points at it.
const beside = {
  openapi: "3.1.0",
  info: { title: "t", version: "1" },
  tags: [{ name: "voices" }],
  paths: {
    "/v1/p5/{p5}": { get: op("getP5", { parameters: [{ $ref: "#/components/parameters/P5", "x-internal": true }] }) },
    "/v1/shared/{shared}": {
      get: op("getShared", { parameters: [{ $ref: "#/components/parameters/Shared", "x-internal": true }] }),
      put: op("putShared", { parameters: [{ $ref: "#/components/parameters/Shared" }] }),
    },
  },
  components: {
    parameters: {
      P5: secretParam("p5"),
      // A visible use keeps it whole.
      Shared: { name: "shared", in: "path", required: true, description: "Shared description." },
      Unused: { name: "unused", in: "path", required: true, description: "Not used anywhere." },
    },
  },
};

test("a flag beside a path parameter's $ref hides that use, and its component leaves the root", () => {
  const doc = normalize(beside, { hideExtensions: EXTS });
  assert.deepEqual(doc.operationsById.getP5.parameters.path, [{ name: "p5", in: "path", required: true }]);
  assert.deepEqual(doc.operationsById.getShared.parameters.path, [{ name: "shared", in: "path", required: true }]);
  assert.equal(doc.operationsById.putShared.parameters.path[0].description, "Shared description.");
  const root = pruneSpec(beside, EXTS) as { components: { parameters: Record<string, unknown> } };
  assert.doesNotMatch(JSON.stringify(root), /SECRET_/);
  assert.deepEqual(Object.keys(root.components.parameters), ["Shared", "Unused"]);
  assert.deepEqual(hiddenPathParams(beside, EXTS), [
    { name: "p5", where: ["GET /v1/p5/{p5}"] },
    { name: "shared", where: ["GET /v1/shared/{shared}"] },
  ]);
});

test("the build's list leaves out hidden path items, overridden and hidden-anyway operations, and repeats", () => {
  const routes = {
    ...spec,
    paths: {
      // A flagged path item goes with everything in it.
      "/gone/{id}": { "x-internal": true, parameters: [secretParam("id", { "x-internal": true })], get: op("gone") },
      // Hidden at both levels on one route: one place, not "and 1 more".
      "/both/{b}": { parameters: [secretParam("b", { "x-internal": true })], get: op("both", { parameters: [secretParam("b", { "x-internal": true })] }) },
      // The operation declares p6 again, visibly: it's the operation's, so not listed for it.
      "/over/{p6}": {
        parameters: [secretParam("p6", { "x-internal": true })],
        get: op("over", { parameters: [{ name: "p6", in: "path", required: true, description: "Visible." }] }),
        delete: op("overDelete"),
      },
      // A list that names it twice still gives one place.
      "/dup/{d}": { get: op("dup", { parameters: [secretParam("d", { "x-internal": true }), secretParam("d", { "x-internal": true })] }) },
      // Deprecated and left out by showDeprecated: false.
      "/old/{o}": { get: op("old", { deprecated: true, parameters: [secretParam("o", { "x-internal": true })] }) },
    },
  };
  assert.deepEqual(hiddenPathParams(routes, EXTS), [
    { name: "b", where: ["GET /both/{b}"] },
    { name: "p6", where: ["DELETE /over/{p6}"] },
    { name: "d", where: ["GET /dup/{d}"] },
    { name: "o", where: ["GET /old/{o}"] },
  ]);
  const lines = pathParamWarnings(routes, EXTS);
  assert.equal(lines[0], '[markline] path parameter "b" (GET /both/{b}) is hidden, but the URL needs it: it\'s shown by name only, without its description, schema or example.');
  const quiet = specWarnings(routes, { api: { showDeprecated: false } }, () => null).filter((w) => w.includes("path parameter"));
  assert.deepEqual(quiet.map((w) => w.match(/"(\w+)"/)![1]), ["b", "p6", "d"]);
});

test("AsyncAPI 3.0 channels sharing an address say a hidden parameter once", () => {
  const v3 = normalizeAsyncApi(
    {
      asyncapi: "3.0.0",
      info: { title: "t", version: "1" },
      channels: {
        a: { address: "/live/{room}", parameters: { room: { description: "SECRET_A", "x-internal": true } }, messages: { m: { payload: { type: "string" } } } },
        b: { address: "/live/{room}", parameters: { room: { description: "SECRET_B", "x-internal": true } }, messages: { n: { payload: { type: "string" } } } },
      },
      operations: {
        ra: { action: "receive", channel: { $ref: "#/channels/a" } },
        rb: { action: "receive", channel: { $ref: "#/channels/b" } },
      },
    },
    { hideExtensions: EXTS },
  );
  assert.doesNotMatch(JSON.stringify(v3.channels), /SECRET_/);
  assert.equal(v3.warnings.filter((w) => w.includes('parameter "room"')).length, 1);
});
