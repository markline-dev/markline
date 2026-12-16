import { test } from "node:test";
import assert from "node:assert/strict";
// lib/ imports resolve via test/setup.mjs, which `npm test` loads first.
import { normalize } from "../lib/openapi.ts";
import { hiddenPathParams, pruneSpec } from "../scripts/openapi-prune.mjs";
import { buildPlaygroundSpec } from "../lib/playground-spec.ts";
import { codeSamples } from "../lib/openapi-codegen.ts";

// An operation's parameter replaces the path item's of the same name and `in`.

const EXTS = ["x-internal"];
const hidden = { "x-internal": true };
const param = (where: string, name: string, says: string, extra: Record<string, unknown> = {}) => ({
  name,
  in: where,
  required: true,
  description: says,
  schema: { type: "string", example: `${says}-example` },
  ...extra,
});
const op = (operationId: string, parameters?: unknown[]) => ({ operationId, tags: ["t"], responses: { "200": { description: "OK" } }, ...(parameters ? { parameters } : {}) });
const specOf = (item: Record<string, unknown>, parameters: Record<string, unknown> = {}) => ({
  openapi: "3.1.0",
  info: { title: "t", version: "1" },
  servers: [{ url: "https://api.acme.test" }],
  paths: { "/x/{a}/{b}": item },
  components: { parameters },
});
const read = (spec: unknown) => {
  const doc = normalize(spec, { hideExtensions: EXTS });
  const root = pruneSpec(spec, EXTS);
  const said = (id: string, where: "path" | "query" | "header") => doc.operationsById[id].parameters[where].map((p) => [p.name, p.description]);
  const everything = (id: string) => {
    const o = doc.operationsById[id];
    return JSON.stringify([o, buildPlaygroundSpec(o, doc, root), codeSamples(o, doc, root, "https://api.acme.test")]);
  };
  return { doc, root, said, everything };
};

test("an operation's parameter replaces the path's, in place, for that operation only", () => {
  const spec = specOf({
    parameters: [param("path", "a", "PATH_a"), param("path", "b", "PATH_b"), param("query", "q", "PATH_q"), param("header", "X-Trace", "PATH_h")],
    get: op("get", [param("query", "own", "OWN"), param("header", "x-trace", "OP_h"), param("query", "q", "OP_q"), param("path", "a", "OP_a")]),
    delete: op("del"),
  });
  const { said, doc, root, everything } = read(spec);
  assert.deepEqual(said("get", "path"), [["a", "OP_a"], ["b", "PATH_b"]]);
  assert.deepEqual(said("get", "query"), [["q", "OP_q"], ["own", "OWN"]]);
  // Header names ignore case.
  assert.deepEqual(said("get", "header"), [["x-trace", "OP_h"]]);
  assert.deepEqual(said("del", "path"), [["a", "PATH_a"], ["b", "PATH_b"]]);
  assert.deepEqual(said("del", "query"), [["q", "PATH_q"]]);
  const pg = buildPlaygroundSpec(doc.operationsById.get, doc, root);
  assert.deepEqual(pg.pathParams.map((p) => p.name), ["a", "b"]);
  assert.deepEqual(pg.queryParams.map((p) => p.name), ["q", "own"]);
  assert.doesNotMatch(everything("get"), /PATH_(a|q|h)/);
  assert.match(JSON.stringify(codeSamples(doc.operationsById.get, doc, root, "https://api.acme.test")), /OP_a-example/);
});

test("the same name in another place, or another case of a query name, is another parameter", () => {
  const { said } = read(specOf({ parameters: [param("query", "a", "Q"), param("query", "Page", "P")], get: op("get", [param("path", "a", "A"), param("query", "page", "p")]) }));
  assert.deepEqual(said("get", "path"), [["a", "A"]]);
  assert.deepEqual(said("get", "query"), [["a", "Q"], ["Page", "P"], ["page", "p"]]);
});

test("parameters are matched after their $refs are followed, on either side", () => {
  const { said } = read(
    specOf(
      { parameters: [{ $ref: "#/components/parameters/A" }, param("path", "b", "PATH_b")], get: op("get", [param("path", "a", "OP_a"), { $ref: "#/components/parameters/B" }]) },
      { A: param("path", "a", "REF_a"), B: param("path", "b", "REF_b") },
    ),
  );
  assert.deepEqual(said("get", "path"), [["a", "OP_a"], ["b", "REF_b"]]);
});

test("a visible parameter replaces the path's hidden one", () => {
  const spec = specOf({
    parameters: [param("path", "a", "SECRET_a", hidden), param("query", "q", "SECRET_q", hidden)],
    get: op("get", [param("path", "a", "OP_a"), param("query", "q", "OP_q")]),
    delete: op("del"),
  });
  const { doc, said, everything } = read(spec);
  assert.deepEqual(said("get", "path"), [["a", "OP_a"]]);
  assert.deepEqual(said("get", "query"), [["q", "OP_q"]]);
  assert.deepEqual(doc.operationsById.del.parameters.path, [{ name: "a", in: "path", required: true }]);
  assert.deepEqual(said("del", "query"), []);
  for (const id of ["get", "del"]) assert.doesNotMatch(everything(id), /SECRET_/);
  assert.deepEqual(hiddenPathParams(spec, EXTS), [{ name: "a", where: ["DELETE /x/{a}/{b}"] }]);
});

test("a hidden parameter replaces the path's visible one, and doesn't bring it back", () => {
  const spec = specOf(
    {
      parameters: [param("path", "a", "PATH_a"), param("query", "q", "PATH_q"), param("query", "r", "PATH_r"), param("header", "X-Trace", "PATH_h")],
      get: op("get", [param("path", "a", "SECRET_a", hidden), { $ref: "#/components/parameters/Q", ...hidden }, param("header", "x-trace", "SECRET_h", { schema: { type: "string", ...hidden } })]),
      delete: op("del"),
    },
    { Q: param("query", "q", "REF_q") },
  );
  const before = JSON.stringify(spec);
  const { doc, said, everything } = read(spec);
  assert.deepEqual(doc.operationsById.get.parameters, { path: [{ name: "a", in: "path", required: true }], query: [doc.operationsById.del.parameters.query[1]], header: [] });
  assert.doesNotMatch(everything("get"), /SECRET_|REF_q|PATH_(a|q|h)/);
  // The path's other operations keep its parameters.
  assert.deepEqual(said("del", "path"), [["a", "PATH_a"]]);
  assert.deepEqual(said("del", "query"), [["q", "PATH_q"], ["r", "PATH_r"]]);
  assert.deepEqual(said("del", "header"), [["X-Trace", "PATH_h"]]);
  assert.deepEqual(hiddenPathParams(spec, EXTS), [{ name: "a", where: ["GET /x/{a}/{b}"] }]);
  assert.equal(JSON.stringify(spec), before, "the spec given isn't changed");
});
