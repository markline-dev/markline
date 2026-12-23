// Project scaffolding shared by `markline init` and `npm create @markline`.
// Dependency-free: @markline/create copies this file in at publish time.
//
// The folder may already hold a project. Every file is worked out first, then
// only the ones that aren't there yet are written: nothing that was there is
// replaced, edited or deleted.

import fs from "node:fs";
import path from "node:path";

/** Every file under `dir`, as paths from it with forward slashes. */
function filesUnder(dir, skip = () => false, rel = "") {
  return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((entry) => {
    const p = rel ? `${rel}/${entry.name}` : entry.name;
    if (skip(entry.name)) return [];
    return entry.isDirectory() ? filesUnder(dir, skip, p) : [p];
  });
}

/** `filesUnder` for a folder of the user's, which may not be there. */
function ownFiles(target, name) {
  const dir = path.join(target, name);
  if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  return filesUnder(dir, (n) => n.startsWith(".") || n === "node_modules").map((f) => `${name}/${f}`).sort();
}

export function isLocalTemplate(spec) {
  return spec.startsWith("./") || spec.startsWith("../") || path.isAbsolute(spec);
}

const SAMPLE_SPEC = "api/openapi.json";
const isOpenApi = (f) => /^api\/openapi\.(json|ya?ml)$/.test(f);
const isSpec = (f) => /^api\/(openapi|asyncapi)\.(json|ya?ml)$/.test(f);

/** The URL a page file is served at: docs/a.mdx and docs/a/index.mdx are both /a. */
const pageUrl = (f) => (/^docs\/.+\.mdx$/.test(f) ? `/${f.slice("docs/".length, -".mdx".length)}`.replace(/\/index$/, "") || "/" : undefined);

/** Every `href` in a config's navigation. */
function navHrefs(node) {
  if (!node || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([k, v]) => (k === "href" && typeof v === "string" ? [v.replace(/\/index$/, "") || "/"] : navHrefs(v)));
}

/** A folder we need is something else (a file, a broken link): stop before writing anything. */
function refuseBlockedFolders(target, files) {
  const dirs = new Set([""]);
  for (const f of files) for (let d = path.posix.dirname(f); d !== "."; d = path.posix.dirname(d)) dirs.add(d);
  for (const d of dirs) {
    const p = path.join(target, d);
    if (!fs.lstatSync(p, { throwIfNoEntry: false })) continue;
    if (!fs.statSync(p, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`${p} isn't a folder, and the new project needs one there. Nothing was written.`);
  }
}

/**
 * Write a new project into `target`: the default starter from `initDir`, with
 * a template's starter files in place of the matching ones and `"template"`
 * recorded in markline.json. `spec` is what the user typed; `tplDir` is where
 * it resolved. `name` is for package.json, if this writes it.
 *
 * Returns what was `kept` (the user's files where the starter has its own),
 * `notes` on what they need to do for the result to work, and the commands to
 * `install` and run (`dev`) it.
 */
export function scaffold(target, { initDir, spec, tplDir, name }) {
  // path → where it's copied from. npm won't publish a file named .gitignore,
  // so it ships as _gitignore.
  const files = new Map(filesUnder(initDir).map((f) => [f === "_gitignore" ? ".gitignore" : f, path.join(initDir, f)]));
  const starter = tplDir && path.join(tplDir, "starter");
  if (starter && fs.existsSync(starter)) {
    const own = filesUnder(starter);
    for (const f of own) files.set(f, path.join(starter, f));
    // The sample spec is JSON, which is read before YAML.
    if (own.some(isOpenApi) && !own.includes(SAMPLE_SPEC)) files.delete(SAMPLE_SPEC);
    // A starter with its own navigation and no API tab (a help center, say)
    // doesn't want the sample spec: Markline builds an API reference whenever
    // there's one, and nothing would link to it.
    if (own.includes("markline.json") && !own.some((f) => f.startsWith("api/"))) {
      const tabs = JSON.parse(fs.readFileSync(path.join(starter, "markline.json"), "utf8")).navigation?.tabs ?? [];
      if (!tabs.some((t) => t.openapi)) for (const f of [...files.keys()]) if (f.startsWith("api/")) files.delete(f);
    }
  }

  const ownDocs = ownFiles(target, "docs");
  const ownSpecs = ownFiles(target, "api").filter(isSpec);
  const ownSpec = ownSpecs[0];
  const kept = [];
  // Our spec would mix with theirs, or be read instead of it.
  if (ownSpec) for (const f of [...files.keys()]) if (isSpec(f) && files.delete(f)) kept.push(...ownSpecs);
  // docs/a.mdx is read before docs/a/index.mdx, so adding one can hide the
  // other; and docs/QuickStart.mdx is docs/quickstart.mdx where case doesn't
  // count (macOS, Windows), and beside it where it does.
  const ownPages = new Map(ownDocs.filter(pageUrl).map((f) => [pageUrl(f).toLowerCase(), f]));
  const caseOnly = [];
  for (const f of [...files.keys()]) {
    const mine = ownPages.get(pageUrl(f)?.toLowerCase());
    if (!mine) continue;
    files.delete(f);
    kept.push(mine);
    if (pageUrl(mine) !== pageUrl(f)) caseOnly.push([mine, pageUrl(f)]);
  }

  // The two files that aren't copied as they are, when something in them changes.
  const contents = new Map();
  const cfg = JSON.parse(fs.readFileSync(files.get("markline.json"), "utf8"));
  // The sample's api.baseUrl would be used over the servers in their spec.
  if (ownSpec && cfg.api) delete cfg.api.baseUrl;
  if (tplDir) contents.set("markline.json", withTemplate(cfg, target, spec, tplDir));
  else if (ownSpec) contents.set("markline.json", cfg);
  const pkg = JSON.parse(fs.readFileSync(files.get("package.json"), "utf8"));
  if (name) contents.set("package.json", { ...pkg, name });

  refuseBlockedFolders(target, files.keys());
  const written = new Set();
  const folders = [];
  // markline.json last: it marks the project as made, so a run that stops
  // partway can be run again, and adds only what's still missing.
  for (const f of [...files.keys()].sort((a, b) => (a === "markline.json") - (b === "markline.json"))) {
    const src = files.get(f);
    const to = path.join(target, f);
    const data = contents.has(f) ? JSON.stringify(contents.get(f), null, 2) + "\n" : fs.readFileSync(src);
    try {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      // "wx" creates the file or fails; it never opens one that's there.
      fs.writeFileSync(to, data, { flag: "wx", mode: fs.statSync(src).mode });
      written.add(f);
    } catch (err) {
      if (err.code !== "EEXIST") throw stopped(f, err, written);
      const there = onDisk(target, f);
      if (fs.statSync(to, { throwIfNoEntry: false })?.isDirectory()) folders.push(there);
      else kept.push(there);
    }
  }

  return { kept: [...new Set(kept)].sort(), ...advise(target, { cfg, pkg, files, written, ownDocs, ownSpec, caseOnly, folders }) };
}

/** `f` as it's named in `target`, where case may not count: docs/QuickStart.mdx for docs/quickstart.mdx. */
function onDisk(target, f) {
  const parts = f.split("/");
  let dir = target;
  return parts
    .map((part) => {
      let names = [];
      try {
        names = fs.readdirSync(dir);
      } catch {}
      const name = names.includes(part) ? part : (names.find((n) => n.toLowerCase() === part.toLowerCase()) ?? part);
      dir = path.join(dir, name);
      return name;
    })
    .join("/");
}

/** A write that failed for a reason other than the file being there. */
function stopped(f, err, written) {
  const done = written.size ? `Written before it stopped: ${some([...written].sort())}.` : "Nothing was written.";
  return new Error(`Couldn't write ${f} (${err.code ?? err.message}). ${done}\n  Nothing that was there was changed; once it's fixed, run it again: it adds only what's missing.`);
}

/** `cfg` with the template recorded. */
function withTemplate(cfg, target, spec, tplDir) {
  // A local path is rewritten relative to the new markline.json, since that's
  // what it resolves against at build time.
  const relDir = path.relative(target, tplDir).split(path.sep).join("/");
  const template = isLocalTemplate(spec) ? (relDir.startsWith("../") ? relDir : `./${relDir}`) : spec;
  const { name, ...rest } = cfg;
  // The default starter ships its own colours and appearance; with a template
  // those would override it (user config wins), so the new project would never
  // look like the template. Keep only the logo.
  if (rest.theme) rest.theme = rest.theme.logo ? { logo: rest.theme.logo } : undefined;
  return { name, template, ...rest };
}

const some = (list, max = 8) => list.slice(0, max).join(", ") + (list.length > max ? ` and ${list.length - max} more` : "");

/** What the user has to do for the new files to work beside the ones they had. */
function advise(target, { cfg, pkg, files, written, ownDocs, ownSpec, caseOnly, folders }) {
  const notes = [];
  const listed = new Set(navHrefs(cfg.navigation));
  const pages = ownDocs.filter(pageUrl);
  const clashing = new Set(caseOnly.map(([mine]) => mine));
  for (const [mine, url] of caseOnly) {
    notes.push(`${mine} is the page at ${pageUrl(mine)}, but markline.json links to ${url}.\nWhere case counts (Linux, most hosts) that link finds no page: rename the file or change the link.`);
  }
  if (folders.length) notes.push(`Not added, since a folder of yours has the name: ${some(folders.sort())}.`);
  const unlisted = pages.filter((f) => !listed.has(pageUrl(f)) && !clashing.has(f));
  const samples = [...written].filter(pageUrl);
  if (unlisted.length) notes.push(`Your pages not in the sidebar yet: ${some(unlisted)}.\nAdd them to "navigation" in markline.json.`);
  if (pages.length && samples.length) notes.push(`Sample pages added to your docs: ${some(samples)}.\nDelete any you don't want, with their links in markline.json.`);
  const md = ownDocs.filter((f) => /\.(md|markdown)$/i.test(f));
  if (md.length) notes.push(`Not shown as pages, since Markline reads .mdx: ${some(md)}.\nRename the ones you want on the site.`);

  if (ownSpec && !(cfg.navigation?.tabs ?? []).some((t) => t.openapi)) {
    notes.push(
      `Nothing links to the API reference for your ${ownSpec}. Add a tab to "navigation" in markline.json:\n` +
        `  { "id": "api-reference", "label": "API reference", "href": "/api-reference", "match": ["/api-reference"], "openapi": true }`,
    );
  }

  let install = "npm install";
  let dev = "npm run dev";
  if (!written.has("package.json") && !folders.includes("package.json")) {
    let own;
    try {
      own = JSON.parse(fs.readFileSync(path.join(target, "package.json"), "utf8"));
    } catch {}
    if (!own || typeof own !== "object") {
      // npm can't install into it until it's fixed.
      const deps = Object.keys(pkg.dependencies ?? {});
      notes.push(`Your package.json couldn't be read as JSON, so npm can't use it. Fix it, then run: npm install ${deps.join(" ")}`);
      return { notes, install: undefined, dev: "npx markline dev" };
    }
    const scripts = own.scripts ?? {};
    const runs = (cmd) => Object.keys(scripts).find((s) => String(scripts[s]).includes(cmd));
    const deps = Object.keys(pkg.dependencies ?? {}).filter((d) => !own.dependencies?.[d] && !own.devDependencies?.[d]);
    if (deps.length) install = `npm install ${deps.join(" ")}`;
    const missing = Object.entries(pkg.scripts ?? {}).filter(([, cmd]) => !runs(cmd));
    if (missing.length) {
      const line = ([s, cmd]) => `  "${s in scripts ? `docs:${s}` : s}": "${cmd}"`;
      notes.push(`Your package.json doesn't run Markline. Add to its "scripts":\n${missing.map(line).join(",\n")}`);
    }
    const script = runs("markline dev");
    dev = script ? `npm run ${script}` : "npx markline dev";
  }

  if (!written.has(".gitignore") && fs.statSync(path.join(target, ".gitignore"), { throwIfNoEntry: false })?.isFile()) {
    const entries = (file) => fs.readFileSync(file, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    const bare = (l) => l.replace(/^\/|\/$/g, "");
    const own = entries(path.join(target, ".gitignore")).map(bare);
    const missing = entries(files.get(".gitignore")).filter((l) => !own.includes(bare(l)));
    if (missing.length) notes.push(`Your .gitignore doesn't cover what Markline builds. Add:\n${missing.map((l) => `  ${l}`).join("\n")}`);
  }
  return { notes, install, dev };
}

/** Say what was kept and what's left to do. */
export function printKept({ kept, notes }, log = console.log) {
  const indent = (s) => s.replace(/\n/g, "\n    ");
  if (kept.length) log(`  Kept your own files, unchanged:\n${kept.map((f) => `    ${f}`).join("\n")}\n`);
  if (notes.length) log(`  To finish:\n${notes.map((n) => `  - ${indent(n)}`).join("\n")}\n`);
}
