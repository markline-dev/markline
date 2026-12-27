import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createSite, filesUnder } from "./site-server";

// Images on a site built with MARKLINE_BASE_PATH: in a page and in a spec
// description, a path of the site gets the base path and other URLs don't.

const skip = process.platform === "win32" ? "builds are slow on Windows CI" : false;
const site = createSite();
let page = "";
let operation = "";

before(() => {
  if (skip) return;
  const body = [
    "![plain](/shots/plain.png)",
    "",
    '![captioned](/shots/captioned.png "A caption")',
    "",
    "![flagged](/shots/flagged.png#dark)",
    "",
    '<Image src="/shots/light.png" dark="/shots/dark.png" alt="pair" />',
    "",
    "![full](https://cdn.example.com/full.png)",
    "",
    "![host](//cdn.example.com/host.png)",
  ].join("\n");
  fs.writeFileSync(path.join(site.dir, "docs", "images.mdx"), `---\ntitle: Images\n---\n\n${body}\n`);
  fs.mkdirSync(path.join(site.dir, "api"), { recursive: true });
  fs.writeFileSync(
    path.join(site.dir, "api", "openapi.json"),
    JSON.stringify({
      openapi: "3.1.0",
      info: { title: "T", version: "1" },
      paths: { "/things": { get: { operationId: "listThings", summary: "List things", description: "See ![desc](/shots/desc.png)", responses: { "200": { description: "OK" } } } } },
    }),
  );
  site.build({ MARKLINE_BASE_PATH: "/base" });
  const files = filesUnder(path.join(site.dir, ".markline", ".next", "server", "app"));
  const read = (name: string) => fs.readFileSync(files.find((f) => f.endsWith(`${path.sep}${name}.html`))!, "utf8");
  page = read("images");
  operation = read("listThings");
});

after(() => site.destroy());

const srcs = (html: string) => [...html.matchAll(/<img[^>]*? src="([^"]*)"/g)].map((m) => m[1]);

test("images in a page get the base path, once; full URLs stay", { skip }, () => {
  assert.deepEqual(srcs(page), [
    "/base/shots/plain.png",
    "/base/shots/captioned.png",
    "/base/shots/flagged.png",
    "/base/shots/light.png",
    "/base/shots/dark.png",
    "https://cdn.example.com/full.png",
    "//cdn.example.com/host.png",
  ]);
});

test("an image in a spec description gets it too", { skip }, () => {
  assert.deepEqual(srcs(operation), ["/base/shots/desc.png"]);
});
