import fs from "node:fs";
import path from "node:path";
import { contentRoot } from "./paths";
import { langSetting } from "./lang";
import { limitOf, MAX_LIMIT } from "./ai/rate-limit";
import { hrefAsPath } from "@/scripts/url-path.mjs";
import { BLOCKED_LINKS, quoteHref, safeHref } from "@/scripts/safe-href.mjs";
import { MAX_PROXIES, validIpHeader, validProxies } from "./ai/client-ip";
import type { TagOverride } from "./openapi-tag-config";
import { checkTemplateVersions, deepMerge, loadTemplateChain, templateCss, templateOptions } from "./templates";

/**
 * Markline configuration — the single source of truth for branding and
 * navigation, loaded from `docs.json` at the content root (override the path
 * with the `MARKLINE_CONFIG` env var). This is what turns the engine into a
 * framework: a consumer ships a `docs.json` + content and gets their own site
 * with no code changes.
 */

export type ThemeConfig = {
  /**
   * Logo: a small `icon` (shown next to the name; a path, or `{ light, dark }`)
   * and/or a `text` wordmark, or full `light`/`dark` images. Image paths are
   * served from /public. `iconTile` puts a single dark mark on a tile in the
   * text colour, inverted in light mode, so it shows in both themes.
   */
  logo?: {
    light?: string;
    dark?: string;
    text?: string;
    icon?: string | { light?: string; dark?: string };
    iconTile?: boolean;
  };
  /** Brand accent as hex; `primaryDark` is used on dark surfaces. */
  colors?: {
    primary?: string;
    primaryDark?: string;
    /** Text on `primary` (buttons, the brand banner). Default: white, or
     *  near-black when `primary` is too light for white. */
    primaryText?: string;
    /** Text on `primaryDark`, in dark mode. Same default rule. */
    primaryTextDark?: string;
  };
  appearance?: "light" | "dark" | "system";
  /** Phosphor icon weight for every icon: "thin", "light", "regular"
   *  (default), "bold", "fill" or "duotone". One icon can choose its own as
   *  "rocket-launch:duotone". */
  iconWeight?: "thin" | "light" | "regular" | "bold" | "fill" | "duotone";
  /** Favicon path (served from /public). */
  favicon?: string;
  /** Font family overrides. The font must be installed, or loaded by `url`. */
  font?: {
    /** Stylesheet(s) that load the fonts, linked from every page: a Google
     *  Fonts / Bunny / Fontshare URL, or a CSS file in /public. */
    url?: string | string[];
    sans?: string;
    mono?: string;
    /** Font for page titles and section headings (docs, hub hero, API
     *  reference). Unset, headings use the body font. */
    heading?: string;
  };
  /** Corner radius of buttons (the topbar CTA + primary buttons). Any CSS length,
   *  e.g. "8px", "0.5rem", or "999px" for a full pill. Defaults to a pill. */
  buttonRadius?: string;
  /**
   * Raw CSS custom-property overrides for full palette theming — keyed by var
   * name (e.g. "--c-paper") to a value (RGB triple "247 246 241" for color
   * tokens). Applied to `:root` (light) and the dark selector respectively.
   */
  cssVariables?: { light?: Record<string, string>; dark?: Record<string, string> };
};

export type NavLink = {
  /** Page URL. Optional only on an item that holds `pages` — then the item is
   *  a folder that just opens and closes. */
  href?: string;
  label: string;
  badge?: "new" | "beta";
  method?: string;
  /** A Phosphor icon name, e.g. "book-open" or "BookOpen" (phosphoricons.com). */
  icon?: string;
  /** Child pages, shown nested under this item. Any depth. */
  pages?: NavLink[];
  /** Whether an item with `pages` starts closed. Defaults to true; the branch
   *  holding the current page always opens regardless. */
  collapsed?: boolean;
};

export type NavGroup = {
  group: string;
  pages: NavLink[];
  /** A Phosphor icon name shown before the group title. */
  icon?: string;
  /** Let readers open and close the whole group from its title. */
  collapsible?: boolean;
  /** With `collapsible`, whether the group starts closed. Defaults to false;
   *  a group holding the current page always opens. */
  collapsed?: boolean;
};

export type NavTab = {
  id: string;
  label: string;
  href: string;
  /** Pathname prefixes that activate this tab; use "__default__" for the fallback. */
  match?: string[];
  /** Explicit nav groups. Ignored when `openapi` is true. */
  groups?: NavGroup[];
  /** When true, this tab's sidebar is generated from the OpenAPI spec's tags. */
  openapi?: boolean;
};

export type TopbarLink = { label: string; href: string };
/** A header dropdown: a label that opens a list of links. */
export type TopbarMenu = { label: string; items: (TopbarLink & { description?: string })[] };
export type TopbarItem = TopbarLink | TopbarMenu;

/** A strip above the header for announcements and promotions. */
export type BannerConfig = {
  text: string;
  /** A link after the text, e.g. `{ "label": "Subscribe", "href": "/pricing" }`. */
  link?: TopbarLink;
  /** Last day to show it (`YYYY-MM-DD`); it hides itself after that. */
  until?: string;
  /** Let readers close it (default true). Remembered per banner `id`. */
  dismissible?: boolean;
  /** Changing it shows the banner again to readers who closed an earlier one.
   *  Defaults to a hash of the text. */
  id?: string;
  /** "neutral" (default) or "brand" (the primary colour). */
  tone?: "neutral" | "brand";
};

/** A site footer below every page. Omit it for just "Built with Markline". */
export type FooterConfig = {
  /** Columns of links, each under a heading. */
  columns?: { title: string; links: TopbarLink[] }[];
  /** Show the site logo (`theme.logo`, or the site name). Default true. */
  logo?: boolean;
  /** Social profiles by network: github, x, discord, linkedin, youtube, … */
  socials?: Record<string, string>;
  /** Small links in the bottom row, e.g. Privacy and Terms. */
  links?: TopbarLink[];
  /** Text in the bottom row, e.g. "© 2026 Acme Inc." */
  copyright?: string;
};

/**
 * A documentation version. The first version in the list is the default and is
 * served unprefixed (e.g. /quickstart). Others are served under their id as a
 * path prefix (e.g. /v1/quickstart) with content in `<root>/<id>/docs`.
 * Provide a per-version `navigation` (with already-prefixed hrefs); it falls
 * back to the top-level navigation otherwise.
 */
export type Version = {
  id: string;
  label: string;
  navigation?: { tabs: NavTab[] };
};

/**
 * A locale (same shape as a version): first is the default, served unprefixed;
 * others under `/<id>/...` with content in `<root>/<id>/docs` and their own
 * (translated) navigation. Versioning and i18n share the URL-prefix mechanism;
 * a project uses one dimension or the other.
 */
export type Locale = Version;

export type I18nConfig = { locales: Locale[] };

export type SeoConfig = {
  title?: string;
  titleTemplate?: string;
  description?: string;
  metadataBase?: string;
  siteName?: string;
  ogImage?: string;
};

export type ApiConfig = {
  /** Base URL the interactive playground sends requests to (overrides the spec's servers). */
  baseUrl?: string;
  /**
   * Languages shown in the API-reference code rails, in order. Subset of
   * "curl" | "node" | "python" | "go". Defaults to all four. The Node/Python/Go
   * samples are generated SDK-style — set `["curl"]` if you don't ship an SDK,
   * or provide your own per-operation samples via the OpenAPI `x-codeSamples`
   * extension (which override the generated ones).
   */
  codeSamples?: ("curl" | "node" | "python" | "go")[];
  /**
   * Per-tag overrides, keyed by the tag's name in the spec: `label` (sidebar
   * name, URL unchanged), `description`, `hidden` (the operations file under
   * their next tag, or drop out), and `mergeInto` (file the operations under
   * another tag; a name the spec doesn't declare renames the page and URL).
   */
  tags?: Record<string, TagOverride>;
  /** Tags shown first, in this order; the rest keep spec order. */
  tagOrder?: string[];
  /**
   * Sidebar sections: a caption over the tags listed under it, in this order.
   * Replaces the spec's `x-tagGroups`; `[]` turns those off.
   */
  sections?: { title: string; tags: string[] }[];
  /**
   * The AsyncAPI document of the API's WebSocket channels. `file` is relative to
   * the content root (default: the first of `api/asyncapi.json`, `.yaml`, `.yml`). `perspective` says which side a
   * 2.x document is written from: "server" (the spec's: `publish` is what clients
   * send) or "client" (`publish` is what the server sends). 3.0 isn't affected.
   */
  asyncapi?: { file?: string; perspective?: "server" | "client" };
  /**
   * Operation extensions that hide an operation when truthy. Replaces the
   * default `["x-hidden", "x-internal"]`; e.g. add `"x-fern-ignore"`.
   */
  hideExtensions?: string[];
  /** `false` leaves deprecated operations out. Default true (shown, badged). */
  showDeprecated?: boolean;
  /**
   * Auth for a spec that doesn't declare it (or declares it wrongly). Replaces
   * the spec's security schemes, so Try it and the cURL samples send it:
   * `{ "header": "xi-api-key" }` for an API-key header, `{ "type": "bearer" }`
   * for `Authorization: Bearer`.
   */
  auth?: { type?: "apiKey" | "bearer"; header?: string; description?: string };
  /**
   * How the generated Node/Python/Go samples name SDK calls:
   * - "auto" (default): use the operation's `x-fern-sdk-group-name` and
   *   `x-fern-sdk-method-name` when present (`client.text_to_speech.convert`),
   *   else the tag + HTTP-verb naming.
   * - "off": always the tag + HTTP-verb naming.
   */
  sdkNaming?: "auto" | "off";
  playground?: {
    /**
     * Which "Try it" surfaces to render:
     * - "full"     (default): inline param inputs + rail console + API Explorer modal.
     * - "inline"   : inline param inputs + rail console (no modal).
     * - "explorer" : read-only docs + rail console + API Explorer modal.
     * - "off"      : a static cURL code panel, no interactivity.
     */
    mode?: "full" | "inline" | "explorer" | "off";
    /** Deprecated alias: `enabled: false` === `mode: "off"`. */
    enabled?: boolean;
    /**
     * How the playground reaches the API:
     * - "never":  always a direct browser fetch (required for static export).
     * - "always": always route through the /api/playground server proxy.
     * - "auto":   direct first, fall back to the proxy on CORS/network failure.
     */
    proxy?: "auto" | "always" | "never";
  };
  /** Webhook/async-event presentation. */
  events?: {
    /**
     * How event status dots are colored:
     * - "palette" (default): a color per event from `palette`, by identity,
     *   not status, so neighbouring events are told apart.
     * - "status": inferred from the event name (lib/apiref-view.ts eventTone):
     *   green for success-like names, orange for failure-or-terminal ones,
     *   neutral otherwise.
     * - "none": no color (all neutral).
     */
    dots?: "status" | "palette" | "none";
    /**
     * Colors for `dots: "palette"`, any CSS color or `var(--token)`. They're
     * given out in order along each resource's event list (lib/apiref-view.ts);
     * a hash of the name picks one only in the browser, for an event outside
     * that list. Defaults to the brand palette (`--c-purple`, `--c-cyan`, …).
     */
    palette?: string[];
  };
};

/** The site's name in tab titles and link previews: seo.siteName, else name. */
export function siteName(config: Pick<MarklineConfig, "name" | "seo">): string {
  return config.seo.siteName ?? config.name;
}

/**
 * A page's title for its tab. The layout adds " · <site>" to it, except when
 * the page is named after the site already (a home page called "Markline"),
 * which would read "Markline · Markline".
 */
export function pageTitle(title: string | undefined, config: Pick<MarklineConfig, "name" | "seo">) {
  if (!title) return undefined;
  return title === siteName(config) || title === config.seo.title ? { absolute: title } : title;
}

/** Resolve the effective playground mode (honors the deprecated `enabled` flag). */
export function playgroundMode(api: ApiConfig): "full" | "inline" | "explorer" | "off" {
  const pg = api.playground;
  if (pg?.mode) return pg.mode;
  if (pg?.enabled === false) return "off";
  return "full";
}

/* ── AI (BYOK) — see _docs/AI-BYOK-DESIGN.md ──────────────────────────────
   Opt-in "Ask AI" assistant. The operator key is a SERVER-side secret
   (MARKLINE_AI_KEY env), never in markline.json, never NEXT_PUBLIC_*. With no
   `ai` (or enabled:false), aiConfig() returns null and every AI UI renders
   nothing — the framework is byte-for-byte unchanged. */

export type AiProvider =
  | "openai"
  | "openrouter"
  | "together"
  | "groq"
  | "fireworks"
  | "local"
  | "openai-compatible";

/** Preset provider → OpenAI-compatible base URL. */
export const AI_PROVIDER_PRESETS: Record<Exclude<AiProvider, "openai-compatible">, string> = {
  openai: "https://api.openai.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
  together: "https://api.together.xyz/v1",
  groq: "https://api.groq.com/openai/v1",
  fireworks: "https://api.fireworks.ai/inference/v1",
  local: "http://localhost:11434/v1",
};

export type AiConfig = {
  /** Explicit opt-in; default false. */
  enabled?: boolean;
  provider?: AiProvider;
  /** Override base URL (required for "openai-compatible"). */
  baseUrl?: string;
  model?: string;
  /**
   * - "proxy": operator key on the server (built-in /api/ai route).
   * - "byok":  reader supplies their own key in the browser (localStorage),
   *            calling the provider directly — safe for pure-static hosting.
   */
  mode?: "proxy" | "byok";
  /** External proxy URL (operator-hosted worker) for pure-static + proxy mode. */
  endpoint?: string;
  /** UI affordance label. */
  label?: string;
  /** Optional system-prompt override for docs Q&A. */
  systemPrompt?: string;
  /**
   * Whether the model accepts image attachments (multimodal). When unset, it's
   * inferred from the model name (known vision models). Set explicitly to force
   * the paperclip on/off regardless of the heuristic.
   */
  vision?: boolean;
  /**
   * Opt-in: generate per-page Ask-AI starter questions at build time (on the
   * operator's key) into public/ai-suggestions.json. Cached by content hash,
   * so only changed pages re-call the provider on rebuilds.
   */
  suggestions?: boolean;
  maxTokens?: number;
  /**
   * Per-IP limits for the proxy route: requests in any 60 seconds (default 10),
   * and per UTC day (unset: none). Each server instance counts on its own, so
   * they limit one caller's rate, not total spending; set spending limits with
   * the AI provider.
   */
  rateLimit?: {
    perMinute?: number;
    perDay?: number;
    /** How many proxies the site runs in front of Markline (default 1): the
     *  address that many entries from the right of x-forwarded-for is counted. */
    trustedProxies?: number;
    /** A header the host sets to the reader's address, such as
     *  "cf-connecting-ip"; when set, only it is read (lib/ai/client-ip.ts). */
    ipHeader?: string;
  };
};

/** Sanitized AI config safe to send to the browser (never a key). */
export type AiPublicConfig = {
  mode: "proxy" | "byok";
  provider: AiProvider;
  providerLabel: string;
  model: string;
  label: string;
  /** Where the client POSTs: the built-in route, an external endpoint, or the
   *  provider directly (byok). Never carries a key. */
  endpoint: string | null;
  maxTokens: number;
  /** Whether the composer should offer image attachments. */
  vision: boolean;
};

/** Known vision-capable model families (substring match on the model id). */
const VISION_MODEL_PATTERNS = [
  "gpt-4o", "gpt-4.1", "gpt-4-turbo", "gpt-4-vision", "o1", "o3", "o4-mini", "chatgpt-4o",
  "claude-3", "claude-4", "claude-opus", "claude-sonnet", "claude-haiku",
  "gemini", "llava", "bakllava", "llama-3.2", "llama-4", "pixtral",
  "-vl", "vision", "internvl", "molmo", "grok-2-vision", "grok-vision", "qwen2-vl", "qwen2.5-vl",
];

/** Resolve whether image attachments are supported: explicit override wins,
 *  else infer from the model id. */
export function modelSupportsVision(model: string | undefined, override?: boolean): boolean {
  if (typeof override === "boolean") return override;
  const m = (model ?? "").toLowerCase();
  return VISION_MODEL_PATTERNS.some((p) => m.includes(p));
}

const AI_PROVIDER_LABELS: Record<AiProvider, string> = {
  openai: "OpenAI",
  openrouter: "OpenRouter",
  together: "Together",
  groq: "Groq",
  fireworks: "Fireworks",
  local: "Local",
  "openai-compatible": "OpenAI-compatible",
};

/** Resolve the OpenAI-compatible base URL for a provider (honors override). */
export function resolveAiBaseUrl(ai: AiConfig): string {
  if (ai.baseUrl) return ai.baseUrl.replace(/\/$/, "");
  const provider = ai.provider ?? "openai";
  if (provider === "openai-compatible") return ""; // requires explicit baseUrl
  return AI_PROVIDER_PRESETS[provider];
}

/**
 * The single availability resolver. Returns null when AI is unavailable — all
 * AI UI must render nothing. (Mirrors the design doc §3.)
 */
export function aiConfig(): AiPublicConfig | null {
  const ai = loadConfig().ai;
  if (!ai?.enabled) return null; // not opted in
  const provider = ai.provider ?? "openai";
  const mode = ai.mode ?? "proxy";
  if (mode === "proxy") {
    const hasServerKey = !!process.env.MARKLINE_AI_KEY; // server runtime
    const hasExternal = !!ai.endpoint; // static + external proxy
    if (!hasServerKey && !hasExternal) return null; // can't proxy → hide
  }
  // byok needs a reachable provider base URL.
  if (mode === "byok" && !resolveAiBaseUrl(ai)) return null;
  return {
    mode,
    provider,
    providerLabel: AI_PROVIDER_LABELS[provider],
    model: ai.model ?? "gpt-4o-mini",
    label: ai.label ?? "Ask AI",
    endpoint:
      mode === "byok"
        ? `${resolveAiBaseUrl(ai)}/chat/completions`
        : (ai.endpoint ?? "/api/ai"),
    maxTokens: ai.maxTokens ?? 1024,
    vision: modelSupportsVision(ai.model ?? "gpt-4o-mini", ai.vision),
  };
}

/**
 * Feedback availability. Returns the endpoint config to use, or null when the
 * widgets should render nothing at all. Rules: `enabled:false` hides; `enabled:true`
 * always shows (console-logs without an endpoint); otherwise show only when an
 * endpoint is set.
 */
export function feedbackConfig(): { endpoint?: string } | null {
  const fb = loadConfig().feedback;
  if (fb?.enabled === false) return null;
  if (fb?.enabled === true || fb?.endpoint) return { endpoint: fb?.endpoint };
  return null;
}

export type AnalyticsConfig = {
  plausible?: { domain: string; src?: string };
  googleAnalytics?: { measurementId: string };
  posthog?: { apiKey: string; apiHost?: string };
};

/** Page structure, as opposed to `theme`'s colours and fonts. Templates can
 *  set these too. */
export type LayoutConfig = {
  /** "single": logo, tabs and actions on one row (default). "stacked": logo,
   *  search and actions on top, the tabs on a row of their own underneath. */
  header?: "single" | "stacked";
  /** Where the search box lives: in the docs sidebar (default) or the header. */
  search?: "sidebar" | "header";
  /** The page column between the sidebar and "On this page": "fluid"
   *  (default) stretches to fill it; "centered" is a fixed width
   *  (--content-width, 880px) centred in it. */
  content?: "fluid" | "centered";
  /** Breadcrumb style: "slash" (monospace, `/`, default) or "chevron" (body
   *  font, `›`). */
  breadcrumbs?: "slash" | "chevron";
  /** Replaces the first breadcrumb's label (the tab), e.g. "All collections". */
  breadcrumbsRoot?: string;
  /** Page actions under the lede: "inline" links (default), or "menu": one
   *  "Copy for LLM" button with the rest in a dropdown, beside the
   *  last-updated date. */
  pageActions?: "inline" | "menu";
  /** "Related articles" at the end of a page. A page's own frontmatter
   *  `related` list always shows; "collection" also fills it, on pages
   *  without one, with the other pages in the same sidebar folder. Default
   *  "off". */
  related?: "off" | "collection";
  /** "flat" (default): the page sits on the background. "panel": the page
   *  and "On this page" sit on a raised, rounded panel beside the sidebar. */
  surface?: "flat" | "panel";
};

export type MarklineConfig = {
  name: string;
  /**
   * The site's language, as a language code ("es", "pt-BR"): the pages'
   * `<html lang>`, and the language the search index is built in. Defaults to
   * the first locale's id, or "en". Ignored when the language switcher runs
   * (several locales and no versions): each page then takes its locale's id,
   * and search uses the first locale's.
   */
  lang?: string;
  layout: LayoutConfig;
  /**
   * A template to start from: a built-in name ("paper"), a folder relative to
   * markline.json ("./templates/acme"), or an npm package
   * ("@acme/markline-template"). It supplies defaults for `theme` and the
   * topbar widths; anything set here in markline.json still wins.
   */
  template?: string;
  theme: ThemeConfig;
  topbar: {
    /** Links on the right of the header; a GitHub link shows as the badge.
     *  An entry with `items` is a dropdown. */
    links: TopbarItem[];
    /** Extra header nav links shown next to the doc tabs (e.g. marketing anchors). */
    navLinks?: TopbarLink[];
    cta?: TopbarLink;
    /** A second, outlined button before `cta`. */
    secondaryCta?: TopbarLink;
    banner?: BannerConfig;
    badge?: string;
    /** Topbar layout on docs + API reference: "full" (edge-to-edge, default) or
     *  "contained" (centered max-width, aligned to page content). */
    width?: "full" | "contained";
    /** Topbar layout on the homepage ("/") — independent from `width`. Defaults
     *  to "full" (edge-to-edge); set "contained" for a centered marketing nav
     *  that aligns with a hero. */
    homeWidth?: "full" | "contained";
    /** The GitHub badge's star count, for the repo the GitHub link points at.
     *  "live" (default): the count from the build, then refreshed in the
     *  browser, at most hourly per reader (each reader's browser asks
     *  api.github.com). "build": only the count from the build, so readers'
     *  browsers never contact GitHub. false: no count. */
    githubStars?: "live" | "build" | false;
  };
  navigation: { tabs: NavTab[] };
  footer?: FooterConfig;
  seo: SeoConfig;
  api: ApiConfig;
  /** Base URL for "Edit this page" links; the page's content-relative path is appended. */
  editUrl?: string;
  analytics?: AnalyticsConfig;
  /**
   * Reader-feedback widgets ("Was this helpful?"). Hidden unless feedback is on:
   *  - `enabled: false`  → always hidden;
   *  - `enabled: true`   → always shown (logs to the console when no endpoint);
   *  - default (omitted) → shown only when an `endpoint` is set.
   */
  feedback?: { enabled?: boolean; endpoint?: string };
  /** Documentation versions. First is the default (unprefixed). */
  versions?: Version[];
  /** Localizations. First locale is the default (unprefixed). */
  i18n?: I18nConfig;
  /** Opt-in "Ask AI" assistant (BYOK). Omit to disable entirely. */
  ai?: AiConfig;
};

const DEFAULT_CONFIG: MarklineConfig = {
  name: "Docs",
  theme: {
    appearance: "system",
    colors: { primary: "#3C87F0", primaryDark: "#6E86FA" },
  },
  layout: { header: "single", search: "sidebar", content: "fluid", breadcrumbs: "slash", pageActions: "inline", related: "off" },
  topbar: { links: [] },
  navigation: {
    tabs: [
      { id: "documentation", label: "Documentation", href: "/", match: ["__default__"], groups: [] },
    ],
  },
  seo: {},
  api: { playground: { enabled: true, proxy: "auto" } },
};

/** Deep-ish merge: user config overrides defaults, nested objects merged one level. */
function mergeConfig(base: MarklineConfig, user: Partial<MarklineConfig>): MarklineConfig {
  return {
    name: user.name ?? base.name,
    lang: langSetting(user.lang) ?? base.lang,
    template: user.template,
    layout: { ...base.layout, ...user.layout },
    // Fully recursive, so a user can override one cssVariables entry without
    // wiping out the rest of a template's palette.
    theme: deepMerge(base.theme, user.theme),
    topbar: {
      links: user.topbar?.links ?? base.topbar.links,
      navLinks: user.topbar?.navLinks ?? base.topbar.navLinks,
      cta: user.topbar?.cta ?? base.topbar.cta,
      secondaryCta: user.topbar?.secondaryCta ?? base.topbar.secondaryCta,
      banner: user.topbar?.banner ?? base.topbar.banner,
      badge: user.topbar?.badge ?? base.topbar.badge,
      width: user.topbar?.width ?? base.topbar.width ?? "full",
      homeWidth: user.topbar?.homeWidth ?? base.topbar.homeWidth ?? "full",
      githubStars: starsMode(user.topbar?.githubStars ?? base.topbar.githubStars),
    },
    navigation: {
      tabs: user.navigation?.tabs ?? base.navigation.tabs,
    },
    footer: user.footer ?? base.footer,
    seo: { ...base.seo, ...user.seo },
    api: {
      ...base.api,
      ...user.api,
      playground: { ...base.api.playground, ...user.api?.playground },
    },
    editUrl: user.editUrl ?? base.editUrl,
    analytics: user.analytics ?? base.analytics,
    feedback: { ...base.feedback, ...user.feedback },
    versions: user.versions ?? base.versions,
    i18n: user.i18n ?? base.i18n,
    ai: user.ai ?? base.ai,
  };
}

/** Non-default version ids (those served under a path prefix). */
export function nonDefaultVersionIds(config: MarklineConfig): string[] {
  if (!config.versions || config.versions.length <= 1) return [];
  return config.versions.slice(1).map((v) => v.id);
}

/** Non-default locale ids (those served under a path prefix). */
export function nonDefaultLocaleIds(config: MarklineConfig): string[] {
  if (!config.i18n?.locales || config.i18n.locales.length <= 1) return [];
  return config.i18n.locales.slice(1).map((l) => l.id);
}

/** All non-default content prefix ids (versions + locales). */
export function contentPrefixIds(config: MarklineConfig): string[] {
  return [...nonDefaultVersionIds(config), ...nonDefaultLocaleIds(config)];
}

/**
 * Resolve the config file path. Honors MARKLINE_CONFIG, else prefers a branded
 * `markline.json`, falling back to `docs.json` (Mintlify-compatible). Returns
 * the `markline.json` path even if neither exists (so a default still boots).
 */
export function resolveConfigPath(): string {
  const configured = process.env.MARKLINE_CONFIG;
  if (configured) return path.isAbsolute(configured) ? configured : path.join(process.cwd(), configured);
  const root = contentRoot();
  const branded = path.join(root, "markline.json");
  if (fs.existsSync(branded)) return branded;
  const legacy = path.join(root, "docs.json");
  if (fs.existsSync(legacy)) return legacy;
  return branded;
}

let _cache: MarklineConfig | undefined;
let _templateCss = "";

/** Built-in templates ship inside lib/, which the CLI stages next to the app. */
function builtinTemplatesDir(): string {
  return path.join(process.cwd(), "lib", "templates");
}

function frameworkVersion(): string {
  try {
    return JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")).version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

/**
 * Apply a template's defaults under the user's config. Throws when the
 * template can't be found: a typo should fail the build, not quietly render
 * the default look.
 */
function withTemplate(base: MarklineConfig, user: Partial<MarklineConfig>, configDir: string): MarklineConfig {
  _templateCss = "";
  const spec = user.template;
  if (!spec) return base;
  const chain = loadTemplateChain(spec, configDir, builtinTemplatesDir());
  checkTemplateVersions(chain, frameworkVersion());
  const opts = templateOptions(chain);
  // primary and primaryDark are a pair. If the user sets either, drop the
  // template's colours entirely, or a blue `primary` would sit next to the
  // template's orange `primaryDark` the moment someone switches to dark mode.
  if (user.theme?.colors && opts.theme) {
    const { colors: _ignored, ...rest } = opts.theme;
    opts.theme = rest;
  }
  _templateCss = templateCss(chain);
  return {
    ...base,
    theme: deepMerge(base.theme, opts.theme),
    layout: { ...base.layout, ...opts.layout },
    topbar: { ...base.topbar, ...opts.topbar },
  };
}

/** The active template's stylesheet (and those it extends), or "". */
export function loadTemplateCss(): string {
  loadConfig();
  return _templateCss;
}

/** A nav link to a folder's index page is the folder: /guides/index is /guides. */
export function normalizeNavHrefs<T>(node: T): T {
  if (Array.isArray(node)) return node.map(normalizeNavHrefs) as T;
  if (typeof node !== "object" || node === null) return node;
  const entries = Object.entries(node).map(([key, value]) => [
    key,
    key === "href" && typeof value === "string" ? hrefAsPath(value).replace(/(^|\/)index$/, "") || "/" : normalizeNavHrefs(value),
  ]);
  return Object.fromEntries(entries) as T;
}

const DROP = Symbol("drop");

/** Lists of links in the config: a titled item whose list loses every link,
 *  and has no link of its own, goes too. */
const LINK_LISTS = ["pages", "groups", "items", "links", "columns"];

/** The page links under `node` (a tab's groups, a folder's pages), in order. */
function hrefsUnder(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(hrefsUnder);
  if (typeof node !== "object" || node === null) return [];
  const o = node as Record<string, unknown>;
  return [...(typeof o.href === "string" ? [o.href] : []), ...hrefsUnder(o.groups), ...hrefsUnder(o.pages)];
}

/** A tab's first page on this site, or its first link if it has none. */
const firstHref = (node: unknown) => {
  const all = hrefsUnder(node);
  return all.find((h) => h.startsWith("/") && !h.startsWith("//")) ?? all[0];
};

/**
 * Links in the config markline won't render (scripts/safe-href.mjs), each
 * reported by its key path and left out:
 * - a link or nav page with one is dropped from its list;
 * - a nav item that holds `pages` stays, as a folder;
 * - a tab keeps its sidebar and links to its first page instead;
 * - a menu, column, group or folder left with no links goes too.
 * `footer.socials` values are links too.
 */
export function dropUnsafeLinks<T>(node: T, at: string, warn: (msg: string) => void = console.warn): T {
  const out = drop(node, at, warn);
  return (out === DROP ? undefined : out) as T;
}

const blocked = (p: string, href: unknown, what: string) =>
  `[markline] ${p}: ${quoteHref(href)}: markline doesn't link to ${BLOCKED_LINKS}; ${what}.`;

function drop(node: unknown, at: string, warn: (msg: string) => void): unknown {
  if (Array.isArray(node)) {
    const kept: unknown[] = [];
    node.forEach((v, i) => {
      const r = drop(v, `${at}[${i}]`, warn);
      if (r !== DROP) kept.push(r);
    });
    return kept;
  }
  if (typeof node !== "object" || node === null) return node;
  const obj = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  let emptied = false; // a list of links that had some has none left
  for (const [k, v] of Object.entries(obj)) {
    const p = at ? `${at}.${k}` : k;
    if (k === "socials" && v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = Object.fromEntries(
        Object.entries(v).filter(([net, url]) => {
          if (typeof url !== "string" || safeHref(url)) return true;
          warn(blocked(`${p}.${net}`, url, "leaving it out"));
          return false;
        }),
      );
      continue;
    }
    if (k === "href") continue; // below, once its children are known
    const r = drop(v, p, warn);
    if (r === DROP) continue;
    if (LINK_LISTS.includes(k) && Array.isArray(v) && v.length && Array.isArray(r) && !r.length) emptied = true;
    out[k] = r;
  }
  // A menu, column, group, folder or tab: something titled that holds links.
  const titled = "title" in obj || "label" in obj || "group" in obj;
  const href = obj.href;
  if (typeof href !== "string") return emptied && titled ? DROP : "href" in obj ? { ...out, href } : out;
  if (safeHref(href)) {
    // A folder whose pages all went is a plain link now.
    if (emptied) for (const k of LINK_LISTS) if (Array.isArray(out[k]) && !(out[k] as unknown[]).length) delete out[k];
    return { ...out, href };
  }
  if (Array.isArray(out.pages) && out.pages.length) {
    warn(blocked(`${at}.href`, href, "keeping the item as a folder"));
    return out;
  }
  const first = Array.isArray(out.groups) ? firstHref(out.groups) : undefined;
  if (first) {
    warn(blocked(`${at}.href`, href, `the tab links to its first page, ${first}, instead`));
    return { ...out, href: first };
  }
  warn(blocked(`${at}.href`, href, "leaving it out"));
  return DROP;
}

/** Every link in the config, checked: see dropUnsafeLinks. `editUrl` that
 *  markline won't link to leaves out "Edit this page". */
export function cleanConfigLinks(config: MarklineConfig, warn: (msg: string) => void = console.warn): MarklineConfig {
  const c = { ...config };
  c.topbar = dropUnsafeLinks(c.topbar, "topbar", warn);
  c.footer = dropUnsafeLinks(c.footer, "footer", warn);
  c.navigation = dropUnsafeLinks(c.navigation, "navigation", warn);
  c.versions = dropUnsafeLinks(c.versions, "versions", warn);
  if (c.i18n) c.i18n = dropUnsafeLinks(c.i18n, "i18n", warn);
  if (typeof c.editUrl === "string" && !safeHref(c.editUrl)) {
    warn(blocked("editUrl", c.editUrl, 'leaving out "Edit this page"'));
    c.editUrl = undefined;
  }
  return c;
}

/** `topbar.githubStars`: "live" unless it's "build" or false. Anything else is
 *  reported once and read as "live". */
let starsWarned = false;
function starsMode(v: unknown): "live" | "build" | false {
  if (v === undefined || v === "live") return "live";
  if (v === "build" || v === false) return v;
  if (!starsWarned) {
    starsWarned = true;
    console.warn(`[markline] topbar.githubStars must be "live", "build" or false; using "live" for ${JSON.stringify(v)}.`);
  }
  return "live";
}

/** A limit that isn't a whole number from 1 to MAX_LIMIT is ignored; say so. */
export function warnRateLimits(limits: unknown, warn: (msg: string) => void = console.warn): void {
  if (!limits || typeof limits !== "object") return;
  for (const name of ["perMinute", "perDay"] as const) {
    const value = (limits as Record<string, unknown>)[name];
    if (value !== undefined && limitOf(value) === undefined) {
      warn(`[markline] ai.rateLimit.${name} must be a whole number from 1 to ${MAX_LIMIT}; ignoring ${JSON.stringify(value)}.`);
    }
  }
  const { trustedProxies, ipHeader } = limits as Record<string, unknown>;
  if (trustedProxies !== undefined && validProxies(trustedProxies) === undefined) {
    warn(`[markline] ai.rateLimit.trustedProxies must be a whole number from 1 to ${MAX_PROXIES}; using 1.`);
  }
  if (ipHeader !== undefined && validIpHeader(ipHeader) === undefined) {
    warn(`[markline] ai.rateLimit.ipHeader must be the name of a header your host sets to the reader's address; ignoring ${JSON.stringify(ipHeader)}.`);
  }
}

export function loadConfig(): MarklineConfig {
  if (_cache) return _cache;
  const file = resolveConfigPath();

  let user: Partial<MarklineConfig> = {};
  try {
    user = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<MarklineConfig>;
  } catch {
    // No config file (or invalid) — fall back to defaults so the app still boots.
  }
  const base = withTemplate(DEFAULT_CONFIG, user, path.dirname(file));
  const config = cleanConfigLinks(mergeConfig(base, user));
  config.navigation = normalizeNavHrefs(config.navigation);
  config.versions = normalizeNavHrefs(config.versions);
  if (config.i18n) config.i18n = normalizeNavHrefs(config.i18n);
  warnRateLimits(config.ai?.rateLimit);
  _cache = config;
  return _cache;
}

/** Convert a hex color (#rgb or #rrggbb) to a space-separated RGB triple for CSS vars. */
export function hexToRgbTriple(hex: string): string | null {
  const h = hex.replace("#", "").trim();
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `${r} ${g} ${b}`;
}
