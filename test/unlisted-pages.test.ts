import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

// `unlisted: true`: the page is built, but nothing that lists pages names it.

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "markline-unlisted-")));
after(() => fs.rmSync(root, { recursive: true, force: true }));

const site = path.join(root, "site");
const files: Record<string, string> = {
  "markline.json": JSON.stringify({
    name: "t",
    seo: { metadataBase: "https://docs.acme.test" },
    navigation: { tabs: [{ label: "Docs", groups: [{ group: "Start", pages: [{ href: "/" }, { href: "/in-nav" }] }] }] },
  }),
  "docs/index.mdx": "---\ntitle: Hi\n---\n\nHi.\n",
  "docs/in-nav.mdx": "---\ntitle: In nav\nunlisted: true\n---\n\nSecretword.\n",
  "docs/guides/open.mdx": "---\ntitle: Open guide\n---\n\nOpen.\n",
  "docs/guides/second.mdx": "---\ntitle: Second guide\nunlisted: false\n---\n\nSecond.\n",
  "docs/guides/quiet.mdx": "---\ntitle: Quiet guide\nunlisted: true\n---\n\nSecretword.\n",
};
for (const [name, text] of Object.entries(files)) {
  fs.mkdirSync(path.dirname(path.join(site, name)), { recursive: true });
  fs.writeFileSync(path.join(site, name), text);
}

test("an unlisted page has its .md and is in no index, also when the sidebar links to it", () => {
  const cwd = path.join(root, "cwd");
  fs.mkdirSync(cwd);
  const script = path.join(import.meta.dirname, "..", "scripts", "build-search.mjs");
  const r = spawnSync(process.execPath, [script], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, MARKLINE_CONTENT: site, MARKLINE_CONFIG: path.join(site, "markline.json"), NODE_TEST_CONTEXT: "" },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout + r.stderr, /isn't a page/);

  const read = (file: string) => fs.readFileSync(path.join(cwd, "public", file), "utf8");
  for (const file of ["llms.txt", "llms-full.txt", "sitemap.xml", "guides/llms.txt"]) {
    assert.doesNotMatch(read(file), /in-nav|In nav|quiet|Quiet|Secretword/, file);
    assert.match(read(file), /Second guide|guides\/second/, file);
  }
  for (const file of ["in-nav.md", "guides/quiet.md"]) assert.match(read(file), /Secretword/);

  const fragments = path.join(cwd, "public", "pagefind", "fragment");
  const urls = fs
    .readdirSync(fragments)
    .map((f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(fragments, f))).toString("utf8").replace(/^pagefind_dcd/, "")).url)
    .sort();
  assert.deepEqual(urls, ["/", "/guides/open", "/guides/second"]);
});
