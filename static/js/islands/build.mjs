// Builds the Svelte islands. Run by `yarn build-islands`, which `yarn build-js`
// calls after scripts/build-modules.sh (that script empties static/js/dist).
//
// 1. Client build: the loader (client-<hash>.js), one chunk per island, shared
//    chunks (the Svelte runtime, shared stores) and islands.css.
// 2. Server build: the same components compiled for Node, into a temporary folder.
// 3. Render: each island is rendered to HTML with its props from
//    islands.config.mjs. The HTML and props go into islands-manifest.json,
//    which webapp/islands.py reads to put islands into Jinja pages.
//
// See static/js/islands/README.md.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { build } from "vite";
import { defineIslands } from "./islands.config.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../..");
const outDir = path.join(repoRoot, "static/js/dist/islands");
const ssrDir = path.join(repoRoot, "static/js/dist/.islands-ssr");
const publicBase = "/static/js/dist/islands/";

// Don't let Vite pick up the repo's postcss.config.js: its PurgeCSS step
// removes selector branches it can't find in templates (`:scope`,
// `:not(svg, svg *)`), which silently breaks the Vanilla adapter's boundary.
const css = { postcss: { plugins: [] } };

// Pragma's criticality modifiers point at icons on the site root
// (url("/icons/information.svg#information")), which canonical.com doesn't
// serve. Resolve them from @canonical/ds-assets instead, so Vite copies the
// icons into the build and rewrites the URLs.
const resolve = {
  alias: [
    {
      find: /^\/icons\//,
      replacement: path.join(repoRoot, "node_modules/@canonical/ds-assets/icons/"),
    },
  ],
};

const plugins = () => [
  svelte({
    preprocess: vitePreprocess(),
    // The plugin emits each component's CSS as a stylesheet (emitCss, on by
    // default) rather than injecting <style> tags at runtime; with
    // cssCodeSplit off, it all lands in islands.css, linked in <head>.
  }),
];

// 1. Client build
await build({
  configFile: false,
  root: here,
  base: publicBase,
  logLevel: "warn",
  plugins: plugins(),
  css,
  resolve,
  build: {
    outDir,
    emptyOutDir: true,
    target: "es2022",
    manifest: true,
    // One stylesheet for every island, so the page can link it up front.
    cssCodeSplit: false,
    rolldownOptions: {
      input: { client: path.join(here, "client.ts") },
      checks: { bundlerTimings: false },
      // The vanilla barrels only re-export. Marked side-effect free, an
      // island's `import { VfHero } from "../vanilla"` reaches VfHero's own
      // module, so each island's chunk takes the components it uses.
      // Otherwise everything the barrel exports is reachable from every
      // island that imports it, and lands in one chunk they all download.
      treeshake: {
        moduleSideEffects: [
          { test: /\/vanilla\/(generated\/)?index\.ts$/, sideEffects: false },
        ],
      },
      output: {
        // The loader's name carries a content hash, and templates get it from
        // the manifest (island_loader()), not from versioned_static(). Island
        // chunks import the loader's shared code by file name, so the script
        // tag must use exactly that URL: with "client.js?v=…" the browser
        // would load it twice and run two Svelte runtimes.
        entryFileNames: "client-[hash].js",
        chunkFileNames: "chunks/[name]-[hash].js",
        // islands.css keeps a stable name; templates link it through
        // versioned_static(), which adds the cache-busting hash.
        assetFileNames: (asset) =>
          [...(asset.names ?? []), asset.name].some((n) => n?.endsWith(".css"))
            ? "islands.css"
            : "assets/[name]-[hash][extname]",
      },
    },
  },
});

// 2. Server build
await build({
  configFile: false,
  root: here,
  logLevel: "warn",
  plugins: plugins(),
  css,
  resolve,
  // Bundle everything, including .svelte files from node_modules, so the render
  // step below needs nothing else.
  ssr: { noExternal: true },
  build: {
    ssr: path.join(here, "render.ts"),
    outDir: ssrDir,
    emptyOutDir: true,
    target: "node22",
    rolldownOptions: {
      checks: { bundlerTimings: false },
      output: { entryFileNames: "render.mjs" },
    },
  },
});

// 3. Render each island and write the manifest
const { renderIsland } = await import(
  pathToFileURL(path.join(ssrDir, "render.mjs")).href
);

const viteManifest = JSON.parse(
  readFileSync(path.join(outDir, ".vite/manifest.json"), "utf8")
);
const manifest = {
  loader: publicBase + viteManifest["client.ts"].file,
  islands: {},
};
// Which design system owns an island's root: see islands.config.mjs.
const TERRITORIES = ["pragma", "vanilla"];

// Round-trip props through JSON so the build renders with exactly what the
// browser will parse from data-props (no undefined values, Dates as strings).
function renderEntry(name, { hydrate, territory = "pragma", props: rawProps }) {
  if (!TERRITORIES.includes(territory)) {
    throw new Error(
      `Island "${name}": territory must be ${TERRITORIES.join(" or ")}, ` +
        `not ${JSON.stringify(territory)}`
    );
  }
  const props = JSON.parse(JSON.stringify(rawProps));
  return {
    hydrate,
    territory,
    html: renderIsland(name, props),
    ...(hydrate ? { props } : {}),
  };
}

for (const [name, island] of Object.entries(defineIslands(repoRoot))) {
  if (island.routes) {
    // One render per route; Flask picks the route from the URL.
    const routes = {};
    for (const [route, page] of Object.entries(island.routes)) {
      routes[route] = {
        title: page.title,
        description: page.description,
        ...renderEntry(name, {
          hydrate: page.hydrate ?? island.hydrate,
          territory: page.territory ?? island.territory,
          props: page.props,
        }),
      };
    }
    manifest.islands[name] = { routes };
  } else {
    manifest.islands[name] = renderEntry(name, island);
  }
}

writeFileSync(
  path.join(outDir, "islands-manifest.json"),
  JSON.stringify(manifest)
);
rmSync(ssrDir, { recursive: true, force: true });

const routeCount = Object.values(manifest.islands).reduce(
  (n, island) => n + Object.keys(island.routes ?? {}).length,
  0
);
console.log(
  `Built ${Object.keys(manifest.islands).length} Svelte islands` +
    (routeCount ? ` (${routeCount} routes)` : "") +
    ` into ${path.relative(repoRoot, outDir)}`
);
