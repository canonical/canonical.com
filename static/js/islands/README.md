# Svelte islands

Svelte components rendered into Jinja pages. The page, meganav, `<head>` and footer stay in Jinja; an island is one self-contained part of a page.

Example page: `/islands-example` (`templates/islands-example/index.html`).

## How it works

1. **Build** (`yarn build-islands`, run by `yarn build-js`). `build.mjs` uses Vite to:
   - build the browser bundle into `static/js/dist/islands/`: the loader (`client-<hash>.js`), one chunk per island, shared chunks and `islands.css`;
   - compile the same components for Node, render each island to HTML with the props from `islands.config.mjs`, and write the HTML, props and the loader's URL to `islands-manifest.json`.
2. **Request.** Templates call `{{ island("product-finder") }}`. The helper in `webapp/islands.py` returns the island's root element with its HTML, and for hydrated islands its props in `data-props`. Nothing renders Svelte at request time.
3. **Browser.** The page loads the loader once (`island_loader()` gives its URL), with the CSP nonce. It finds `[data-island]` roots, imports only those islands' chunks, and calls `hydrate()` with the same props the build used.

Crawlers and LLM fetchers get the complete HTML. Islands built with `hydrate: false` ship no JavaScript.

## Adding an island

1. Add `islands/MyThing.svelte`.
2. Add `"my-thing": { hydrate: true, props: { … } }` to `islands.config.mjs`. Props must be plain JSON, and small: hydrated islands carry them in the page twice, as HTML and as JSON.
3. In a template: `{{ island("my-thing") }}`, inside a Vanilla column (not directly inside `.row`).
4. The page also needs what `templates/islands-example/index.html` adds in its blocks: the root classes, the `csp-nonce` meta tag, the two stylesheets and the loader script with `nonce="{{ csp_nonce }}"`.

Run `yarn build-islands` (or `yarn watch-islands`) after changes. Flask picks up a rebuilt manifest without a restart.

## Rules

- **Props are fixed at build time.** The helper only ever sends the props the build rendered with. If the page's props differed, Svelte would quietly rewrite the HTML once JavaScript loads, after crawlers had indexed the build version. Data that changes per request belongs in a fetch after hydration, or needs request-time rendering.
- **Browser APIs only in `$effect` or event handlers.** Components run in Node during the build, where `window`, `document` and `localStorage` don't exist.
- **Shared stores are written only in the browser.** During the build every island renders in one process, so a module-level store changed during one render would carry into the next. See `lib/compare.svelte.ts`.
- **No inline `<script>` in island markup.** It would have no nonce, and the CSP blocks it.
- **Link the loader with `island_loader()`, never `versioned_static()`.** Island chunks import the loader's shared code by its file name. A `?v=` URL is a different module to the browser, so the page would load the loader twice and run two Svelte runtimes, and hydration fails.
- **Keys in keyed `{#each}` blocks must be unique.** The build-time render doesn't check, but hydration does, and stops with `each_key_duplicate`. (`navigation.yaml` lists snapcraft.io both with and without a trailing slash, so `islands.config.mjs` normalises URLs.)

## Styles

Pragma's components and Vanilla share the page through `@canonical/styles-vanilla-adapter`:

- `static/sass/styles-islands.scss` is the normal site stylesheet with all of Vanilla inside `@layer vanilla`, after the adapter's layer order. Only pages that use islands load it, through the `stylesheets` block in `base_index.html`, so no other page changes.
- `pragma.css` (bundled into `islands.css`) brings pragma's tokens, the confinement of pragma's element styles to `.ds` roots, and the boundary that keeps Vanilla out of them. The helper gives every island root the `ds` class.
- `build.mjs` passes an empty PostCSS config to Vite. Otherwise Vite would pick up the repo's `postcss.config.js`, whose PurgeCSS step removes selector branches it can't find in templates (`:scope`, `:not(svg, svg *)`) and silently breaks the adapter's boundary.
- Don't load `@canonical/styles` on these pages: it styles the whole document, meganav included.
- The build reports four `/icons/*.svg` URLs it can't resolve. Pragma's criticality tokens name them, but nothing fetches them unless a component uses `--modifier-icon`, and none here does.

## Content Security Policy

No change to `webapp/handlers.py`. The loader carries the nonce; the chunks it imports are trusted through `'strict-dynamic'`. The `csp-nonce` meta tag lets Vite copy the nonce onto the preload links it creates.

## Node version

The JS build needs Node 22 or later. `@canonical/design-tokens`, which the pragma packages depend on, declares `"node": ">=22"`, and yarn 1 refuses to install it on older versions. This branch moves the Dockerfile and the deploy and Playwright workflows from Node 20 (end of life since April 2026) to 22. dotrun already uses Node 22. The jobs in `pr.yaml` use the runner's default Node, so check what it is.

## Moving beyond the example

- To use islands on any page, make `styles.scss` itself the layered version and drop `styles-islands.scss`. That changes every page's CSS cascade, so check it with Percy first.
- `islands.css` gets a year-long cache through `versioned_static()`. The loader and chunks have content hashes in their names, but flask-base gives them its default 60-second cache because they're requested without `?v=`. A rule giving `/static/js/dist/islands/` a long `Cache-Control` would fix that.
- Vanilla uses the "Ubuntu" font and pragma's tokens ask for "Ubuntu Sans" first. Islands fall back to "Ubuntu" unless Ubuntu Sans is installed locally. The adapter's README describes declaring one family for both.
