# Svelte islands

Svelte components rendered into Jinja pages. The page, meganav, `<head>` and footer stay in Jinja; an island is one self-contained part of a page.

Example page: `/islands-example` (`templates/islands-example/index.html`).

## How it works

1. **Build** (`yarn build-islands`, run by `yarn build-js`). `scripts/vanilla_macros.py` first compiles Vanilla's Jinja macros into Svelte components (see [Vanilla macros](#vanilla-macros)). Then `build.mjs` uses Vite to:
   - build the browser bundle into `static/js/dist/islands/`: the loader (`client-<hash>.js`), one chunk per island, shared chunks and `islands.css`;
   - compile the same components for Node, render each island to HTML with the props from `islands.config.mjs`, and write the HTML, props and the loader's URL to `islands-manifest.json`.
2. **Request.** Templates call `{{ island("product-finder") }}`. The helper in `webapp/islands.py` returns the island's root element with its HTML, and for hydrated islands its props in `data-props`. Nothing renders Svelte at request time.
3. **Browser.** The page loads the loader once (`island_loader()` gives its URL), with the CSP nonce. It finds `[data-island]` roots, imports only those islands' chunks, and calls `hydrate()` with the same props the build used.

Crawlers and LLM fetchers get the complete HTML. Islands built with `hydrate: false` ship no JavaScript.

## Adding an island

1. Add `islands/MyThing.svelte`.
2. Add `"my-thing": { hydrate: true, props: { … } }` to `islands.config.mjs`. Props must be plain JSON, and small: hydrated islands carry them in the page twice, as HTML and as JSON. Add `territory: "vanilla"` if the island's own markup uses Vanilla (see [Territories](#territories)).
3. In a template: `{{ island("my-thing") }}`, inside a Vanilla column (not directly inside `.row`).
4. The page also needs what `templates/islands-example/index.html` adds in its blocks: the root classes, the `csp-nonce` meta tag, the two stylesheets and the loader script with `nonce="{{ csp_nonce }}"`.

Run `yarn build-islands` (or `yarn watch-islands`) after changes. Flask picks up a rebuilt manifest without a restart.

## Islands with subroutes

Routes belong to Flask, as for every other page. An island with subroutes is rendered once per route at build time, and Flask serves each route at its own URL. Example: `/islands-example/products` and `/islands-example/products/<section>`, one page per meganav product section.

1. In `islands.config.mjs`, give the island `routes` instead of `props`. Each key is a URL segment (`""` is the index) with a `title`, a `description`, `props` and, if it differs from the island's, `hydrate`. See `directoryRoutes()`.
2. Add a view in `webapp/app.py` that looks the route up with `islands.route(name, segment)` and returns a 404 when the build didn't make it. See `islands_example_products()`.
3. In its template, place the route with `{{ island(name, segment) }}` and use `route.title` and `route.description` for `<head>`. Name templates that only a view renders with a leading `_` (`_products.html`), so the template finder doesn't also serve them at their own URL. Shared blocks for island pages are in `templates/islands-example/_layout.html`.
4. Link between routes with ordinary `<a href>`. Each route is a full page load: a real URL for crawlers, with complete HTML and no JavaScript needed.

Things to know:

- **The routes are fixed at build time.** Content from an API on each request (partners, Greenhouse roles, blog posts) can't be listed this way. That needs request-time rendering.
- **Hydration is per route.** The directory's index is built with `hydrate: false` and loads no JavaScript; its section pages hydrate for the search box.
- **Sitemaps.** If the routes are meant to be indexed, list them in a sitemap; `islands.routes(name)` returns them.
- **Client-side navigation is an add-on, not the default.** The island could intercept its own links and switch routes with `history.pushState`, but then it needs every route's data in the browser, and it has to do what a full page load does for free: update `<title>`, meta tags and the Jinja parts of the page, move focus, and record the page view for analytics.

## Rules

- **Props are fixed at build time.** The helper only ever sends the props the build rendered with. If the page's props differed, Svelte would quietly rewrite the HTML once JavaScript loads, after crawlers had indexed the build version. Data that changes per request belongs in a fetch after hydration, or needs request-time rendering.
- **Browser APIs only in `$effect` or event handlers.** Components run in Node during the build, where `window`, `document` and `localStorage` don't exist.
- **Shared stores are written only in the browser.** During the build every island renders in one process, so a module-level store changed during one render would carry into the next. See `lib/compare.svelte.ts`.
- **No inline `<script>` in island markup.** It would have no nonce, and the CSP blocks it.
- **Link the loader with `island_loader()`, never `versioned_static()`.** Island chunks import the loader's shared code by its file name. A `?v=` URL is a different module to the browser, so the page would load the loader twice and run two Svelte runtimes, and hydration fails.
- **Ids come from the HTML.** `render.ts` gives each island its name as `idPrefix`, so ids from `$props.id()` (pragma's Modal uses it) can't repeat across islands on a page. Hydration reuses the ids the build wrote, so the loader needs no prefix.
- **Keys in keyed `{#each}` blocks must be unique.** The build-time render doesn't check, but hydration does, and stops with `each_key_duplicate`. (`navigation.yaml` lists snapcraft.io both with and without a trailing slash, so `islands.config.mjs` normalises URLs.)

## Styles

Pragma's components and Vanilla share the page through `@canonical/styles-vanilla-adapter`. The `.ds` class marks the edge: Vanilla styles everything outside it and nothing inside.

- `static/sass/styles-islands.scss` is the normal site stylesheet with all of Vanilla inside `@layer vanilla`, after the adapter's layer order. Only pages that use islands load it, through the `stylesheets` block in `base_index.html`, so no other page changes.
- `pragma.css` (bundled into `islands.css`) brings pragma's tokens, the confinement of pragma's element styles to `.ds` roots, and the boundary that keeps Vanilla out of them. The helper gives an island's root the `ds` class unless its territory is `"vanilla"`.
- `build.mjs` passes an empty PostCSS config to Vite. Otherwise Vite would pick up the repo's `postcss.config.js`, whose PurgeCSS step removes selector branches it can't find in templates (`:scope`, `:not(svg, svg *)`) and silently breaks the adapter's boundary.
- Don't load `@canonical/styles` on these pages: it styles the whole document, meganav included.
- Pragma's criticality modifiers point at icons on the site root (`url("/icons/warning.svg#warning")`), which canonical.com doesn't serve. `build.mjs` aliases `/icons/` to `@canonical/ds-assets/icons`, so Vite copies the four icons into `static/js/dist/islands/assets/` and rewrites the URLs. Announcement uses them.

## Pragma components

`islands/PragmaShowcase.svelte` uses four of the five components `@canonical/svelte-ds-global` 0.47.0 exports:

| Component | Status | Notes |
|---|---|---|
| `Badge` | stable | Numbers only; `criticality` sets the colour, `capped` shows 999+. |
| `Breadcrumbs` | stable | `items` is a list of `{ url, label }`, with `current: true` on the last. |
| `Announcement` | work in progress | `criticality` sets the colour and icon (see Styles). |
| `Modal` | work in progress | A native `<dialog>`, opened through the browser's invoker commands (`commandfor`), so its trigger works before hydration where browsers support them. |

`SkipLink` is also exported, as work in progress. Pragma has no Button yet, so buttons are plain elements styled with pragma's tokens (`--color-foreground-primary`, `--color-text-onForegroundPrimary` and so on).

Import components from the package root (`import { Badge, Modal } from "@canonical/svelte-ds-global"`). Each one imports its own CSS, which ends up in `islands.css`. In a pragma-territory island, Vanilla's classes (`p-button`, `p-heading--*`) don't work: the adapter reverts Vanilla inside `.ds` roots, so style its markup with pragma's tokens. A Vanilla-territory island can use both (see [Territories](#territories)).

## Territories

Each island has a `territory` in `islands.config.mjs` (on the island, or per route), which decides the class on its root:

| `territory` | Root | Use it when |
|---|---|---|
| `"pragma"` (default) | `<div class="ds">` | The island is pragma components and markup styled with pragma's tokens. Vanilla is off inside it. |
| `"vanilla"` | `<div>` | The island's own markup is Vanilla: compiled macros, `p-*` classes, the grid. Pragma components inside it still get pragma's styles, because each one puts `ds` on its own root. |

So one island can mix both. `islands/VanillaShowcase.svelte` is a Vanilla hero with a pragma Badge and Modal in its CTA slot, and the badge updates when a Vanilla button is pressed. Anything inside a pragma component is pragma territory: Vanilla's `.p-button` doesn't reach the buttons in the Modal's footer, so they're `lib/PragmaButton.svelte`, a stand-in styled with pragma's tokens until pragma has a button.

## Vanilla macros

`scripts/vanilla_macros.py` turns every macro in `vanilla-framework/templates/_macros/` into a Svelte component, so a new Vanilla release needs a rebuild, not hand-written ports. It runs at the start of `yarn build-islands` and writes to `vanilla/generated/` (git-ignored):

- `_macros/*.mjs`: each Jinja file compiled to a JavaScript module, using Jinja's own parser. A runtime (`vanilla/runtime.mjs`) supplies the Python and Jinja behaviour the macros rely on (filters, `dict` methods, `loop`, `namespace`, `caller`), so a macro returns the same HTML string Jinja would.
- `Vf*.svelte`: a component per public `vf_*` macro, `VfHero` for `vf_hero` and so on. `vanilla/Macro.svelte` parses the macro's HTML into a tree and renders it with Svelte elements, which makes the output hydratable.

Everything goes in as props, written inline the way a Jinja page passes the macro its arguments:

```svelte
<script>
  import { VfHero } from "../vanilla";
</script>

<VfHero
  title_text="Enterprise support for Apache Kafka"
  layout="25/75"
  description={"<p>Canonical&rsquo;s Apache Kafka automation…</p>"}
/>
```

- **Props are the macro's parameters**, under the same names and with the same defaults. Each generated component lists them, with types taken from the defaults.
- **HTML goes in braces.** Write HTML values as JavaScript strings, `description={"<p>…</p>"}`. In a quoted attribute, Svelte decodes entities such as `&rsquo;` and `&nbsp;` before the macro sees them. Plain text can be quoted: `title_text="…"`.
- **Slots are props too.** A slot is a place the macro calls `caller()`: the branches of `{% call(slot) vf_hero(...) %}{% if slot == 'description' %}…`. Pass its HTML as a string (`description="<p>…</p>"`), and the macro gets it as that block's body. A bare `caller()` is `children`. Where a macro builds slot names (`vf_newsletter_signup` calls `caller('col_' + number|string)`), use those names: `col_1`, `col_2`.
- **Snippets are for live content.** A string is static HTML. When a slot holds Svelte or pragma components, pass a snippet under the slot's name instead, declared anywhere in the component: `<VfHero title_text="…" {cta} />` with `{#snippet cta()}…{/snippet}`. VanillaShowcase does this for its buttons.
- **Same input, same HTML.** `tests/test_vanilla_macros.py` renders every self-contained `vf_*` call in `templates/` (346 at the time of writing) with Jinja, and requires identical output from the call compiled to JavaScript and from the compiled macro given props, as a component gets them, with each slot's HTML as a string (223 of the calls have slots). It also checks that the tree `Macro.svelte` renders keeps the markup. It needs Node and the Vanilla templates, and skips without them.
- **Arguments are trusted HTML**, as in Jinja: Vanilla's macros write strings such as `content` and `caption_html` unescaped, and slot strings are HTML. Pass content you control (written in the component, or from the build config or a CMS), never user input.
- **Unsupported Jinja fails the build.** If a future Vanilla macro uses a filter, test or statement the compiler doesn't know, `yarn build-islands` stops with an error naming it, rather than rendering it wrongly. Support it in the compiler and `runtime.mjs`, and the parity test checks the result.
- The compiler needs Python 3 with Jinja2. The Dockerfile installs Debian's `python3-jinja2` in the `build-js` stage; dotrun already has it.
- **A page downloads only the macros it uses.** The compiled modules have no top-level side effects (each macro is a `/* @__PURE__ */ new rt.Macro(…)`), and `build.mjs` marks the `vanilla` barrels side-effect free. Without that, everything the barrel exports would be bundled into one shared chunk, which every island importing from `../vanilla` downloads.

## Pages built from Vanilla

Three of the site's pages are rebuilt as islands, using only compiled macros and Svelte markup in Vanilla's classes. They're linked from `/islands-example`, and each matches the real page pixel for pixel at 1280px and 800px.

| Page | Island | Built from | Hydrated | Island JS (gzip) |
|---|---|---|---|---|
| `/islands-example/data/kafka` | `KafkaPage` | 7 macros | No | 0 |
| `/islands-example/data` | `DataPage` | 3 macros, the rest markup; `Tabs` | Yes | 43 KB |
| `/islands-example/solutions` | `SolutionsPage` | markup; `SideNavigation`, `LogoSection` | Yes | 33 KB |

The JS figures include the 25 KB loader that every hydrated page shares.

`/islands-example/demo` (`DemoPage`) is a demo rather than a port: a data support request page built from four macros and a Vanilla form, with four pragma components. These are the breadcrumbs, a notice, a Badge that counts the form's Vanilla checkboxes, and a Modal that reviews the choices before linking to `/contact-us`.

- **Content is written in the component**, as it is in the Jinja page: each macro call with its arguments inline, and Vanilla markup around them. Solutions is the exception. Its seven areas share one layout, and the side navigation and the small-screen accordion list the same areas, so they're data in `pages/solutions.ts`, laid out by `pages/SolutionArea.svelte`.
- Links that opened a Marketo form on the real page (`js-invoke-modal`) go to `/contact-us`.
- **Some patterns have no macro.** Pages build tabs, logo strips and the side navigation from Vanilla's classes, with scripts such as `tabbed-content.js` adding the behaviour. `vanilla/components/` has Svelte versions that do both: `Tabs` (arrow keys, Home and End, roving `tabindex`), `LogoSection`, and `SideNavigation` (sticky, with the same scroll spy as `active-nav-scroll.js`). They're exported from `../vanilla` beside the macros.
- **Images**: `lib/image.ts` ports the site's `image()` helper (Cloudinary URLs, `srcset`, `sizes`, lazy loading), and `lib/Image.svelte` renders it. `tests/test_islands_image.py` checks the attributes against `canonicalwebteam.image_template`.
- **Whitespace matters to Vanilla.** Svelte drops the whitespace at the start and end of an element's content and between `{#each}` items. Vanilla's inline-block items (logo strips, the accordion's label) are spaced by that whitespace, so write it out as `{" "}`, as `LogoSection` does.
- **Page styles go under a wrapper class.** All islands share `islands.css`, so a `:global(...)` rule in one page would reach the others. Scope it: `.kafka-page :global(.p-section--hero …)`.

## Content Security Policy

No change to `webapp/handlers.py`. The loader carries the nonce; the chunks it imports are trusted through `'strict-dynamic'`. The `csp-nonce` meta tag lets Vite copy the nonce onto the preload links it creates.

## Node version

The JS build needs Node 22 or later. `@canonical/design-tokens`, which the pragma packages depend on, declares `"node": ">=22"`, and yarn 1 refuses to install it on older versions. This branch moves the Dockerfile and the deploy and Playwright workflows from Node 20 (end of life since April 2026) to 22. dotrun already uses Node 22. The jobs in `pr.yaml` use the runner's default Node, so check what it is.

## Moving beyond the example

- To use islands on any page, make `styles.scss` itself the layered version and drop `styles-islands.scss`. That changes every page's CSS cascade, so check it with Percy first.
- `islands.css` gets a year-long cache through `versioned_static()`. The loader and chunks have content hashes in their names, but flask-base gives them its default 60-second cache because they're requested without `?v=`. A rule giving `/static/js/dist/islands/` a long `Cache-Control` would fix that.
- Vanilla uses the "Ubuntu" font and pragma's tokens ask for "Ubuntu Sans" first. Islands fall back to "Ubuntu" unless Ubuntu Sans is installed locally. The adapter's README describes declaring one family for both.
