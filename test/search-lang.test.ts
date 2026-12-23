import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { htmlLang } from "../lib/lang.ts";

type SearchLang = (config?: object) => string;

async function load(): Promise<SearchLang> {
  const modulePath = "../scripts/search-lang.mjs";
  return ((await import(modulePath)) as unknown as { searchLang: SearchLang }).searchLang;
}

const locale = (id: string) => ({ id, label: id });

test("searchLang falls back to English", async () => {
  const searchLang = await load();
  assert.equal(searchLang(), "en");
  assert.equal(searchLang({}), "en");
  assert.equal(searchLang({ lang: "  " }), "en");
  assert.equal(searchLang({ lang: "not a tag" }), "en");
  assert.equal(searchLang({ lang: 42 }), "en");
});

test("searchLang uses the site's lang", async () => {
  const searchLang = await load();
  assert.equal(searchLang({ lang: "es" }), "es");
  assert.equal(searchLang({ lang: " pt-BR " }), "pt-BR");
});

test("searchLang lowercases the primary subtag", async () => {
  // Pagefind only knows lowercase primary subtags: "EN" would get no stemmer.
  const searchLang = await load();
  assert.equal(searchLang({ lang: "EN" }), "en");
  assert.equal(searchLang({ lang: "PT-BR" }), "pt-BR");
  assert.equal(searchLang({ i18n: { locales: [locale("ZH"), locale("en")] } }), "zh");
});

test("searchLang uses a single locale when lang is unset", async () => {
  const searchLang = await load();
  assert.equal(searchLang({ i18n: { locales: [locale("fr")] } }), "fr");
  assert.equal(searchLang({ lang: "es-MX", i18n: { locales: [locale("es")] } }), "es-MX");
});

test("with the language switcher, searchLang uses the default locale", async () => {
  const searchLang = await load();
  assert.equal(searchLang({ lang: "fr", i18n: { locales: [locale("es"), locale("en")] } }), "es");
  assert.equal(
    searchLang({ lang: "fr", versions: [{ id: "v1" }], i18n: { locales: [locale("es"), locale("en")] } }),
    "fr",
  );
});

test("searchLang matches the pages' <html lang>", async () => {
  // The index's language must follow the same rule as htmlLang, or search would
  // stem for one language while the page says it's in another.
  const searchLang = await load();
  const versions = [{ id: "v2", label: "v2" }, { id: "v1", label: "v1" }];
  const one = [locale("fr")];
  const two = [locale("es"), locale("en")];
  const configs = [
    {},
    { lang: "es" },
    { lang: "pt-BR" },
    { lang: "EN" },
    { i18n: { locales: one } },
    { i18n: { locales: two } },
    { lang: "es-MX", i18n: { locales: one } },
    { lang: "es-MX", i18n: { locales: two } },
    { lang: "pt", versions, i18n: { locales: two } },
    { versions, i18n: { locales: two } },
    { lang: "ja", versions },
  ];
  for (const config of configs) {
    // Case-insensitive: the index lowercases the primary subtag ("EN" -> "en").
    assert.equal(searchLang(config).toLowerCase(), htmlLang(config).toLowerCase(), JSON.stringify(config));
  }
});

test("the search index is built in the site's language", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "markline-search-lang-")));
  try {
    const site = path.join(root, "site");
    fs.mkdirSync(path.join(site, "docs"), { recursive: true });
    fs.writeFileSync(path.join(site, "docs", "index.mdx"), "---\ntitle: Inicio\n---\n\nEnviar un mensaje.\n");
    fs.writeFileSync(path.join(site, "markline.json"), JSON.stringify({ name: "Sitio", lang: "es" }));
    const cwd = path.join(root, "build");
    fs.mkdirSync(path.join(cwd, "public"), { recursive: true });
    const script = path.join(import.meta.dirname, "..", "scripts", "build-search.mjs");
    const r = spawnSync(process.execPath, [script], { cwd, encoding: "utf8", env: { ...process.env, MARKLINE_CONTENT: site, NODE_TEST_CONTEXT: "" } });
    assert.equal(r.status, 0, r.stderr);
    const entry = JSON.parse(fs.readFileSync(path.join(cwd, "public", "pagefind", "pagefind-entry.json"), "utf8"));
    assert.deepEqual(Object.keys(entry.languages), ["es"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
