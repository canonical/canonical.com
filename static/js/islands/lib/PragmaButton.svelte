<!--
  A button in pragma's tokens, for use inside pragma components such as
  Modal: their `.ds` root stops Vanilla's .p-button. It stands in until
  @canonical/svelte-ds-global has a button, and follows PragmaShowcase's
  styles. With `href`, it renders a link.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAnchorAttributes, HTMLButtonAttributes } from "svelte/elements";

  interface Props extends HTMLButtonAttributes {
    /** The dialog's main action. */
    primary?: boolean;
    /** Render a link to this URL instead of a button. */
    href?: string;
    children: Snippet;
  }

  let { primary = false, href, children, ...rest }: Props = $props();
</script>

{#if href}
  <a {href} class={["button", { primary }]} {...rest as HTMLAnchorAttributes}>
    {@render children()}
  </a>
{:else}
  <button type="button" class={["button", { primary }]} {...rest}>
    {@render children()}
  </button>
{/if}

<style>
  .button {
    display: inline-block;
    padding: var(--dimension-075, 0.375rem) var(--dimension-200, 1rem);
    border: 1px solid var(--color-border, #999);
    border-radius: var(--dimension-radius-small, 2px);
    background: var(--color-foreground-secondary, #f2f2f2);
    color: var(--color-text, #000);
    font: inherit;
    text-decoration: none;
    cursor: pointer;
  }

  .button:hover {
    background: var(--color-foreground-secondary-hover, #e5e5e5);
  }

  .button.primary {
    border-color: transparent;
    background: var(--color-foreground-primary, #000);
    color: var(--color-text-onForegroundPrimary, #fff);
  }

  .button.primary:hover {
    background: var(--color-foreground-primary-hover, #333);
  }

  .button:focus-visible {
    outline: 2px solid var(--color-focus-ring, #2463c8);
    outline-offset: 2px;
  }
</style>
