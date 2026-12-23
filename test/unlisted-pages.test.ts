import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

// `unlisted: true`: the page is built, but nothing that lists pages names it.

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "markline-unlisted-")));
after(() => fs.rmSync(root, { recursive: true, force: true }));

// Stands in for the AI provider, so ai-suggestions.json gets written.
const provider = http.createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { content: '["A question?"]' } }] }));
  });
});
provider.listen(0, "127.0.0.1");
await once(provider, "listening");
after(() => provider.close());
const providerUrl = `http://127.0.0.1:${(provider.address() as import("node:net").AddressInfo).port}/v1`;

const site = path.join(root, "site");
const files: Record<string, string> = {
  "markline.json": JSON.stringify({
    name: "t",
    seo: { metadataBase: "https://docs.acme.test" },
    ai: { enabled: true, suggestions: true, provider: "openai", baseUrl: providerUrl },
    versions: [{ id: "v2", label: "v2" }, { id: "v1", label: "v1" }],
    navigation: { tabs: [{ label: "Docs", groups: [{ group: "Start", pages: [{ href: "/" }, { href: "/in-nav" }] }] }] },
  }),
  "docs/index.mdx": "---\ntitle: Hi\n---\n\nHi.\n",
  "docs/in-nav.mdx": "---\ntitle: In nav\nunlisted: true\n---\n\nSecretword.\n",
  "docs/guides/open.mdx": "---\ntitle: Open guide\n---\n\nOpen.\n",
  "docs/guides/second.mdx": "---\ntitle: Second guide\nunlisted: false\n---\n\nSecond.\n",
  "docs/guides/quiet.mdx": "---\ntitle: Quiet guide\nunlisted: true\n---\n\nSecretword.\n",
  "docs/guides/quoted.mdx": "---\ntitle: Quoted guide\nunlisted: \"true\"\n---\n\nQuoted.\n",
  "docs/guides/yes.mdx": "---\ntitle: Yes guide\nunlisted: yes\n---\n\nYes.\n",
  "docs/hush/only.mdx": "---\ntitle: Only page\nunlisted: true\n---\n\nSecretword.\n",
  // Each version's copy is its own file: v1's quiet guide is unlisted, its loud one isn't.
  "v1/docs/guides/quiet.mdx": "---\ntitle: Quiet guide\nunlisted: true\n---\n\nSecretword.\n",
  "v1/docs/guides/loud.mdx": "---\ntitle: Loud guide\n---\n\nLoud.\n",
};
for (const [name, text] of Object.entries(files)) {
  fs.mkdirSync(path.dirname(path.join(site, name)), { recursive: true });
  fs.writeFileSync(path.join(site, name), text);
}

const cwd = path.join(root, "cwd");
fs.mkdirSync(cwd);
const script = path.join(import.meta.dirname, "..", "scripts", "build-search.mjs");
const child = spawn(process.execPath, [script], {
  cwd,
  env: {
    ...process.env,
    MARKLINE_CONTENT: site,
    MARKLINE_CONFIG: path.join(site, "markline.json"),
    MARKLINE_AI_KEY: "test-key",
    NODE_TEST_CONTEXT: "",
  },
});
let output = "";
child.stdout.on("data", (d) => (output += d));
child.stderr.on("data", (d) => (output += d));
const [status] = await once(child, "exit");
const read = (file: string) => fs.readFileSync(path.join(cwd, "public", file), "utf8");

test("an unlisted page has its .md and is in no index, also when the sidebar links to it", () => {
  assert.equal(status, 0, output);
  assert.doesNotMatch(output, /isn't a page/);

  for (const file of ["llms.txt", "llms-full.txt", "sitemap.xml", "guides/llms.txt"]) {
    assert.doesNotMatch(read(file), /in-nav|In nav|quiet|Quiet|hush|Only page|Secretword/, file);
    assert.match(read(file), /Second guide|guides\/second/, file);
  }
  // A folder whose pages are all unlisted has no llms.txt of its own.
  assert.equal(fs.existsSync(path.join(cwd, "public", "hush", "llms.txt")), false);
  for (const file of ["in-nav.md", "guides/quiet.md", "hush/only.md", "v1/guides/quiet.md"]) assert.match(read(file), /Secretword/, file);
  assert.deepEqual(Object.keys(JSON.parse(read("ai-suggestions.json"))).sort(), [
    "/",
    "/guides/open",
    "/guides/quoted",
    "/guides/second",
    "/guides/yes",
  ]);

  const fragments = path.join(cwd, "public", "pagefind", "fragment");
  const urls = fs
    .readdirSync(fragments)
    .map((f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(fragments, f))).toString("utf8").replace(/^pagefind_dcd/, "")).url)
    .sort();
  assert.deepEqual(urls, ["/", "/guides/open", "/guides/quoted", "/guides/second", "/guides/yes", "/v1/guides/loud"]);
});

test("a value other than true or false is a warning, and the page stays listed", () => {
  assert.match(output, /docs\/guides\/quoted\.mdx: unlisted is "true", not true or false/);
  assert.match(output, /docs\/guides\/yes\.mdx: unlisted is "yes", not true or false/);
  assert.doesNotMatch(output, /second\.mdx: unlisted/);
  assert.match(read("llms.txt"), /Quoted guide/);
});
