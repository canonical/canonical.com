<!--
  Product finder: a hydrated island.

  The build renders it with every product listed, so the full list is in the
  HTML that crawlers read. After hydration the search box and filters work,
  and "Add to comparison" writes to the store the comparison tray reads.
-->
<script lang="ts">
  import { Badge } from "@canonical/svelte-ds-global";
  import { compare } from "../lib/compare.svelte";
  import type { Product } from "../lib/types";

  interface Props {
    products: Product[];
    categories: string[];
  }

  let { products, categories }: Props = $props();

  const ALL = "All products";
  const FEATURED = "Featured";

  let active = $state(ALL);
  let query = $state("");

  const filters = $derived([
    { label: ALL, count: products.length },
    { label: FEATURED, count: products.filter((p) => p.featured).length },
    ...categories.map((label) => ({
      label,
      count: products.filter((p) => p.categories.includes(label)).length,
    })),
  ]);

  const visible = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return products.filter((product) => {
      const inFilter =
        active === ALL ||
        (active === FEATURED
          ? product.featured
          : product.categories.includes(active));
      const matches =
        !q || `${product.name} ${product.description}`.toLowerCase().includes(q);
      return inFilter && matches;
    });
  });
</script>

<div class="finder">
  <div class="controls">
    <label class="search">
      <span class="search-label">Search products</span>
      <input type="search" bind:value={query} placeholder="Kubernetes, IoT, security…" />
    </label>
    <div class="filters" role="group" aria-label="Filter by meganav section">
      {#each filters as filter (filter.label)}
        <button
          type="button"
          class="filter"
          aria-pressed={active === filter.label}
          onclick={() => (active = filter.label)}
        >
          {filter.label}
          <Badge value={filter.count} />
        </button>
      {/each}
    </div>
  </div>

  <p class="count" aria-live="polite">Showing {visible.length} of {products.length}</p>

  <ul class="grid">
    {#each visible as product (product.id)}
      {@const picked = compare.has(product.id)}
      <li class="card">
        <h3 class="name"><a href={product.url}>{product.name}</a></h3>
        <p class="description">{product.description}</p>
        {#if product.categories.length}
          <p class="tags">{product.categories.join(" · ")}</p>
        {/if}
        <button
          type="button"
          class="pick"
          aria-pressed={picked}
          disabled={!picked && compare.full}
          onclick={() => compare.toggle(product)}
        >
          {picked ? "Remove from comparison" : "Add to comparison"}
        </button>
      </li>
    {:else}
      <li class="empty">No products match “{query}”.</li>
    {/each}
  </ul>
</div>

<style>
  .finder {
    display: grid;
    gap: var(--dimension-200, 1rem);
  }

  .controls {
    display: grid;
    gap: var(--dimension-150, 0.75rem);
  }

  .search {
    display: grid;
    gap: var(--dimension-050, 0.25rem);
    max-inline-size: 28rem;
  }

  .search-label {
    font-weight: 600;
  }

  .search input {
    font: inherit;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--color-border, #999);
    border-radius: var(--dimension-radius-small, 2px);
    background: var(--color-background, #fff);
    color: var(--color-text, #000);
  }

  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: var(--dimension-100, 0.5rem);
  }

  .filter {
    display: inline-flex;
    align-items: center;
    gap: var(--dimension-075, 0.375rem);
    font: inherit;
    padding: 0.25rem 0.75rem;
    border: 1px solid var(--color-border, #999);
    border-radius: 999px;
    background: var(--color-background, #fff);
    color: var(--color-text, #000);
    cursor: pointer;
  }

  .filter[aria-pressed="true"] {
    border-color: var(--color-text, #000);
    box-shadow: inset 0 0 0 1px var(--color-text, #000);
  }

  .count {
    margin: 0;
    color: var(--color-text-muted, #666);
  }

  .grid {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
    gap: var(--dimension-200, 1rem);
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: var(--dimension-075, 0.375rem);
    padding: var(--dimension-200, 1rem);
    border: 1px solid var(--color-border, #ccc);
    border-radius: var(--dimension-radius-medium, 4px);
    background: var(--color-background, #fff);
  }

  .name {
    margin: 0;
    font-size: 1.125rem;
    line-height: 1.4;
  }

  .name a {
    color: var(--color-text-link, #06c);
  }

  .description,
  .tags {
    margin: 0;
  }

  .tags {
    color: var(--color-text-muted, #666);
    font-size: 0.875rem;
  }

  .pick {
    margin-top: auto;
    align-self: start;
    font: inherit;
    font-size: 0.875rem;
    padding: 0.25rem 0.75rem;
    border: 1px solid var(--color-border, #999);
    border-radius: var(--dimension-radius-small, 2px);
    background: var(--color-background, #fff);
    color: var(--color-text, #000);
    cursor: pointer;
  }

  .pick[aria-pressed="true"] {
    background: var(--color-text, #000);
    color: var(--color-background, #fff);
  }

  .pick:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .empty {
    color: var(--color-text-muted, #666);
  }

  .search input:focus-visible,
  .filter:focus-visible,
  .pick:focus-visible,
  .name a:focus-visible {
    outline: 2px solid var(--color-focus-ring, #2065c9);
    outline-offset: 2px;
  }
</style>
