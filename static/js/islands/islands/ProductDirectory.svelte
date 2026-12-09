<!--
  Product directory: an island with subroutes.

  Flask serves /islands-example/products and /islands-example/products/<section>
  (islands_example_products() in webapp/app.py). The build renders this
  component once per route, with that route's props (`view` says which), and
  Flask picks the HTML for the URL it was asked for. Moving between routes is
  ordinary links and full page loads, so every route is a real page for
  crawlers and works without JavaScript.

  The index route is built with hydrate: false and ships no JavaScript. Section
  routes hydrate, for the search box.
-->
<script lang="ts">
  import {
    Badge,
    Breadcrumbs,
    type BreadcrumbItem,
  } from "@canonical/svelte-ds-global";

  type Section = { slug: string; label: string; count: number };
  type Item = { id: string; name: string; description: string; url: string };

  type Props =
    | { view: "index"; base: string; sections: Section[] }
    | {
        view: "section";
        base: string;
        sections: Section[];
        section: Section;
        products: Item[];
      };

  let props: Props = $props();

  const trail = $derived.by((): BreadcrumbItem[] => {
    const items: BreadcrumbItem[] = [
      { url: "/islands-example", label: "Islands example" },
    ];
    if (props.view === "index") {
      items.push({ key: "products", label: "Products", current: true });
    } else {
      items.push({ url: props.base, label: "Products" });
      items.push({
        key: props.section.slug,
        label: props.section.label,
        current: true,
      });
    }
    return items;
  });

  // The search box needs JavaScript, so it stays disabled until hydration.
  // `ready` is false in the build's HTML and in the first browser render, so
  // the two match; the effect, which runs only in the browser, enables it.
  let ready = $state(false);
  $effect(() => {
    ready = true;
  });

  let query = $state("");
  const shown = $derived.by(() => {
    if (props.view !== "section") return [];
    const q = query.trim().toLowerCase();
    if (!q) return props.products;
    return props.products.filter((product) =>
      `${product.name} ${product.description}`.toLowerCase().includes(q)
    );
  });
</script>

<div class="directory">
  <Breadcrumbs items={trail} />

  {#if props.view === "index"}
    <ul class="sections">
      {#each props.sections as section (section.slug)}
        <li>
          <a class="section" href={`${props.base}/${section.slug}`}>
            <span>{section.label}</span>
            <Badge value={section.count} />
          </a>
        </li>
      {/each}
    </ul>
  {:else}
    <div class="layout">
      <nav class="nav" aria-label="Product sections">
        <ul>
          <li><a href={props.base}>All sections</a></li>
          {#each props.sections as section (section.slug)}
            <li>
              <a
                href={`${props.base}/${section.slug}`}
                aria-current={section.slug === props.section.slug ? "page" : undefined}
              >
                <span>{section.label}</span>
                <Badge value={section.count} />
              </a>
            </li>
          {/each}
        </ul>
      </nav>

      <div class="main">
        <div class="search">
          <label for="product-directory-search">Search {props.section.label}</label>
          <input
            id="product-directory-search"
            type="search"
            disabled={!ready}
            placeholder={ready ? "Name or description" : "Search needs JavaScript"}
            bind:value={query}
          />
          <p class="status" aria-live="polite">
            {shown.length} of {props.products.length} products
          </p>
        </div>

        <ul class="products">
          {#each shown as product (product.id)}
            <li class="product">
              <h2 class="name"><a href={product.url}>{product.name}</a></h2>
              {#if product.description}<p>{product.description}</p>{/if}
            </li>
          {/each}
        </ul>
        {#if shown.length === 0}
          <p class="empty">No {props.section.label} products match "{query}".</p>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .directory {
    display: grid;
    gap: var(--dimension-300, 1.5rem);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  a {
    color: var(--color-text-link, #06c);
  }

  .sections {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
    gap: var(--dimension-150, 0.75rem);
  }

  .section {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--dimension-100, 0.5rem);
    padding: var(--dimension-200, 1rem);
    border: 1px solid var(--color-border, #ccc);
    border-radius: var(--dimension-radius-medium, 4px);
    background: var(--color-background, #fff);
    text-decoration: none;
  }

  .section:hover {
    border-color: var(--color-text-link, #06c);
  }

  .layout {
    display: grid;
    grid-template-columns: minmax(12rem, 16rem) minmax(0, 1fr);
    gap: var(--dimension-400, 2rem);
    align-items: start;
  }

  @media (width < 768px) {
    .layout {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .nav ul {
    display: grid;
    gap: var(--dimension-050, 0.25rem);
  }

  .nav a {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--dimension-100, 0.5rem);
    padding: var(--dimension-075, 0.375rem) var(--dimension-100, 0.5rem);
    border-left: 3px solid transparent;
    color: var(--color-text, #000);
    text-decoration: none;
  }

  .nav a:hover {
    text-decoration: underline;
  }

  .nav a[aria-current="page"] {
    border-left-color: var(--color-foreground-primary, #000);
    font-weight: 600;
  }

  .main {
    display: grid;
    gap: var(--dimension-200, 1rem);
    min-width: 0;
  }

  .search {
    display: grid;
    gap: var(--dimension-075, 0.375rem);
  }

  .search label {
    font-weight: 600;
  }

  .search input {
    max-width: 24rem;
    padding: var(--dimension-075, 0.375rem) var(--dimension-100, 0.5rem);
    border: 1px solid var(--color-border, #999);
    border-radius: var(--dimension-radius-small, 2px);
    background: var(--color-background, #fff);
    color: var(--color-text, #000);
    font: inherit;
  }

  .search input:disabled {
    opacity: 0.6;
  }

  .search input:focus-visible {
    outline: 2px solid var(--color-focus-ring, #2463c8);
    outline-offset: 2px;
  }

  .status,
  .empty {
    margin: 0;
    color: var(--color-text-muted, #666);
  }

  .products {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
    gap: var(--dimension-200, 1rem);
  }

  .product {
    display: grid;
    align-content: start;
    gap: var(--dimension-075, 0.375rem);
    padding: var(--dimension-200, 1rem);
    border: 1px solid var(--color-border, #ccc);
    border-radius: var(--dimension-radius-medium, 4px);
    background: var(--color-background, #fff);
  }

  .product .name {
    margin: 0;
    font-size: var(--typography-heading-5-font-size, 1.25rem);
    line-height: var(--typography-heading-5-line-height, 1.3);
  }

  .product p {
    margin: 0;
  }
</style>
