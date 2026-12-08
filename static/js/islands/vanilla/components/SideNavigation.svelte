<!--
  Vanilla's sticky side navigation (p-side-navigation) for the sections of a
  page, in place of the site's active-nav-scroll.js: the link of the section
  being read gets `is-active`, by the same rule. That is the last section
  whose top has passed a line 13% down the viewport, or the last section once
  the page can't scroll further (trailing sections may never reach the line).
-->
<script lang="ts">
  interface Link {
    /** The id of the section the link goes to. */
    id: string;
    label: string;
  }

  let { links }: { links: Link[] } = $props();

  const ACTIVATION_LINE_RATIO = 0.13;
  // Fractional layout heights mean the scroll offset rarely hits its max.
  const BOTTOM_TOLERANCE = 2;

  // svelte-ignore state_referenced_locally
  let active = $state(links[0]?.id);

  $effect(() => {
    const sections = links
      .map((link) => document.getElementById(link.id))
      .filter((section) => section !== null);

    function update() {
      const maxScroll =
        document.documentElement.scrollHeight - window.innerHeight;
      if (maxScroll > 0 && window.scrollY >= maxScroll - BOTTOM_TOLERANCE) {
        active = sections.at(-1)?.id ?? active;
        return;
      }
      const line = window.innerHeight * ACTIVATION_LINE_RATIO;
      // Above the first section, keep the current link.
      const current = sections.findLast(
        (section) => section.getBoundingClientRect().top <= line
      );
      if (current) active = current.id;
    }

    let queued = false;
    function requestUpdate() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        update();
      });
    }

    update();
    window.addEventListener("scroll", requestUpdate, { passive: true });
    window.addEventListener("resize", requestUpdate);
    return () => {
      window.removeEventListener("scroll", requestUpdate);
      window.removeEventListener("resize", requestUpdate);
    };
  });
</script>

<div class="p-side-navigation is-sticky u-top-4rem">
  <ul class="p-side-navigation__list">
    {#each links as link (link.id)}
      <li class="p-side-navigation__item">
        <a
          class="p-side-navigation__link"
          class:is-active={link.id === active}
          href="#{link.id}">{link.label}</a
        >
      </li>
    {/each}
  </ul>
</div>
