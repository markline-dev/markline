/**
 * A path of the site ("/shots/a.png") with the base path the site is served
 * under. next/link adds it to links, but nothing adds it to an <img src>.
 * Paths are written without it. Full URLs, "//host/…" and relative ones are
 * returned as they are.
 */
export function withBasePath(src: string): string {
  const base = process.env.NEXT_PUBLIC_MARKLINE_BASE_PATH ?? "";
  return base && src.startsWith("/") && !src.startsWith("//") ? base + src : src;
}
