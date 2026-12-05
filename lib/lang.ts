import type { MarklineConfig } from "./config";

/**
 * The page's `<html lang>`. With several locales it's the default (first)
 * locale's id, and `lang` is ignored: the language switcher sets the current
 * locale's id after hydration, so `lang` wouldn't hold. Otherwise it's `lang`
 * from markline.json, else the only locale's id, else "en".
 */
export function htmlLang(config: Pick<MarklineConfig, "lang" | "i18n">): string {
  const locales = config.i18n?.locales;
  if (locales && locales.length > 1) return locales[0].id;
  return config.lang?.trim() || locales?.[0]?.id || "en";
}
