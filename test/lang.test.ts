import { test } from "node:test";
import assert from "node:assert/strict";
import { htmlLang, langSetting } from "../lib/lang.ts";

const locale = (id: string) => ({ id, label: id });

test("htmlLang falls back to English", () => {
  assert.equal(htmlLang({}), "en");
  assert.equal(htmlLang({ lang: "  " }), "en");
});

test("htmlLang uses the site's lang", () => {
  assert.equal(htmlLang({ lang: "es" }), "es");
  assert.equal(htmlLang({ lang: "pt-BR" }), "pt-BR");
});

test("htmlLang uses the default locale, even when it's the only one", () => {
  assert.equal(htmlLang({ i18n: { locales: [locale("fr")] } }), "fr");
  assert.equal(htmlLang({ i18n: { locales: [locale("es"), locale("en")] } }), "es");
});

test("lang wins over a single locale", () => {
  assert.equal(htmlLang({ lang: "es-MX", i18n: { locales: [locale("es")] } }), "es-MX");
});

test("with several locales, the default locale wins and lang is ignored", () => {
  // The language switcher sets the current locale's id after hydration, so lang wouldn't hold.
  assert.equal(htmlLang({ lang: "es-MX", i18n: { locales: [locale("es"), locale("en")] } }), "es");
});

test("with versions, there's no language switcher, so lang applies", () => {
  const versions = [{ id: "v2", label: "v2" }, { id: "v1", label: "v1" }];
  const locales = [locale("es"), locale("en")];
  assert.equal(htmlLang({ lang: "pt", versions, i18n: { locales } }), "pt");
  assert.equal(htmlLang({ versions, i18n: { locales } }), "es");
});

test("a lang that isn't a string is ignored", () => {
  // loadConfig drops it with a warning; htmlLang still mustn't throw on one.
  for (const lang of [1, true, ["es"], {}]) {
    assert.equal(htmlLang({ lang: lang as unknown as string }), "en");
  }
});

test("langSetting keeps a language tag and warns about anything else", () => {
  const warnings: string[] = [];
  const warn = (m: string) => warnings.push(m);
  assert.equal(langSetting(undefined, warn), undefined);
  assert.equal(langSetting(" es ", warn), "es");
  assert.equal(langSetting("pt-BR", warn), "pt-BR");
  assert.equal(langSetting("zh-Hant-TW", warn), "zh-Hant-TW");
  assert.equal(warnings.length, 0);
  for (const bad of [1, true, ["es"], {}, "english", "es_MX", ""]) {
    assert.equal(langSetting(bad, warn), undefined);
  }
  assert.equal(warnings.length, 1, "warns once");
  assert.match(warnings[0], /lang must be a language code/);
});
