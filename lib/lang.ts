import type { MarklineConfig } from "./config";

/**
 * The page's `<html lang>`: `lang` from markline.json, else the default
 * (first) locale's id, else "en". A site with several locales always serves
 * the default locale's id: the language switcher sets the current locale's id
 * after hydration, so a `lang` there wouldn't hold.
 */
export function htmlLang(config: Pick<MarklineConfig, "lang" | "i18n">): string {
  const locales = config.i18n?.locales;
  if (locales && locales.length > 1) return locales[0].id;
  return config.lang?.trim() || locales?.[0]?.id || "en";
}
