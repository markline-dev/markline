#!/usr/bin/env node
// Markline CLI — run a docs site from the consumer's own markline.json + content
// without forking the framework. The Next app ships inside this package; the
// CLI launches it pointed at the current working directory's content.

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { prepareWorkDir } from "./staging-folder.mjs";
import { depsDir, linkDeps, nextPackageJson } from "./deps.mjs";
import { loadSiteEnv } from "./site-env.mjs";
import { isLocalTemplate, printKept, scaffold } from "./scaffold.mjs";
import { stagePublic } from "./stage-public.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, ".."); // the Next app (this package root)
const CONTENT_DIR = process.cwd(); // the consumer's project
// Prefer a branded markline.json, fall back to docs.json (Mintlify-compatible).
const CONFIG_PATH = fs.existsSync(path.join(CONTENT_DIR, "markline.json"))
  ? path.join(CONTENT_DIR, "markline.json")
  : path.join(CONTENT_DIR, "docs.json");

// Next won't compile an app that lives inside node_modules, so we copy the app
// into a working dir in the consumer's project and run Next from there.
const WORK_DIR = path.join(CONTENT_DIR, ".markline");
const SEARCH_SCRIPT = path.join(WORK_DIR, "scripts", "build-search.mjs");
const STATS_SCRIPT = path.join(WORK_DIR, "scripts", "github-stats.mjs");
const TEMPLATE_DIR = path.join(APP_DIR, "templates", "init");

// App source to stage into WORK_DIR (everything Next needs except node_modules).
const APP_FILES = [
  "app", "components", "lib", "scripts",
  "next.config.mjs", "tailwind.config.ts", "postcss.config.mjs",
  "tsconfig.json", "next-env.d.ts", "package.json",
];

function resolveNextBin() {
  return path.join(path.dirname(nextPackageJson(APP_DIR)), "dist", "bin", "next");
}

/**
 * Stage the app into WORK_DIR (real files outside node_modules so Next compiles
 * them) and point its node_modules at the consumer's installed dependencies.
 */
function syncApp() {
  prepareWorkDir(WORK_DIR, APP_FILES, process.env.MARKLINE_DIST);
  for (const name of APP_FILES) {
    const src = path.join(APP_DIR, name);
    if (!fs.existsSync(src)) continue;
    const dest = path.join(WORK_DIR, name);
    fs.rmSync(dest, { recursive: true, force: true });
    fs.cpSync(src, dest, { recursive: true });
  }
  // Serve the consumer's own static assets (logo, favicon, images) from /public.
  const pub = path.join(CONTENT_DIR, "public");
  // Also when there's no public/ (any more): what an earlier run copied goes.
  stagePublic(pub, WORK_DIR);

  linkDeps(path.join(WORK_DIR, "node_modules"), depsDir(APP_DIR));
}

function readPkgVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(APP_DIR, "package.json"), "utf8")).version;
  } catch {
    return "0.0.0";
  }
}

function baseEnv(extra = {}) {
  return {
    ...process.env,
    MARKLINE_CONTENT: CONTENT_DIR,
    MARKLINE_CONFIG: CONFIG_PATH,
    // The project's own public/, so the build never writes over a file there
    // (scripts/site-files.mjs). Only ever set here, not from an env file.
    MARKLINE_SITE_PUBLIC: path.join(CONTENT_DIR, "public"),
    ...extra,
  };
}

function run(cmd, args, { env = baseEnv(), cwd = APP_DIR } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, env, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(cmd)} exited with code ${code}`))));
  });
}

/** Run the Next CLI via `node <next-bin>` from the staged WORK_DIR. */
function runNext(args, opts = {}) {
  return run(process.execPath, [resolveNextBin(), ...args], { cwd: WORK_DIR, ...opts });
}

/**
 * Next runs from the staged app, so `markline dev ./docs` would look for
 * .markline/docs. The content is always the current directory; say so rather
 * than let Next fail on a path the user never wrote.
 */
function refusePositional(cmd, args) {
  if (!args[0] || args[0].startsWith("-")) return;
  console.error(`\n  markline ${cmd} doesn't take "${args[0]}". Run it from your docs folder.\n`);
  process.exit(1);
}

function requireConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error(
      `\n  No markline.json (or docs.json) found in ${CONTENT_DIR}.\n  Run \`markline init\` to scaffold a new docs project here.\n`,
    );
    process.exit(1);
  }
}

async function buildSearch(env) {
  await run(process.execPath, [SEARCH_SCRIPT], { env, cwd: WORK_DIR });
}

/**
 * Resolve `--template <spec>` to its folder, mirroring lib/templates.ts: a
 * "./path" is relative to where `init` runs, "@scope/name" or
 * "markline-template-*" is an installed npm package, anything else is a
 * built-in under lib/templates.
 */
function resolveTemplateForInit(spec) {
  let dir;
  if (isLocalTemplate(spec)) {
    dir = path.resolve(CONTENT_DIR, spec);
  } else if (spec.startsWith("@") || spec.startsWith("markline-template-")) {
    try {
      dir = path.dirname(createRequire(path.join(CONTENT_DIR, "package.json")).resolve(`${spec}/template.json`));
    } catch {
      console.error(`  Template "${spec}" is not installed. Run \`npm install ${spec}\` first.`);
      process.exit(1);
    }
  } else {
    dir = path.join(APP_DIR, "lib", "templates", spec);
  }
  if (!fs.existsSync(path.join(dir, "template.json"))) {
    const builtins = fs.readdirSync(path.join(APP_DIR, "lib", "templates")).join(", ");
    console.error(`  Template "${spec}" not found. Built-in templates: ${builtins}.`);
    process.exit(1);
  }
  return dir;
}

/** Pull `--template <spec>` (or `--template=<spec>`) out of the arg list. */
function takeTemplateFlag(args) {
  const rest = [];
  let spec;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--template" || a === "-t") spec = args[++i];
    else if (a.startsWith("--template=")) spec = a.slice("--template=".length);
    else rest.push(a);
  }
  if (spec === undefined && (args.includes("--template") || args.includes("-t"))) {
    console.error("  --template needs a value, e.g. --template paper");
    process.exit(1);
  }
  return { spec, rest };
}

const COMMANDS = {
  async init(rawArgs) {
    const { spec, rest: args } = takeTemplateFlag(rawArgs);
    const tplDir = spec ? resolveTemplateForInit(spec) : undefined;
    const target = args[0] ? path.resolve(CONTENT_DIR, args[0]) : CONTENT_DIR;
    if (!fs.existsSync(TEMPLATE_DIR)) {
      console.error(`  Template directory missing: ${TEMPLATE_DIR}`);
      process.exit(1);
    }
    if (fs.existsSync(path.join(target, "markline.json")) || fs.existsSync(path.join(target, "docs.json"))) {
      console.error(`  A markline.json/docs.json already exists in ${target} — refusing to overwrite.`);
      process.exit(1);
    }
    const result = scaffold(target, { initDir: TEMPLATE_DIR, spec, tplDir });
    const rel = path.relative(CONTENT_DIR, target) || ".";
    console.log(`\n  Created a Markline docs project in ${rel}${spec ? ` using the "${spec}" template` : ""}\n`);
    printKept(result);
    console.log(`  Next steps:`);
    if (rel !== ".") console.log(`    cd ${rel}`);
    if (result.install) console.log(`    ${result.install}`);
    console.log(`    ${result.dev}\n`);
  },

  async dev(args) {
    refusePositional("dev", args);
    requireConfig();
    syncApp();
    // GitHub stars for the first paint; never stops dev starting.
    await run(process.execPath, [STATS_SCRIPT], { env: baseEnv(), cwd: WORK_DIR }).catch(() => {});
    await runNext(["dev", ...args], { env: baseEnv() });
  },

  async build(args) {
    refusePositional("build", args);
    requireConfig();
    syncApp();
    const env = baseEnv();
    await buildSearch(env);
    await runNext(["build", ...args], { env });
  },

  async start(args) {
    refusePositional("start", args);
    requireConfig();
    syncApp();
    await runNext(["start", ...args], { env: baseEnv() });
  },

  async export(args) {
    if (args.length) console.error(`  markline export takes no flags; ignoring: ${args.join(" ")}`);
    requireConfig();
    syncApp();
    const env = baseEnv({ MARKLINE_EXPORT: "1" });
    await buildSearch(env);
    await runNext(["build"], { env });
    // Next writes the static site to its output folder; move it into the consumer's project.
    const from = path.resolve(WORK_DIR, process.env.MARKLINE_DIST || "out");
    const to = path.join(CONTENT_DIR, "out");
    if (!fs.existsSync(from)) {
      throw new Error(`The build left no static site at ${from}.`);
    }
    fs.rmSync(to, { recursive: true, force: true });
    fs.cpSync(from, to, { recursive: true });
    fs.rmSync(from, { recursive: true, force: true });
    console.log(`\n  Static site exported to ${path.join(CONTENT_DIR, "out")}\n`);
  },

  version() {
    console.log(`markline ${readPkgVersion()}`);
  },

  help() {
    console.log(`
  Markline — open-source documentation framework

  Usage: markline <command>

  Commands:
    init [dir]   Scaffold a new docs project (markline.json + sample content)
                 --template <name>  start from a template (built-in name, ./path or npm package)
    dev          Start the dev server against ./markline.json
    build        Build a production server bundle (Docker / Vercel / start)
    start        Serve a production build
                 dev, build and start pass extra flags to Next, e.g. dev -p 3001
    export       Build a static HTML site into ./out (any CDN / Pages / S3)
    version      Print the Markline version
    help         Show this help

  Content lives in the current directory: markline.json, docs/*.mdx, api/openapi.json (or .yaml, .yml)
`);
  },
};

async function main() {
  const [cmd = "help", ...args] = process.argv.slice(2);
  const handler = COMMANDS[cmd] ?? (cmd === "--version" || cmd === "-v" ? COMMANDS.version : null) ?? (cmd === "--help" || cmd === "-h" ? COMMANDS.help : null);
  if (!handler) {
    console.error(`  Unknown command: ${cmd}\n`);
    COMMANDS.help();
    process.exit(1);
  }
  try {
    if (["dev", "build", "start", "export"].includes(cmd)) loadSiteEnv(APP_DIR, CONTENT_DIR, WORK_DIR, cmd === "dev");
    await handler(args);
  } catch (err) {
    console.error(`\n  ${err instanceof Error ? err.message : err}\n`);
    process.exit(1);
  }
}

main();
