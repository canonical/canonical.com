// The islands this site builds, with the props each is rendered with.
//
// Runs in Node during `yarn build-islands`, never in the browser. Props must be
// plain JSON: the build renders each island with them, and the Flask helper
// writes the same JSON into the page for hydration.
//
// `hydrate: false` islands are rendered to HTML only and ship no JavaScript.
//
// `territory` says which design system owns the island's root (default
// "pragma"). A "pragma" island's root is `.ds`, where pragma's styles apply
// and the Vanilla adapter switches Vanilla off. A "vanilla" island's root is a
// plain element, so Vanilla markup (and the components in ./vanilla, compiled
// from Vanilla's macros) is styled by Vanilla. Pragma components still work
// inside it: each one's root carries `.ds`, so it brings its own territory.
//
// An island with `routes` is rendered once per route, each with its own props,
// title and description (and `hydrate`, if it differs from the island's).
// Flask serves each route at its own URL: see islands_example_products() in
// webapp/app.py. The route keys are the URL segments; "" is the index.
import { readFileSync } from "node:fs";
import path from "node:path";
import YAML from "yaml";

const FEATURED = "Featured";

// "https://snapcraft.io/" and "https://snapcraft.io" are the same product.
function normaliseUrl(url) {
  return url.length > 1 ? url.replace(/\/+$/, "") : url;
}

function slug(url) {
  return url
    .replace(/^https?:\/\//, "")
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
}

/**
 * Products from the meganav's "products" panel in navigation.yaml, the same
 * file the meganav is rendered from, so the island and the nav can't drift.
 */
function loadProducts(repoRoot) {
  const file = path.join(repoRoot, "navigation.yaml");
  const nav = YAML.parse(readFileSync(file, "utf8"));
  const byUrl = new Map();
  const ids = new Set();
  const categories = [];

  for (const section of nav.products.side_nav_sections) {
    const isFeatured = section.title === FEATURED;
    if (!isFeatured) categories.push(section.title);

    for (const link of section.primary_links?.links ?? []) {
      if (!link.title || !link.url) continue;
      const url = normaliseUrl(link.url);
      let product = byUrl.get(url);
      if (!product) {
        // Ids are the keys of a keyed {#each}: hydration fails on duplicates.
        let id = slug(url);
        for (let n = 2; ids.has(id); n++) id = `${slug(url)}-${n}`;
        ids.add(id);
        product = {
          id,
          name: link.title,
          description: link.description ?? "",
          url: link.url,
          categories: [],
          featured: false,
        };
        byUrl.set(url, product);
      }
      if (isFeatured) product.featured = true;
      else if (!product.categories.includes(section.title)) {
        product.categories.push(section.title);
      }
    }
  }

  return { products: [...byUrl.values()], categories };
}

function slugify(label) {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Routes for the product directory: an index of the meganav's product
 * sections, and a page per section.
 */
function directoryRoutes(products, categories) {
  const base = "/islands-example/products";
  const sections = categories.map((label) => ({
    slug: slugify(label),
    label,
    count: products.filter((p) => p.categories.includes(label)).length,
  }));
  const routes = {
    "": {
      title: "Products by category",
      description: `Canonical's ${products.length} meganav products, in ${sections.length} sections.`,
      // The index has nothing interactive, so it ships no JavaScript.
      hydrate: false,
      props: { view: "index", base, sections },
    },
  };
  for (const section of sections) {
    routes[section.slug] = {
      title: `${section.label} products`,
      description: `The ${section.count} products in the meganav's ${section.label} section.`,
      props: {
        view: "section",
        base,
        sections,
        section,
        products: products
          .filter((p) => p.categories.includes(section.label))
          .map(({ id, name, description, url }) => ({
            id,
            name,
            description,
            url,
          })),
      },
    };
  }
  return routes;
}

export function defineIslands(repoRoot) {
  const { products, categories } = loadProducts(repoRoot);
  const counts = categories.map((label) => ({
    label,
    count: products.filter((p) => p.categories.includes(label)).length,
  }));

  return {
    "product-summary": {
      hydrate: false,
      props: {
        total: products.length,
        categories: counts,
        builtAt: new Date().toISOString(),
      },
    },
    "product-finder": {
      hydrate: true,
      props: { products, categories },
    },
    "compare-tray": {
      hydrate: true,
      props: {},
    },
    "product-directory": {
      hydrate: true,
      routes: directoryRoutes(products, categories),
    },
    "pragma-showcase": {
      hydrate: true,
      props: {
        productCount: products.length,
        trail: [
          { url: "/", label: "Home" },
          { key: "islands-example", label: "Svelte islands example", current: true },
        ],
      },
    },
    "vanilla-showcase": {
      hydrate: true,
      territory: "vanilla",
      props: { productCount: products.length },
    },
    // Whole pages rebuilt as islands from Vanilla's macros and classes, with
    // their content written in the component. Each has a template under
    // templates/islands-example/ at the real page's path.
    "kafka-page": { hydrate: false, territory: "vanilla", props: {} },
    "data-page": { hydrate: true, territory: "vanilla", props: {} },
    "solutions-page": { hydrate: true, territory: "vanilla", props: {} },
    // A demo page: mostly Vanilla, with a few pragma components.
    "demo-page": { hydrate: true, territory: "vanilla", props: {} },
  };
}
