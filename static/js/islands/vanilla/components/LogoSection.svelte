<!--
  Vanilla's logo section (p-logo-section) from a list of logos. Each logo is
  the site's image() options (lib/image.ts), so it goes through Cloudinary,
  unless `optimise` is false, for logos a page links directly.
-->
<script lang="ts">
  import Image from "../../lib/Image.svelte";
  import type { ImageOptions } from "../../lib/image";

  interface Props {
    logos: ImageOptions[];
    /** p-logo-section--dense: smaller gaps between the logos. */
    dense?: boolean;
    /** Through Cloudinary with a srcset, as image() does. */
    optimise?: boolean;
  }

  let { logos, dense = false, optimise = true }: Props = $props();
</script>

<div class={dense ? "p-logo-section--dense" : "p-logo-section"}>
  <div class="p-logo-section__items">
    {#each logos as logo (logo.url)}
      <div class="p-logo-section__item">
        {#if optimise}
          <Image {...logo} class="p-logo-section__logo" />
        {:else}
          <img
            class="p-logo-section__logo"
            src={logo.url}
            alt={logo.alt}
            width={logo.width}
            height={logo.height}
          />
        {/if}
      </div>
      <!-- The items are inline blocks, spaced by the whitespace between them
           in the real pages' markup. Svelte drops that whitespace, so put it
           back. -->
      {" "}
    {/each}
  </div>
</div>
