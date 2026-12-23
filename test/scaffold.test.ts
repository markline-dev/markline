import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// `markline init` and `npm create @markline` in a folder that may already hold
// a project: nothing that was there is replaced, edited or deleted.

const REPO = path.join(import.meta.dirname, "..");
const INIT = path.join(REPO, "templates", "init");
const HELP = path.join(REPO, "lib", "templates", "help-center", "starter");
type Files = Record<string, string>;

const read = (dir: string, f: string) => fs.readFileSync(path.join(dir, f), "utf8");
const json = (dir: string, f: string) => JSON.parse(read(dir, f));
const has = (dir: string, f: string) => fs.existsSync(path.join(dir, f));
const all = (dir: string) => (fs.readdirSync(dir, { recursive: true }) as string[]).map((f) => f.split(path.sep).join("/")).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort();

const COMMANDS = {
  init: (dir: string, args: string[]) => spawnSync(process.execPath, [path.join(REPO, "bin", "markline.mjs"), "init", ...args], { cwd: dir, encoding: "utf8" }),
  create: (dir: string, args: string[]) => spawnSync(process.execPath, [path.join(REPO, "create", "index.mjs"), ...args], { cwd: dir, encoding: "utf8" }),
};
type Command = keyof typeof COMMANDS;

/** Run `command` in a folder holding `files`, and check every one is as it was. */
function run(t: { after: (fn: () => void) => void }, command: Command, files: Files, args: string[] = [], before?: (dir: string) => void) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "markline-scaffold-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "my-site");
  fs.mkdirSync(dir);
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), body);
  }
  before?.(dir);
  const r = COMMANDS[command](dir, args);
  for (const [f, body] of Object.entries(files)) assert.equal(read(dir, f), body, `${f} is unchanged`);
  return { dir, status: r.status, out: r.stdout + r.stderr, again: () => COMMANDS[command](dir, args) };
}

const TEMPLATES = { "no template": [], "help-center": ["--template", "help-center"] };
for (const command of ["init", "create"] as const) {
  for (const [label, args] of Object.entries(TEMPLATES)) {
    const starter = label === "help-center" ? HELP : INIT;

    test(`${command}, ${label}: an empty folder gets the whole starter, and nothing to fix`, (t) => {
      const { dir, status, out } = run(t, command, {}, args);
      assert.equal(status, 0, out);
      assert.equal(read(dir, "docs/index.mdx"), read(starter, "docs/index.mdx"), "the template's page replaces the default one");
      assert.equal(has(dir, "api"), label === "no template", "a help center drops the sample API");
      assert.equal(json(dir, "markline.json").template, label === "no template" ? undefined : "help-center");
      if (label === "no template") assert.equal(read(dir, "markline.json"), read(INIT, "markline.json"), "copied as it is");
      assert.equal(json(dir, "package.json").name, command === "create" ? "my-site" : "my-docs");
      assert.ok(has(dir, ".gitignore") && !has(dir, "_gitignore"));
      assert.doesNotMatch(out, /Kept|To finish/);
      assert.match(out, /npm install\n\s+npm run dev/);
    });

    test(`${command}, ${label}: every file already there stays as it was, and is named`, (t) => {
      // One of the user's for every file either starter has, but the config.
      const starterFiles = [...new Set([...all(INIT), ...all(HELP)])].map((f) => (f === "_gitignore" ? ".gitignore" : f)).filter((f) => f !== "markline.json");
      const mine = Object.fromEntries(starterFiles.map((f) => [f, `mine: ${f}\n`]));
      const { dir, status, out } = run(t, command, { ...mine, "api/operations/a.mdx": "mine\n", "notes.txt": "mine\n" }, args);
      assert.equal(status, 0, out);
      assert.deepEqual(all(dir), [...starterFiles, "api/operations/a.mdx", "markline.json", "notes.txt"].sort(), "and only the config is new");
      const kept = out.slice(out.indexOf("Kept"), out.indexOf("To finish"));
      for (const f of ["docs/index.mdx", "docs/quickstart.mdx", "package.json", "Dockerfile", ".gitignore", ".github/workflows/deploy.yml"]) assert.ok(kept.includes(`    ${f}\n`), `${f} in ${kept}`);
    });

    test(`${command}, ${label}: a project's own docs, spec and package.json, and what's left to do`, (t) => {
      const pkg = JSON.stringify({ name: "theirs", scripts: { dev: "vite", docs: "markline export" } });
      const { dir, status, out } = run(
        t,
        command,
        { "docs/index.mdx": "mine\n", "docs/guide.mdx": "mine\n", "docs/old.md": "mine\n", "api/openapi.json": "{}", "package.json": pkg, ".gitignore": "node_modules\n" },
        args,
      );
      assert.equal(status, 0, out);
      assert.ok(has(dir, "docs/quickstart.mdx"), "what was missing is added");
      assert.match(out, /not in the sidebar yet: docs\/guide\.mdx\.\n/);
      assert.match(out, /Sample pages added to your docs: .*docs\/quickstart\.mdx/);
      assert.match(out, /Markline reads \.mdx: docs\/old\.md\./);
      assert.match(out, /"docs:dev": "markline dev",\n\s+"build": "markline build",\n\s+"start": "markline start"\n/, "a script name they use is left to them, and one they have isn't asked for");
      assert.match(out, /\.gitignore doesn't cover.*\n\s+\/\.markline\n\s+\/out\n/);
      assert.match(out, /npm install @markline\/markline\n\s+npx markline dev/);
      assert.equal(json(dir, "markline.json").api?.baseUrl, undefined, "the sample's server isn't used over their spec's");
      assert.equal(/Nothing links to the API reference for your api\/openapi\.json/.test(out), label === "help-center");
    });
  }

  test(`${command}: a project set up for Markline has nothing to fix`, (t) => {
    const pkg = JSON.stringify({ scripts: { docs: "markline dev -p 4000", b: "markline build", s: "markline start", e: "markline export" }, devDependencies: { "@markline/markline": "*" } });
    const { out } = run(t, command, { "package.json": pkg, ".gitignore": "node_modules/\n.markline/\nout\n" });
    assert.doesNotMatch(out, /To finish/);
    assert.match(out, /npm install\n\s+npm run docs\n/);
  });

  test(`${command}: a new page or spec never hides one of theirs`, (t) => {
    // docs/quickstart.mdx is read before docs/quickstart/index.mdx, and JSON before YAML.
    for (const spec of ["api/openapi.yaml", "api/openapi.yml", "api/asyncapi.yaml", "api/asyncapi.json"]) {
      const { dir, out } = run(t, command, { "docs/quickstart/index.mdx": "mine\n", [spec]: "{}\n" });
      assert.ok(!has(dir, "docs/quickstart.mdx"), out);
      assert.deepEqual(fs.readdirSync(path.join(dir, "api")), [path.basename(spec)]);
      assert.ok(out.includes("    docs/quickstart/index.mdx\n") && out.includes(`    ${spec}\n`), out);
    }
  });

  test(`${command}: their openapi.json stays when a YAML spec is beside it`, (t) => {
    // The sample JSON gives way to a YAML spec; a JSON of theirs doesn't.
    for (const args of Object.values(TEMPLATES)) {
      const { dir, status } = run(t, command, { "api/openapi.json": "{}", "api/openapi.yaml": "openapi: 3.1.0\n" }, args);
      assert.equal(status, 0);
      assert.deepEqual(fs.readdirSync(path.join(dir, "api")), ["openapi.json", "openapi.yaml"]);
    }
  });

  test(`${command}: a file or broken link where a folder goes stops it before it writes`, (t) => {
    const { dir, status, out } = run(t, command, { docs: "a file\n" });
    assert.equal(status, 1);
    assert.match(out, /docs isn't a folder.*Nothing was written/);
    assert.deepEqual(all(dir), ["docs"]);
    if (process.platform === "win32") return;
    const linked = run(t, command, {}, [], (d) => fs.symlinkSync(path.join(d, "..", "missing"), path.join(d, "api")));
    assert.equal(linked.status, 1);
    assert.match(linked.out, /api isn't a folder.*Nothing was written/);
    assert.deepEqual(fs.readdirSync(linked.dir), ["api"]);
  });

  const asRoot = process.getuid?.() === 0;
  test(`${command}: a file it can't write stops it, says what it wrote, and it can run again`, { skip: process.platform === "win32" || asRoot ? "permissions" : false }, (t) => {
    const { dir, status, out, again } = run(t, command, { "docs/guide.mdx": "mine\n" }, [], (d) => fs.chmodSync(path.join(d, "docs"), 0o555));
    assert.equal(status, 1, out);
    assert.match(out, /Couldn't write docs\/\S+ \(EACCES\)\. Written before it stopped: .*Dockerfile/);
    assert.match(out, /run it again: it adds only what's missing/);
    assert.doesNotMatch(out, /Kept|Created/, "a failed write isn't something it kept");
    assert.ok(!has(dir, "markline.json"), "written last, so running it again isn't refused");
    fs.chmodSync(path.join(dir, "docs"), 0o755);
    const r = again();
    assert.equal(r.status, 0, r.stderr);
    assert.ok(has(dir, "markline.json") && has(dir, "docs/index.mdx"));
    assert.match(r.stdout, /Kept your own files[^]*    Dockerfile\n/, "what the first run wrote is now there, and stays");
  });

  test(`${command}: markline.json is written last, so a run that stops can be run again`, (t) => {
    const { dir } = run(t, command, {});
    const time = (f: string) => fs.statSync(path.join(dir, f), { bigint: true }).mtimeNs;
    for (const f of all(dir)) assert.ok(time(f) <= time("markline.json"), `${f} after markline.json`);
  });

  // Where case doesn't count (macOS, Windows), the folder says which name it has.
  const probe = fs.mkdtempSync(path.join(os.tmpdir(), "markline-case-"));
  fs.writeFileSync(path.join(probe, "a"), "");
  const caseBlind = fs.existsSync(path.join(probe, "A"));
  fs.rmSync(probe, { recursive: true, force: true });
  test(`${command}: a file kept where case doesn't count is named as it is`, { skip: caseBlind ? false : "case counts here" }, (t) => {
    const { out } = run(t, command, { dockerfile: "mine\n" });
    assert.match(out, /Kept your own files[^]*    dockerfile\n/);
    assert.doesNotMatch(out, /    Dockerfile\n/);
  });

  test(`${command}: a package.json that isn't JSON is said so, and npm isn't suggested`, (t) => {
    const { out, status } = run(t, command, { "package.json": "{ not json" });
    assert.equal(status, 0, out);
    assert.match(out, /package\.json couldn't be read as JSON, so npm can't use it\. Fix it, then run: npm install @markline\/markline/);
    assert.match(out, /Next steps:\n(\s+cd .*\n)?\s+npx markline dev\n/);
    assert.doesNotMatch(out, /Next steps:[^]*npm install/);
  });

  test(`${command}: a page differing only in case is theirs, named as it is, with the mismatch said`, (t) => {
    const { dir, out } = run(t, command, { "docs/QuickStart.mdx": "mine\n" });
    assert.ok(!all(dir).includes("docs/quickstart.mdx"), "no second page beside it where case counts");
    assert.match(out, /Kept your own files[^]*    docs\/QuickStart\.mdx\n/);
    assert.match(out, /docs\/QuickStart\.mdx is the page at \/QuickStart, but markline\.json links to \/quickstart\./);
    assert.doesNotMatch(out, /not in the sidebar/);
  });

  test(`${command}: a folder with a file's name, a .gitignore folder, and two specs are each said right`, (t) => {
    const { out } = run(t, command, { "Dockerfile/x": "mine\n", "docs/index.mdx/x": "mine\n", ".gitignore/x": "mine\n", "api/openapi.yaml": "openapi: 3.1.0\n", "api/asyncapi.yaml": "asyncapi: 3.0.0\n" });
    assert.match(out, /Not added, since a folder of yours has the name: \.gitignore, Dockerfile, docs\/index\.mdx\./);
    const kept = out.slice(out.indexOf("Kept"), out.indexOf("To finish"));
    assert.doesNotMatch(kept, /Dockerfile|index\.mdx|gitignore/);
    assert.match(kept, /    api\/asyncapi\.yaml\n    api\/openapi\.yaml\n/);
    assert.doesNotMatch(out, /\.gitignore doesn't cover/);
  });

  test(`${command}: a link is kept, and what it points at isn't written to`, { skip: process.platform === "win32" }, (t) => {
    const { dir } = run(t, command, {});
    for (const f of all(dir)) fs.rmSync(path.join(dir, f));
    const outside = path.join(path.dirname(dir), "outside.json");
    fs.symlinkSync(outside, path.join(dir, "package.json")); // nothing there yet
    const r = COMMANDS[command](dir, []);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(fs.existsSync(outside), false);
    assert.ok(fs.lstatSync(path.join(dir, "package.json")).isSymbolicLink());
  });

  test(`${command}: a folder with a markline.json or docs.json is refused, untouched`, (t) => {
    for (const f of ["markline.json", "docs.json"]) {
      const { dir, status } = run(t, command, { [f]: "{}" });
      assert.equal(status, 1);
      assert.deepEqual(all(dir), [f]);
    }
  });
}

test("a template's own spec and package.json replace the starter's, but never the user's", (t) => {
  const tpl: Files = {
    "../tpl/template.json": '{"name":"tpl"}',
    "../tpl/starter/api/openapi.yaml": "openapi: 3.1.0\n",
    "../tpl/starter/package.json": JSON.stringify({ name: "x", scripts: { dev: "markline dev" }, dependencies: { "@markline/markline": "*", extra: "*" } }),
  };
  const args = ["--template", "../tpl"];
  const fresh = run(t, "create", tpl, args);
  assert.deepEqual(fs.readdirSync(path.join(fresh.dir, "api")), ["openapi.yaml"], "the sample JSON would be read first");
  assert.ok(json(fresh.dir, "package.json").dependencies.extra);
  assert.equal(json(fresh.dir, "markline.json").template, "../tpl");

  const theirs = run(t, "create", { ...tpl, "api/openapi.json": "{}", "package.json": "{}" }, args);
  assert.deepEqual(fs.readdirSync(path.join(theirs.dir, "api")), ["openapi.json"]);
  assert.match(theirs.out, /npm install @markline\/markline extra\n/);
});
