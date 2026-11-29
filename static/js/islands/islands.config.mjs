// The islands this site builds, with the props each is rendered with.
//
// Runs in Node during `yarn build-islands`, never in the browser. Props must be
// plain JSON: the build renders each island with them, and the Flask helper
// writes the same JSON into the page for hydration.
//
// `hydrate: false` islands are rendered to HTML only and ship no JavaScript.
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
  };
}
