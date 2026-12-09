<!--
  Comparison tray: a second hydrated island, placed elsewhere on the page.
  It has no props of its own; it reads the store the product finder writes to.
-->
<script lang="ts">
  import { compare, MAX_COMPARE } from "../lib/compare.svelte";
</script>

<section class="tray" aria-labelledby="islands-compare-heading">
  <h2 id="islands-compare-heading" class="heading">Your comparison</h2>
  <p class="status">{compare.items.length} of {MAX_COMPARE} selected</p>

  {#if compare.items.length === 0}
    <p class="hint">
      Add up to {MAX_COMPARE} products from the finder. This box is a separate
      island that shares a store with it.
    </p>
  {:else}
    <ol class="list">
      {#each compare.items as item (item.id)}
        <li>
          <a href={item.url}>{item.name}</a>
          <button
            type="button"
            class="remove"
            aria-label={`Remove ${item.name}`}
            onclick={() => compare.toggle(item)}>×</button
          >
        </li>
      {/each}
    </ol>
    <button type="button" class="clear" onclick={() => compare.clear()}>Clear</button>
  {/if}
</section>

<style>
  .tray {
    position: sticky;
    top: var(--dimension-200, 1rem);
    display: grid;
    gap: var(--dimension-100, 0.5rem);
    padding: var(--dimension-200, 1rem);
    border: 1px solid var(--color-border, #ccc);
    border-radius: var(--dimension-radius-medium, 4px);
    background: var(--color-background, #fff);
  }

  .heading {
    margin: 0;
    font-size: 1.25rem;
    line-height: 1.4;
  }

  .status,
  .hint {
    margin: 0;
    color: var(--color-text-muted, #666);
  }

  .list {
    margin: 0;
    padding-left: 1.25rem;
    display: grid;
    gap: var(--dimension-050, 0.25rem);
  }

  .list a {
    color: var(--color-text-link, #06c);
  }

  .remove,
  .clear {
    font: inherit;
    border: 1px solid var(--color-border, #999);
    border-radius: var(--dimension-radius-small, 2px);
    background: var(--color-background, #fff);
    color: var(--color-text, #000);
    cursor: pointer;
  }

  .remove {
    margin-left: var(--dimension-075, 0.375rem);
    padding: 0 0.4rem;
    line-height: 1.4;
  }

  .clear {
    justify-self: start;
    padding: 0.25rem 0.75rem;
  }

  .remove:focus-visible,
  .clear:focus-visible,
  .list a:focus-visible {
    outline: 2px solid var(--color-focus-ring, #2065c9);
    outline-offset: 2px;
  }
</style>
