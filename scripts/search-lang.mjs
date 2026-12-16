// The language the search index is built in: Pagefind stems words with it,
// so a Spanish site needs "es" for «enviar» to find «envío» and «enviando».
// Same order as the pages' <html lang>: with the language switcher (several
// locales and no versions) the default (first) locale's id; otherwise `lang`
// from markline.json, else the first locale's id, else "en".

/** A language tag's shape (`es`, `pt-BR`); not a full BCP 47 check. */
const LANG_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

const tag = (v) => {
  const s = typeof v === "string" ? v.trim() : "";
  return LANG_TAG.test(s) ? s : undefined;
};

export function searchLang(config = {}) {
  const locales = Array.isArray(config.i18n?.locales) ? config.i18n.locales : [];
  const first = tag(locales[0]?.id);
  if (!config.versions?.length && locales.length > 1 && first) return first;
  return tag(config.lang) ?? first ?? "en";
}
