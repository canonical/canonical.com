<!--
  Product summary: a static island. It is rendered at build time and never
  hydrated, so it ships no JavaScript. Its CSS (and the Badge's) is in
  islands.css like every other island's.
-->
<script lang="ts">
  import { Badge } from "@canonical/svelte-ds-global";
  import type { CategoryCount } from "../lib/types";

  interface Props {
    total: number;
    categories: CategoryCount[];
    builtAt: string;
  }

  let { total, categories, builtAt }: Props = $props();

  const built = $derived(
    new Intl.DateTimeFormat("en-GB", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: "UTC",
    }).format(new Date(builtAt))
  );
</script>

<div class="summary">
  <p class="lead">
    <Badge value={total} /> products across <Badge value={categories.length} /> meganav sections
  </p>
  <ul class="sections">
    {#each categories as category (category.label)}
      <li>{category.label} <Badge value={category.count} /></li>
    {/each}
  </ul>
  <p class="meta">
    Rendered at build time on {built} UTC from <code>navigation.yaml</code>. This island
    ships no JavaScript.
  </p>
</div>

<style>
  .summary {
    display: grid;
    gap: var(--dimension-100, 0.5rem);
  }

  .lead,
  .meta {
    margin: 0;
  }

  .lead {
    font-size: 1.25rem;
  }

  .meta {
    color: var(--color-text-muted, #666);
    font-size: 0.875rem;
  }

  .sections {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--dimension-100, 0.5rem) var(--dimension-200, 1rem);
  }

  .sections li {
    display: inline-flex;
    align-items: center;
    gap: var(--dimension-075, 0.375rem);
  }
</style>
