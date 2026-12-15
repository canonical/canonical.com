<!--
  Renders a Vanilla macro compiled by scripts/vanilla_macros.py. The generated
  components (generated/VfHero.svelte and the rest) are thin wrappers around
  this one.

  Props are the macro's arguments. Slots (where the macro calls caller()) are
  props too: an HTML string goes into the macro as the slot's content, the
  way a Jinja {% call %} block's body does; a snippet renders in the slot's
  place. See renderMacro() in runtime.mjs. The macro's HTML is parsed into
  elements, so the island hydrates normally, including any pragma or Svelte
  components inside the snippets.

  The markup is Vanilla's, so render this outside pragma's `.ds` territory:
  in an island with `territory: "vanilla"` (see islands.config.mjs).
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { parseHtml, type HtmlNode } from "./html.mjs";
  import { renderMacro } from "./runtime.mjs";

  interface Props {
    /** A compiled macro, from generated/_macros. */
    macro: unknown;
    /** The wrapper component's props: arguments and slots. */
    props: Record<string, unknown>;
  }

  let { macro, props }: Props = $props();

  const snippets = $derived(
    Object.fromEntries(
      Object.entries(props).filter(([, value]) => typeof value === "function")
    ) as Record<string, Snippet>
  );
  const nodes: HtmlNode[] = $derived(parseHtml(renderMacro(macro, props)));
</script>

{#snippet tree(nodes: HtmlNode[])}
  {#each nodes as node}
    {#if node.type === "text"}
      {@html node.html}
    {:else if node.type === "slot"}
      {@render snippets[node.name]?.()}
    {:else if node.void}
      <svelte:element this={node.tag} {...node.attrs} />
    {:else}
      <svelte:element this={node.tag} {...node.attrs}>{@render tree(node.children)}</svelte:element>
    {/if}
  {/each}
{/snippet}

{@render tree(nodes)}
