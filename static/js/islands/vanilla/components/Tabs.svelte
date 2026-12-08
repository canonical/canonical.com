<!--
  Vanilla's tabs (p-tabs) with the ARIA tabs pattern, in place of the site's
  tabbed-content.js: arrow keys, Home and End move between tabs and show the
  one they land on. Each panel is the `panel` snippet, given its tab.

    <Tabs label="Packaging formats" tabs={[{ id: "snaps", label: "Snaps" }]}>
      {#snippet panel(tab)}…{/snippet}
    </Tabs>
-->
<script lang="ts" generics="T extends { id: string; label: string }">
  import type { Snippet } from "svelte";

  interface Props {
    /** The tab list's accessible name. */
    label: string;
    tabs: T[];
    panel: Snippet<[T]>;
    /** The id of the tab that's shown; the first by default. */
    selected?: string;
  }

  let { label, tabs, panel, selected = $bindable() }: Props = $props();

  const current = $derived(selected ?? tabs[0]?.id);
  const buttons: HTMLButtonElement[] = [];

  function onkeydown(event: KeyboardEvent, index: number) {
    const last = tabs.length - 1;
    const moves: Record<string, number> = {
      ArrowLeft: index === 0 ? last : index - 1,
      ArrowRight: index === last ? 0 : index + 1,
      Home: 0,
      End: last,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selected = tabs[next].id;
    buttons[next]?.focus();
  }
</script>

<div class="p-tabs">
  <div class="p-tabs__list" role="tablist" aria-label={label}>
    {#each tabs as tab, index (tab.id)}
      <div class="p-tabs__item">
        <button
          bind:this={buttons[index]}
          type="button"
          class="p-tabs__link"
          role="tab"
          id={tab.id}
          aria-selected={tab.id === current}
          aria-controls="{tab.id}-tab"
          tabindex={tab.id === current ? 0 : -1}
          onclick={() => (selected = tab.id)}
          onkeydown={(event) => onkeydown(event, index)}
        >
          {tab.label}
        </button>
      </div>
    {/each}
  </div>
</div>
<div>
  {#each tabs as tab (tab.id)}
    <div
      role="tabpanel"
      id="{tab.id}-tab"
      aria-labelledby={tab.id}
      tabindex="0"
      hidden={tab.id !== current}
    >
      {@render panel(tab)}
    </div>
  {/each}
</div>
