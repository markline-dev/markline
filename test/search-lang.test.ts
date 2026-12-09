import { test } from "node:test";
import assert from "node:assert/strict";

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
