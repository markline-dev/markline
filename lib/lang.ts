import type { MarklineConfig } from "./config";

/** A language tag's shape (`es`, `pt-BR`, `zh-Hant-TW`); not a full BCP 47 check. */
const LANG_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** `lang` from markline.json: a language tag, else undefined, said once. */
let langWarned = false;
export function langSetting(v: unknown, warn: (msg: string) => void = console.warn): string | undefined {
  if (v === undefined) return undefined;
  const s = typeof v === "string" ? v.trim() : "";
  if (LANG_TAG.test(s)) return s;
  if (!langWarned) {
    langWarned = true;
    warn(`[markline] lang must be a language code such as "es" or "pt-BR"; ignoring ${JSON.stringify(v)}.`);
  }
  return undefined;
}

/**
 * The page's `<html lang>`. When the language switcher runs (several locales
 * and no versions, as in app/layout.tsx) it's the default (first) locale's id,
 * and `lang` is ignored: the switcher sets the current locale's id after
 * hydration, so `lang` wouldn't hold. Otherwise it's `lang` from markline.json,
 * else the first locale's id, else "en".
 */
export function htmlLang(config: Pick<MarklineConfig, "lang" | "i18n" | "versions">): string {
  const locales = config.i18n?.locales;
  if (!config.versions?.length && locales && locales.length > 1) return locales[0].id;
  const lang = typeof config.lang === "string" ? config.lang.trim() : "";
  return lang || locales?.[0]?.id || "en";
}
