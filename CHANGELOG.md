# Changelog

All notable changes to `@markline/markline` and `@markline/create`.

## Unreleased

### Added
- **WebSocket channels in full in `llms-full.txt`.** Each channel's query
  parameters and headers, and each message's fields and first example, with
  the same hiding as the pages (`api.hideExtensions`, `api.showDeprecated`).
- **Very long examples are cut to their first lines.** A code card whose example
  is over 1,000 lines shows its first 1,000 and says how many there are; Show
  all puts the rest in (and makes it findable in the page), and Copy, Expand and
  Copy for LLM still give all of it.
- **WebSocket channels in search and the LLM files.** Each channel is a search
  result that opens its section; `llms.txt` lists the channels and
  `llms-full.txt` describes them (URL, parameters, messages).
- **AsyncAPI-only versions.** A version (or a site) with an AsyncAPI document
  and no OpenAPI spec now has an API reference: its channels on its WebSockets
  page, offered in the version picker, listed in the sitemap. One whose
  document gives no page isn't offered.
- **The WebSockets page in the sidebar's order and sections.** `api.tags`
  (`label`, `mergeInto`, `hidden`), `api.tagOrder` and `api.sections` treat the
  AsyncAPI channels' "WebSockets" page like any resource, and an AsyncAPI
  document's `x-tagGroups` add to the OpenAPI spec's.
- **Hiding and deprecation for WebSocket channels.** `api.hideExtensions`
  (by default `x-internal` and `x-hidden`) now hides AsyncAPI channels,
  operations, messages, `oneOf` kinds and fields, from the page, its examples
  and the sitemap. Deprecated messages are labelled in their row, and
  `api.showDeprecated: false` leaves deprecated messages out too.
- **WebSocket channels from AsyncAPI.** An `api/asyncapi.json` (AsyncAPI 2.x
  or 3.0, JSON) adds its channels to the API reference: each on the resource
  its tag or path matches, else a "WebSockets" page, with its parameters, the
  handshake, and its messages marked Send or Receive with copyable samples.
  `api.asyncapi.file` moves it; `api.asyncapi.perspective: "client"` reads a 2.x
  document written from the client's side.
- **`ai.rateLimit.trustedProxies` and `ai.rateLimit.ipHeader`** say which
  address Ask AI's built-in route counts a reader by: that many entries from
  the right of `X-Forwarded-For`, or a header your host sets, such as
  `cf-connecting-ip`.
- **`icon` on callouts.** `<Callout>`, `<Note>`, `<Info>`, `<Tip>`,
  `<Check>`, `<Warning>` and `<Danger>` take an `icon`: a Phosphor icon name,
  or one or two characters such as `↗`. Paths and URLs aren't accepted.
- **GitHub stars.** The topbar's GitHub badge shows the repo's star count
  ("★ 1.2k"). The build fetches it into the page; `topbar.githubStars: "live"`
  (default) also refreshes it in the browser, at most hourly per reader;
  `"build"` never contacts GitHub from the browser; `false` hides it.
  `<GitHubStars repo="owner/name" />` shows any repo's count. `GITHUB_TOKEN`
  in the shell or CI raises the build's rate limit. Markline's own home page
  shows its real stars, contributors and latest version the same way.
- **`<CodeGroup>`.** Plain fenced code blocks as tabs, named by each fence's
  `title` (or language). Groups with the same tabs switch together, and the
  reader's pick is remembered across pages. `sync` joins or separates groups.
- **Markdown for each page and section.** `/<page>.md` serves a page's
  Markdown, and `/<section>/llms.txt` indexes one top-level folder, beside the
  site-wide `llms.txt`. They're files in a build or static export, and served
  by `markline dev`. Copy for LLM and View as Markdown use the same text.
- **Steps in "On this page".** `<Steps toc>`, or `toc: steps` in frontmatter,
  lists step titles in the table of contents. A step's title can use inline
  Markdown (code, bold, italics, links): the step shows it formatted, "On this
  page" shows its text, and its link is `#step-<text>`, with `-1`, `-2` added
  when it repeats.
- **A warning for a `toc:` link that misses.** When a page's frontmatter lists
  its own "On this page" entries, Markline warns, at build and in dev, about any
  `#id` that no heading or element on the page has.
- **Tag overrides.** `api.tags` in markline.json renames (`label`), hides,
  merges (`mergeInto`) and re-describes API tags without editing the spec, and
  `api.tagOrder` puts chosen tags first in the sidebar.
- **Hidden and deprecated operations.** Anything with `x-hidden` / `x-internal`,
  or the extensions listed in `api.hideExtensions` (e.g. `x-fern-ignore`), is
  left out everywhere: operations, path items, webhooks, parameters and fields,
  from tables, samples, Try it, search and `llms.txt`. Deprecated operations,
  parameters and fields get a *Deprecated* badge; `api.showDeprecated: false`
  hides deprecated operations.
- **`api.auth`** names the auth a spec doesn't declare (e.g. an `xi-api-key`
  header), so Try it and the cURL samples send it. The key is masked in the code
  Try it shows.
- **SDK names from Fern extensions.** Generated Node, Python and Go samples
  use an operation's `x-fern-sdk-group-name` and `x-fern-sdk-method-name`
  when present (`client.text_to_speech.convert(...)`,
  `client.textToSpeech.convert(...)`). `api.sdkNaming: "off"` keeps the
  tag + verb naming.
- **Binary responses.** Non-JSON success responses (`audio/mpeg`, zip, CSV)
  get a response panel naming their media type, and in "Try it" audio
  responses play inline while other binary ones get a download link. Through
  the proxy they arrive intact, as base64, within its 25 MB response limit.
- **File uploads in "Try it".** Multipart bodies get file pickers and are sent
  as form data, directly or through the proxy.
- **Expand for code and responses.** Each code card in the API reference has
  an Expand button beside Copy, opening the code shown at full size. Escape
  closes it, and focus returns to the button.
- **Sections in the API reference sidebar.** The spec's `x-tagGroups`, or
  `api.sections` in markline.json, put a caption over each group of resources.
  Their order is the reference's order everywhere: the sidebar, the page it opens
  on, search and `llms.txt`. URLs don't change.
- **A STREAM badge for operations that stream their reply.** It shows beside
  the method in the sidebar, the endpoint list and the operation's own line, for
  a 2xx `text/event-stream` response (even beside JSON) or `x-fern-streaming`.
- **Line numbers in the Expand dialog.** Copy still copies only the code.
- **YAML AsyncAPI documents.** `api/asyncapi.yaml` or `api/asyncapi.yml` (or a
  YAML `api.asyncapi.file`) is read like `asyncapi.json`: as plain data, with
  aliases capped and repeated keys refused, and a broken one named with its
  line. `yaml` is now a direct dependency, at the version already installed.
- **Site language.** `lang` in markline.json sets the pages' `<html lang>`
  for a site written in one language other than English, without setting up
  `i18n`. A site with a single locale now uses that locale's id too (it got
  `en` before).
- **YAML OpenAPI specs.** `api/openapi.yaml` or `api/openapi.yml` is read like
  `openapi.json`, in each version's folder too, by the rules YAML AsyncAPI
  documents have. `openapi.json` is read first when there are several, and the
  build names the ignored ones. A YAML spec that can't be read is named with
  its line, and the site is built without it. A template's starter can ship a
  YAML spec in place of the sample one.
- **YAML aliases can be used far more often.** In AsyncAPI documents too: a
  schema shared by many operations through aliases was refused after about 20 of
  them. A document that still repeats its anchors too many times, or holds more
  than one YAML document, is refused with a plainer message, and `200` beside
  `"200"` now counts as a repeated key.

### Changed
- **AsyncAPI channels go to their declared tag's page.** A tag the AsyncAPI
  document declares (`tags`, or `info.tags` in 3.0) now gets a page, with its
  description, for the channels that carry it; before, the declaration was
  ignored and such channels went by their path. Channels with undeclared tags,
  or no tags, are placed as before. A declared tag flagged hidden (`x-internal`)
  now hides channels that carry only it, even where an OpenAPI resource has the
  same name.
- **One rule for every link.** A link to a `javascript:`, `data:`,
  `vbscript:` or `file:` URL is shown as its text. That covers Markdown, an
  `<a>`, a card, link-list item, path, bento card, feature or button, and API
  reference descriptions and overlays. In `markline.json` such a link is left
  out, and llms.txt leaves it out too. `markline dev` and `markline build`
  name it by file or config key. Every other link (`tel:`, `vscode:`, …) works
  as written, step titles and API reference descriptions included.
- **Every tab and accordion is in the page,** hidden while it isn't showing,
  so search engines see all of it. Tabs have tab and tabpanel roles, and the
  arrow keys move between them.
- **Ask AI's limits count the address the nearest proxy reports.** The
  built-in route used the first `X-Forwarded-For` entry; it now uses the
  right-most one, the one your proxy added. Set `ai.rateLimit.trustedProxies`
  if your site runs behind more than one proxy.
- **The API reference reads more easily.** Path parameters (`{voice_id}`) stand
  out in each operation's path and in the endpoint list. Each operation's title
  has its section and resource above it. Sidebar rows are tighter. Section
  captions have more contrast (4.9:1 in both themes, from 2.6:1). And the open
  resource's name shows once: its heading is now the jump to its intro, rather
  than repeating as the first item under it.
- **`markline export` refuses pages that would replace a served `.txt`
  file.** An export writes each page's data as `<page>.txt`, so a page at
  `/llms` replaced `llms.txt` (likewise `/llms-full`, `/robots`, a section's
  `/<section>/llms` and any page matching a `.txt` in `public/`). The export now
  stops and lists every such page, ignoring case; rename the page to export.
  Server builds aren't affected.
- **Every tab title names the site.** Without `seo.title`, a page's tab
  read only its own title ("Quickstart"); it now reads "Quickstart · <site>",
  as it did with `seo.title`. The site is `seo.siteName`, else `name`, and
  `seo.titleTemplate` still overrides it. A page named after the site, such as
  a home page, isn't repeated ("Acme", not "Acme · Acme").
- **`<ApiRefs>` takes PUT and PATCH**, and its method chips use the API
  reference's colours instead of their own pastels.
- **Landing page buttons follow `theme.buttonRadius`.** `<CTAButton>` was
  always 10px; with no `buttonRadius` it still is, and the `paper` and
  `help-center` templates' landing buttons are now 8px, like their others.
- **`<CodeShowcase>` is a landing section of its own**, outside the prose
  column, as `<Hero>` and `<FeatureGrid>` are. Its width is unchanged; it
  sits closer to the section above it.
- **Specs with `x-tagGroups` now show them as sidebar sections,** which also
  sets the order of the reference's resources. Set `api.sections: []` to turn
  them off.
- **`<MigrationCallout>` is deprecated**, and will be removed in a later
  release. It now renders as an info `<Callout>` with the same title and text,
  and the build warns on each page that uses it. Use
  `<Callout title="Migrating from OpenAI?" icon="↗">` instead.
- **Lighter API reference pages.** The Try it endpoint list is sent once per
  page instead of once per operation. On ElevenLabs' spec (478 operations) the
  largest resource page drops from 13.2 MB to 4.4 MB. Docs pages list API
  resources, not every operation, in their navigation data, unless the API tab
  also holds docs pages.
- **`ai.rateLimit.perDay` is enforced.** It's a per-IP limit on each server
  instance, not a spending cap; set spending limits with your AI provider. The
  Ask AI Worker reads `MARKLINE_RATE_PER_DAY`. Both limits count each valid
  request, and one over either now gets a `Retry-After` header with its 429. A
  limit that isn't a whole number from 1 to 1,000,000 is reported and ignored.
- **Ask AI gets its own button in the menu style.** With
  `layout.pageActions: "menu"`, Ask AI is its own button beside Copy for LLM,
  and the menu holds only View as Markdown and Open Markdown file.
- **Uploads through the Try it proxy are limited to 25 MB.** Try it says so
  before sending a larger one, and the proxy refuses it too.
- **The response card matches the request card.** In light mode it was pale
  blue beside a dark request card; both are now the same dark surface.
- **Every documented response is listed.** A response without a body (such
  as a 204) shows "No response body" instead of being left out. With more than
  three statuses, the card offers a dropdown instead of tabs.
- **The API reference's version picker only shows real versions.** With one
  version it's gone; it used to show the spec's `info.version` as "v1 · 1.0",
  and picking it did nothing. With two or more it shows each version's `label`
  from config, and opens the same page in the version you pick, like the
  header's picker.
- **`llms-full.txt`'s WebSocket channels section is kept short.** A message
  whose fields and example match an earlier one's links to it instead of
  repeating them; field and parameter lists stop at 30 and examples at 20 lines
  (from 40); and past about 250 KB the rest of that channel's messages are
  listed by name, and the remaining channels with links only.
- **A hidden path parameter is shown by name only.** A path parameter that
  `api.hideExtensions` hides (flagged itself, beside its `$ref`, on the `$ref`'s
  target, or by its schema) used to keep its description and example, as the
  URL needs it. Now it keeps only its name, still required: no description,
  schema, example or allowed values on the page, in samples, Try it or the
  llms files. The same goes for an AsyncAPI channel parameter. The build says
  which, once each.

### Fixed
- **`llms-full.txt` and each page's `.md` link to the site with absolute URLs.**
  A link to another page (`[Quickstart](/quickstart)`) was copied as written,
  so read out of context, or under a base path, it led nowhere. With
  `seo.metadataBase` (or `MARKLINE_SITE_URL`) set, it now points at the page's
  full URL: links, images, reference definitions (`[q]: /quickstart`) and
  `href` on a component (`href='/x'`, `href={"/x"}`, or inside a prop such as
  `items={[{ href: "/x" }]}`), in the page's body and lede and in the WebSocket
  channels' section. Code is left as written, wherever it sits. Under a base
  path, the site URL has to include it.
- **`markline init` and `npm create @markline` never touch your files.** In a
  folder without a `markline.json` they copied the starter over whatever was
  there (`docs/index.mdx`, `api/openapi.json`, `package.json`, `Dockerfile`, …),
  and with the `help-center` template they deleted `api/`. Now they add only the
  files that are missing, list the ones they kept, and say what to add for the
  rest to work.
- **The sidebar's search box fits beside "Ask AI".** In a 240–256px sidebar
  the magnifier shrank to nothing and the ⌘K hint was cut off at the edge.
  The box now says "Search" when it's short of room and drops the ⌘K hint
  when shorter still; the icon keeps its size, and a long label is what
  gives way. The sidebar's Ask button uses `ai.label`, as the API
  reference's does, and takes at most half the row.
- **AsyncAPI tags written as `$ref`** (3.0's `components/tags`, on a channel or
  operation) are read by the name they point at, so such a channel now joins
  the page that tag names (an OpenAPI resource of that name, say) instead of
  going by its path or to the WebSockets page; a `$ref` that points at nothing
  is reported once.
- **WebSocket message previews in light mode** read as quiet text again, not
  dark inline-code chips.
- **"On this page" follows the tab you're on.** It listed the first tab's
  headings only, and kept them after you switched tabs. A link to a heading
  in another tab, or in a closed accordion, now opens it, and find-in-page can
  reach text in either.
- **A heading in the changelog's intro no longer takes an entry's id.** An
  intro heading such as `## 2026 10 15` got the same id as that day's entry;
  it now gets its own.
- **Pages whose file names have a space or an accent load on a Node server.**
  `docs/Getting Started.mdx` or `docs/café.mdx` was a 404 on `markline start`
  (a static export was fine). Links to such pages, in the sidebar, previous and
  next, breadcrumbs, `sitemap.xml`, `llms.txt` and search, are now encoded
  URLs too, and a page saved with a decomposed accent is listed in `llms.txt`
  under its title.
- **A file deleted from `public/` is no longer served.** `markline start`
  and `dev` kept serving a file the project had deleted from `public/`, from
  their copy in `.markline/`. A file it copied is now removed once it's gone
  from the project, unless something changed it since. Files deleted before
  this release stay until you delete `.markline/public` once.
- **Generated Node samples with Fern names camelCase nested keys too**
  (`voiceSettings: { similarityBoost: 1 }`), as Fern's TypeScript SDK does. A
  free-form map's keys (`additionalProperties`) stay as written.
- **Generated Go samples no longer set objects to `nil`.** An optional object or
  array is left out; a required one is a comment to fill in
  (`// VoiceSettings: required; see the API reference`).
- **Try it plays only known audio types** (MP3, WAV, Ogg, FLAC, AAC, WebM and the
  like). Anything else under `audio/` downloads as a file.
- **Two operations with one `operationId` each keep their own anchor.** The
  build warns about it: the per-operation page can show only one of them.
- **Try it masks an API key sent as a query parameter or cookie, not just as a
  header.** The cURL, Node, Python and Go code it shows, and Copy URL, showed a
  query-parameter key in full. Now every key the spec's security schemes name
  (header, query or cookie) and a bearer token show as `••••` or `<api-key>`,
  and a query-parameter key's field hides what's typed. The request still sends
  the real key.
- **Every operation on an API reference page has its own link.** Two operations
  with the same summary shared an id, so a link to the second landed on the
  first. A repeat now gets `-1`, `-2` and so on, and the first keeps its link.
  The sidebar, endpoint list, events and search use the same ids.
- **An operation named like its resource moves to `#<slug>-1`.** The "Text To
  Speech" operation on `/api-reference/text-to-speech` was `#text-to-speech`, the
  resource's own id. It's now `#text-to-speech-1`, and `#text-to-speech` lands on
  the resource's intro, as it already did in practice. Update links that meant
  the operation.
- **Link previews name the site on every page.** Doc pages, changelog entries
  and API reference pages set their own Open Graph and Twitter tags, which
  replaced the site's: they lost `og:site_name`, the `summary_large_image`
  card type and, on changelog entries, `seo.ogImage`. They keep them now.
- **The version and language switcher keeps the page under a base path.**
  With `MARKLINE_BASE_PATH` set, it checked for the page without the base path,
  never found it, and always went to the other version's home page.
- **A site's own `llms.txt`, `llms-full.txt`, `robots.txt` and `sitemap.xml`
  are kept.** A build wrote over them, so a hand-made `robots.txt` (blocking
  some crawlers, say) was lost on every build. Now a file in the site's
  `public/` wins, in `markline build`, `export`, `start` and `dev`, and the build
  says it kept it. A copy an earlier build left in `.markline/` isn't mistaken
  for the site's.
- **Try it no longer fails with "couldn't be reached" when an API closes an idle
  connection just as you send a GET.** The proxy sends a GET or HEAD once more
  on a new connection when the first is dropped before any reply. Other methods
  are never sent twice.
- **`last_updated` shows a date, not a timestamp.** Unquoted, as in
  `last_updated: 2026-11-08`, it showed as "Sun Nov 08 2026 00:00:00 GMT…"; it
  now shows "November 8, 2026". A quoted value still shows as written.
- **The Markline home page shows only real numbers.** The GitHub card no longer
  shows invented stars, contributors or a version, and the showcase links to
  real sites built with Markline instead of placeholder tiles.
- `llms-full.txt` no longer drops `import`/`export` lines inside code blocks
  (such as Python's `import requests`).
- **"On this page" keeps `<placeholders>` in code.** A heading like
  ``### `create <volume>` `` now links to its own id. The TOC stripped `<volume>`
  as HTML before unwrapping the code, so the link missed the heading.
- **Headings with the same text get their own ids.** The second "Verify" on a
  page is `#verify-1`, and its "On this page" link goes to it, not to the first.
  A heading's own text wins over a number added to a repeat, so a heading named
  "Verify 1" keeps `#verify-1`. Changelog entries and the API reference intro
  get the same ids.
- **A changelog heading with no letters or digits no longer repeats its date's
  id.** A heading such as `## 🚀` in an entry got the entry's date as its id,
  the same as the entry itself. It now gets no id.
- Tags that differ only by case (`dubbing` / `Dubbing`) shared one URL, and one
  tag's operations vanished. They now merge into one page, with a build
  warning naming them.
- Nullable fields (`anyOf: [X, null]`, `type: [X, "null"]`) showed as a bare
  "oneOf". They now show their type, a `nullable` label and their nested
  fields; real unions list their members.
- Text beside a `$ref` (`description`, `deprecated`) was dropped. It now applies
  to that use of the schema.
- Generated cURL sends JSON bodies as JSON (`Content-Type` header and
  `-d '{…}'`) instead of `-d field=value`, multipart bodies as `-F` with
  `-F file=@…` for files, and urlencoded bodies with `--data-urlencode`. Values
  are quoted so a pasted sample runs nothing, and form fields use
  `--form-string` so a value is never read as a local file.
  It also sends `apiKey` header auth from the operation's security, and
  keeps `-X POST` when a POST has no body.
- Request bodies and responses that aren't `application/json` keep their
  media type and schema, so multipart fields are documented.
- **Large bodies no longer crash Try it.** A request or response body over
  1 MB shows as plain text, without colouring, and Copy still copies all of
  it. Colouring a body of about 10 MB overflowed the browser's stack.
- **The API reference's right panel no longer slides under the header.** It
  stuck 80 px from the top, which a banner or stacked header covers. It now
  sits below the header at any height, and scrolls by itself when it's taller
  than the window.
- **Copy copies the tab that's showing.** In the API reference, Copy always
  copied the first tab: cURL when Node was picked, the 200 when 422 was. It
  also no longer stores a second copy of every sample in the page.
- **Generated SDK samples use valid variable names.** The result variable comes
  from the last part of the tag, camelCased (`tools/fx` → `fx`,
  `payment-methods` → `paymentMethod`), and gets a `Result` suffix when it's a
  reserved word in JS, Python or Go (`types` → `typeResult`). Before, a tag like
  `text-to-speech` gave `const text-to-speech = …`, which doesn't run.
- **A callback flagged hidden on itself** (`x-internal` on the callback, or on
  the component its `$ref` names), or a `$ref` to one whose path items are all
  hidden, is now hidden, with the event it would list.
- **The API reference's search finds webhooks** tagged for a resource, like the
  page's own events, and an event given by several sources reads the same in
  search as on the page: the first source to give a field (the tag's
  `x-events`, then the operations', then the webhooks) wins it.
- **Search and LLM links to a WebSocket channel titled like one of its page's
  events** ("Event done" beside the event `done`) land on the channel, numbered
  past the event as the page numbers it.
- **A parameter an operation declares again shows once.** One declared on the
  path and again on the operation (same name and `in`) was listed twice; the
  operation's now replaces the path's, on the page and in samples, Try it and
  the Markdown. A query or header parameter the operation hides stays hidden
  there, though the path declares it too.

## 0.1.8

### Added
- **Docs on what a build can run.** The deployment guide now says that building a
  site runs its code, so only build repositories you trust.

### Changed
- **Try it proxy needs a configured API.** A site with no `api.baseUrl` and no
  absolute URL in the spec's `servers` must set `api.baseUrl` for the proxy to
  work, in `next start` and standalone deployments alike. It reads these at build
  time, so rebuild after changing them. It only accepts requests from pages on the
  site, and `api.playground.proxy: "never"` now turns it off.
- **Try it proxy limits.** Responses over 25 MB, requests over 35 MB and calls over
  120 seconds return an error, and so do large responses while the server is
  holding a lot of data. Connection, routing and client-address headers and
  `Cookie` aren't forwarded, and a redirect's body isn't shown.
- **`.env` files beside `markline.json` are read.** The CLI loads site settings
  from a project's `.env`, `.env.local` and so on: `MARKLINE_AI_KEY`,
  `MARKLINE_SITE_URL`, `MARKLINE_BASE_PATH` and `NEXT_PUBLIC_*`. Everything else,
  like `PORT`, has to come from the shell. Files in `.markline/` still work, with the same rule and
  a message suggesting they move, and the project's files win.
- **`.markline/` holds only what Markline put there.** Other files in it, including
  a real `node_modules`, are removed on each run with a message naming them. The
  last build's output and `.env` files stay. `MARKLINE_DIST` is only read from the shell,
  and must be a folder inside the app folder and outside `node_modules`.
  `markline export` now works with it.
- **Next 15.5.18 or later.** The `next` dependency is now `^15.5.18`.
- **Pages are only cached at build time.** Next's page and data cache no longer
  write when a request is served, though on some Next versions a built page is
  still copied within `.next` the first time it's read. Custom revalidation code
  won't update a page, so rebuild to update one. A page added since the build is
  rendered on each request.
- **CLI flags and checkout runs.** `markline dev`, `build` and `start` pass
  extra flags on to Next, so `markline dev -p 3001` sets the port. Run from
  a Markline checkout (`node ../markline/bin/markline.mjs dev`), the CLI
  uses the checkout's dependencies, so a docs folder needs no install.
- **Nav links to `/x/index`.** They're treated as `/x`, and a nav link to a missing
  page warns at build.

### Fixed
- **Unknown URLs aren't cached.** The Node server no longer stores a copy of
  each unknown URL, however its path is written, and its 404 isn't cacheable.
- **Don't follow links in the staging folder.** The CLI replaces `.markline/` if
  it's a link and removes any links in it, apart from links inside a build's own
  output, and only ever the link itself. `public/` is staged as real files on every
  Node version: dead and looping links are skipped with a warning, and a folder
  reached through more than 8 links isn't copied again.
- **New projects ignore `.markline/`.** `markline init` and `npm create @markline`
  now write a `.gitignore`, which was missing from the published package.
- **Linked pages in static exports.** A symlinked page or folder under `docs/`
  is now included in a static export, as it already was on a Node server.

## 0.1.7

### Added
- **Changelog pages.** A `changelog/` folder of dated MDX files becomes a
  changelog at `/changelog`: entries newest first with the date beside
  them, "On this page" grouped by date, a page per entry
  (`/changelog/2026/10/26`), paging, search and sitemap entries, and an RSS
  feed at `/changelog/rss.xml` when `seo.metadataBase` is set.
- **Breaking changelog entries.** `breaking: true` adds a "Breaking" label,
  and marks the entry in the RSS feed.
- **Site footer.** `footer` in markline.json adds columns of links, the logo,
  a copyright line, small links (Privacy, Terms) and social icons across the
  bottom of every page, with "Built with Markline" in its bottom row. The
  `help-center` starter includes one.
- **More in the header.** `topbar.links` now show on the right of the header
  (they were ignored apart from the GitHub link), and an entry with `items`
  is a dropdown. `topbar.secondaryCta` adds an outlined button before the
  CTA. On phones they move into the menu.
- **Announcement banner.** `topbar.banner` puts a strip with text and a link
  above the header. It can end on a date (`until`) and readers can close it.
  `--banner-bg` (any colour or gradient) and `--banner-fg` in
  `theme.cssVariables` restyle it; `--nav-bg` sets the header's background.
- **Hub hero images and backgrounds.** `hero.imageStyle: bleed` makes the
  image fill the hero's right side, `hero.background` sets an image or any CSS
  background behind it, and `hero.text: light` suits dark ones.
  `--hub-hero-bg` and `--hub-bg` (the content area, e.g. a dotted grid) set
  them site-wide.
- **Centred hub heroes and full-width hub pages.** `hero.align: center`
  centres the title, lede and search; `sidebar: false` drops the sidebar on
  desktop for a home made of cards.
- **`layout.content: "centered"`** keeps docs pages in a fixed-width column
  (`--content-width`, 880px) centred between the sidebar and "On this page",
  with text the same width as tables and callouts. The default, `"fluid"`, is
  unchanged. The `help-center` template uses `"centered"`.
- **`layout.surface: "panel"`** sets docs pages on a raised, rounded panel
  beside the sidebar.
- **Breadcrumb and page-action styles.** `layout.breadcrumbs: "chevron"`
  shows breadcrumbs in the body font with `›`, and `layout.breadcrumbsRoot`
  renames the first one (e.g. "All collections"). `layout.pageActions: "menu"`
  turns Copy for LLM, View as Markdown and Ask AI into one button with a
  dropdown, beside the page's last-updated date. The `help-center` template
  uses all three.
- **"On this page" builds itself.** Docs pages list their `##` and `###`
  headings (subheadings indented) unless the frontmatter sets `toc`.
  `toc: false` hides it.
- **Related articles.** A page's frontmatter `related: [/path, …]` lists
  those pages at its end, by title, as a `<LinkList>`. With
  `layout.related: "collection"`, pages without a list get the other pages
  in their sidebar folder. The `help-center` template turns it on.
- **`<LinkList>` and `<LinkItem>`.** Rows of links with a title, optional
  description and accent-coloured `meta` ("3 articles"), and an icon, with
  the whole row highlighted on hover. For collection pages and "see also"
  lists.
- **Tile cards.** `<Card variant="tile">`, or `<CardGroup variant="tile">` for
  a whole grid, puts the icon in a tinted square above the title.
- **Card icons by name.** `<Card icon="rocket-launch">` renders a Phosphor
  icon, like sidebar icons. Emoji and elements still work.
- **Your own icons.** Anywhere an `icon` name works (sidebar, cards, link
  lists), a path or URL works too. SVGs take the theme's text colour; other
  images keep theirs.
- **Icon weights.** `theme.iconWeight` picks Phosphor's thin, light, regular,
  bold, fill or duotone for every icon; one icon can choose its own as
  `rocket-launch:duotone`.
- **Image captions, zoom and theme variants.** An image's title shows as a
  caption; images shrunk to fit open full size on click (`#nozoom` to turn it
  off); `#light` / `#dark` on a URL, or `<Image dark>`, show a screenshot only
  in that theme.
- **Menu paths.** `<MenuPath>Teach > Playbooks</MenuPath>`, and any bold text
  with ` → ` or ` › ` in it, render as bold steps with chevrons between them.
- **`<Video>`.** Embeds a video file in the browser's own player, or a
  YouTube, Vimeo, Loom or Wistia link as that provider's embed (YouTube via
  its no-cookie domain). Full column width at 16:9, with an optional caption.
- **`<Audio>` and `<AudioGroup>`.** A player for voice samples and calls,
  with seek, 15-second skips, speed and mute, and side-by-side groups for
  comparisons. Only one plays at a time.
- **Logo mark options.** `theme.logo.icon` can be `{ light, dark }`, and
  `theme.logo.iconTile` sets a single dark mark on a tile that works in both
  themes.
- **`theme.font.url`** loads web fonts from config: a Google Fonts, Bunny or
  Fontshare URL, or a stylesheet in `public/`, linked from every page with a
  preconnect to the font host.
- **More to customise.** `theme.colors.primaryText` / `primaryTextDark` set
  button text yourself; `--card-bg`, `--card-radius`, `--card-shadow`,
  `--card-icon-bg` and friends restyle cards; `--brand-tile-*` restyle the
  logo tile; an icon path ending in `?color` keeps the SVG's own colours.
- **Search filters by collection.** The docs search dialog shows a chip for
  each sidebar group (or top-level folder, or tab), plus the API reference, and
  narrows results to the one you pick. Each result also shows its group.
- **Search results show where a page lives** ("Agents › Persona"), so pages
  that share a title like "Overview" can be told apart.
- **`npm create @markline -- --template <name>`** starts a project from a
  built-in template or a `./folder`, starter pages included, the same as
  `markline init --template`.

### Changed
- **The search dialog keeps one height**, with a "Start typing to search"
  state and a footer of keyboard hints, instead of a thin strip that grew as
  results arrived.
- **New previous/next links.** The next page is a card with its title and
  "Next ›"; the previous page is a small "‹ Previous" button. On the last
  page, the previous page gets the card. One row on phones too.
- **"Built with Markline" is one centred line** under the page, in place of
  the footer row with the copyright and a heart.
- **View as Markdown** opens as a file named after the page, on a light
  panel that follows the theme, with "Copy markdown" at the bottom.

### Fixed
- **Images in pages fit the column.** A markdown image showed at its
  natural size, so a large screenshot ran past the text and under "On this
  page". Images now shrink to the column width, with a hairline frame and
  rounded corners (`--prose-img-radius`, `--prose-img-border`).
- **`theme.logo.icon` shows again,** before the site name, as documented.
- **Linked cards lost a stray underline.** The prose link style drew an
  accent line along the bottom of any `<Card href>` in a page, and turned the
  whole border accent on hover.
- **Readable text on light brand colours.** Primary buttons and other
  brand-coloured surfaces used white text even on a pale primary colour.
  They now switch to near-black when white falls below 3:1 contrast, for
  `primary` and `primaryDark` separately.
- **`topbar.badge` shows again.** The label beside the logo ("Docs") was
  documented but no longer rendered.
- **The version and language switcher is back.** Sites with `versions` or
  `i18n.locales` had no way to switch in the header since the site was
  unified, though the docs described one. Picking a version or language opens
  the same page there, or its home page if the page doesn't exist in it. The
  page's `lang` follows the locale.
- **Translated and older-version pages follow their own sidebar.** Header
  tabs, breadcrumbs, previous/next and related articles on `/es/…` or `/v1/…`
  pages used the default navigation.
- **One search box on hub pages.** With `layout.search: "header"`, a hub page
  showed two search boxes, the header's and the hero's. The header one now
  stays hidden until the hero's box scrolls out of view.
- **No previous/next links on hub pages.** A help-center home showed "Next"
  to the first article.
- **Headings with inline formatting get anchors.** A heading containing
  code, bold or a link (``## The `init` command``) had no `id`, so it couldn't
  be linked to.

## 0.1.6

### Added
- **Templates.** Set `"template"` in `markline.json` to start from a ready-made
  theme and layout, then override anything: your config always wins. Built-ins
  are `classic`, `paper`, `product-docs` and `help-center`; a template can also
  be a folder next to `markline.json` or an npm package, and can `extend`
  another. `markline init --template <name>` scaffolds a project from one,
  starter pages included. Templates are data only (JSON, CSS, MDX), and can't
  change navigation, SEO, API or AI settings.
- **Sidebar icons, nesting and collapsing.** Any page or group can carry a
  Phosphor `icon`, any page can hold its own `pages` to any depth, and nested
  items open and close. The branch holding the current page always opens.
  Icons render at build time and add nothing to the page's JavaScript.
- **Header layout.** `layout.header: "stacked"` puts the tabs on a row of their
  own under the logo; `layout.search: "header"` moves search into the header on
  every page.
- **Hub page layout.** `layout: hub` in a page's frontmatter renders a
  full-width hero with a large search box above the sidebar and page, for a
  help-center home.
- **`theme.font.heading`** sets a separate font for page titles and section
  headings.
- **Mobile navigation.** Below 880px the topbar shows a menu button. On docs
  and API reference pages it opens the sidebar as a slide-in drawer (with the
  top-level tabs pinned at the top); on pages without a sidebar it opens a
  dropdown with the nav links. Esc, the scrim, or following a link closes it.
- **Markdown in OpenAPI descriptions.** Resource and operation intros on the
  API reference render their markdown (bold, code, links, lists, tables),
  sanitized. Per-operation pages also render it in parameter and response
  descriptions.
- **`x-nav-order`** on an operation sets its position within its resource,
  including between operations that share a path, which document order can't.
- **`x-displayName`** on a root `tags[]` entry sets the label a resource shows
  everywhere (sidebar, heading, breadcrumb, title, search, `llms.txt`) without
  changing its URL.

### Changed
- **The docs sidebar collapses at 880px instead of 720px**, matching the API
  reference. Between 721px and 880px it is now reached from the menu button
  rather than shown alongside the page.
- **Breadcrumbs follow the sidebar**: the page's tab, group and each item it
  sits under, instead of a guess from the URL. Frontmatter `crumbs` still wins.
- **The topbar marks the current tab using each tab's `match` rules**, so a tab
  whose `href` is `/` reads as current on its pages, not only the homepage.

### Fixed
- **Markdown on landing pages is laid out.** Headings, paragraphs and lists
  on a `layout: landing` page sat flush against the left edge with browser
  default links. Runs of markdown between landing sections now render in a
  centred column at docs reading width, with the docs text styles. Templates
  can change it through `.ml-landing-prose` or `--landing-prose-width`.
- **Theme colours reach the whole site.** `theme.colors` and
  `theme.cssVariables` now apply to the API reference, the topbar and the page
  background, not just the docs pages.
- **Card bodies render without a hydration error.** A `<Card>` whose body sat
  on its own line produced `<p>`-in-`<p>` markup and a React #418 error.
- **MDX components work outside the docs shell.** Callouts, steps, tabs and
  cards are styled on landing pages and in API operation-page MDX.
- **MDX on API operation pages is styled**, prose and links included.
- **`llms.txt` and the sitemap only list API resources that have a page**, in
  the same order as the site's sidebar.
- **Copy for LLM and View as Markdown keep link targets** from API reference
  intros.
- **A tag named `constructor` (or `toString`, `valueOf`) renders its name**
  instead of `function Object() { [native code] }`.

## 0.1.5

### Fixed
- **Ask AI follows your accent color.** The assistant sparkle, "Used N sources" /
  source icons, loading dots, and the search-palette Ask glyph used a hardcoded
  purple instead of the configured brand accent.
- **Cleaner search snippets.** Result previews no longer leak Markdown table
  syntax (`| --- |`, stray pipes); the indexer strips separator rows and cell
  pipes when extracting plain text.

### Changed
- **Search trigger** has a touch more padding so the `⌘K` hint doesn't crowd the
  right edge.

## 0.1.4

### Fixed
- **Ask AI renders Markdown tables.** Answers containing a GFM table were shown
  as raw `| pipe |` text; they now render as real tables (inline bold/code in
  cells and surrounding text preserved), in both the docs and API reference.
- **Ask AI no longer flickers on navigation.** With the panel docked open,
  changing pages no longer animates the content / tables / code shrinking — the
  panel stays open and the layout holds steady. Only an explicit open/close
  animates, and a reload with the panel open paints already-shrunk.
- **Sidebar keeps the active link in view.** Navigating to a page whose nav link
  sat below the fold no longer leaves it scrolled off-screen.
- **Docs-only sites: `/` resolves.** The root path redirects to the first nav
  entry instead of 404ing when there is no index page; every other missing path
  still 404s, and static-export sites serving `public/index.html` are unaffected.
- **404 page is centered**, with its heading in the display font.

### Changed
- Ask AI panel header is borderless and aligned with the site nav.
- Removed the "Grounded in this page" scope label — answers draw on the full
  docs context, so the per-page label was misleading.

## 0.1.3

### Added
- **Webhooks & async events in the API reference.** Markline parses events from
  all four OpenAPI sources — root `webhooks` (3.1), `x-webhooks` (Redoc),
  per-operation `callbacks`, and the `x-events` extension — and surfaces them
  per resource: an **Events** tab, collapsible event cards (payload table +
  example), a **Triggers** chip on each emitting endpoint, and an **Emitted by**
  back-link on each event. Hidden when a resource emits nothing.
- **Event dot colors** — `api.events.dots`: `palette` (default; a distinct,
  stable color per event from a configurable `api.events.palette`), `status`
  (green/amber/neutral by name), or `none`.
- **Nested OpenAPI tag navigation** — slash-separated tags (`store/orders`)
  become a nested sidebar automatically; URLs and per-resource MDX overlays are
  unchanged.
- **Multi-version API reference** — per-version `openapi.json` served at
  `/api-reference/<id>`, with an in-header version selector.
- **Reader feedback** — page- and section-level "Was this helpful?", gated on
  config, plus a reference Cloudflare Worker → D1 `feedback-worker` template.
- **Ask AI (BYOK)** — a docked assistant on the docs and API reference, plus an
  `ai-worker` Cloudflare template and an AI docs page.
- **`llms.txt` + `llms-full.txt`** generated at build time.
- **Response status-code switcher** (success + error bodies), **"More
  attributes"** batching for long attribute lists, **light response panels**,
  and a height-capped, inner-scrolling code rail on the API reference.
- Config: `api.events`, `theme.favicon`, `theme.buttonRadius`, configurable
  topbar width (full vs. contained, separately for the homepage), and
  `api.codeSamples` to pick the generated rail languages.

### Changed
- Styling rebuilt in **plain CSS on the design tokens** (Tailwind removed);
  home, docs, and the API reference unified into one site with instant
  navigation.
- Brand refresh — wordmark lockup, blue accent, new favicon.
- npm package trimmed to essentials; example spec/tag data neutralized.

### Fixed
- MDX callouts (`Note`/`Tip`/`Warning`) now styled inside API-reference section
  and operation overlays.
- Enum / event-value chips always render on their own line under the
  description (consistent spacing).
- `feedback-worker` surfaces the underlying D1 error instead of a bare
  "Store failed".
- Removed stray status-dot glows (triggers, accordion headers, response
  switcher, version selector).
- Page feedback now shows sentiment-specific reason options — "what worked"
  for 👍 vs. "what to improve" for 👎 — instead of the same list for both.

## 0.1.2

### Added
- **Interactive API playground modes** — `api.playground.mode`: `full` (inline
  param inputs + live console + API Explorer modal), `inline` (Mintlify-style),
  `explorer` (Stripe-style read-only docs + centered Explorer), or `off`.
- **API Explorer** — a centered, searchable request workbench rendered through a
  portal, with an endpoint switcher, live cURL, and status-code response tabs.
- **Inline playground** — parameter docs double as the request form; state is
  shared across the inline inputs, the rail console, and the Explorer.
- Markline's own site (`site/`) now ships a live API reference demo.

### Changed
- The framework repo serves its own `site/` (docs + landing) by default when
  `MARKLINE_CONTENT` is unset.
- Authorizations are offered whenever the spec *defines* a bearer/apiKey scheme,
  not only when an operation declares it (fixes specs that under-declare auth).
- Config is read from `markline.json` (falling back to `docs.json`).

### Fixed
- CLI: resolve the hoisted `next` binary via module resolution, and run the app
  from a `.markline/` workdir so Next compiles outside `node_modules`.
- Static export of docs-only sites (empty API reference) no longer fails.
- Consumer `public/` assets (logos, favicons) are served.
- Theme `cssVariables` no longer leak the light palette into dark mode.
- The Explorer modal no longer renders beneath the sticky header.

## 0.1.1

- URL/metadata fixes for the initial publish.

## 0.1.0

- Initial public release: config-driven docs, OpenAPI reference, static search
  (Pagefind), CLI (`init`/`dev`/`build`/`start`/`export`), theming, versioning,
  i18n, and deploy recipes.
