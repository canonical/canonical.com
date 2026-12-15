<!--
  /solutions rebuilt as one island, in Vanilla's classes. On large screens
  every solution area shows, with a sticky side navigation that follows the
  scroll (SideNavigation, in place of active-nav-scroll.js). Up to 1036px
  the areas are an accordion (the real page's inline script). The content is
  in pages/solutions.ts.
-->
<script lang="ts">
  import Image from "../lib/Image.svelte";
  import SolutionArea from "../pages/SolutionArea.svelte";
  import { areas, industries } from "../pages/solutions";
  import { SideNavigation } from "../vanilla";

  // The build renders the large-screen page, with every area open; on
  // smaller screens the areas close once the island hydrates.
  let small = $state(false);
  let expanded: Record<string, boolean> = $state({});

  $effect(() => {
    const query = window.matchMedia("(max-width: 1036px)");
    const update = () => (small = query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  });
</script>

<section class="p-section--hero">
  <div class="p-suru--25-75">
    <div class="row--25-75">
      <div class="col">
        <h1>
          Bring your vision and your hardware.
          <br />
          We'll help you with the rest.
        </h1>
        <p>Deliver innovation at speed with trusted open source solutions.</p>
        <a href="/contact-us" class="p-button--positive">Get in touch</a>
      </div>
    </div>
  </div>
</section>

<section class="p-section">
  <div class="row">
    <aside class="col-3 u-hide--medium u-hide--small">
      <SideNavigation
        links={areas.map(({ id, title }) => ({ id, label: title }))}
      />
    </aside>
    <main class="col-9 col-medium-6">
      {#each areas as area, index (area.id)}
        {@const open = !small || Boolean(expanded[area.id])}
        {#if index > 0}
          <hr class="p-rule--muted u-hide--large u-no-margin--bottom" />
        {/if}
        <button
          type="button"
          class="p-accordion__tab u-hide--large"
          id="{area.id}__label"
          aria-controls="{area.id}__section"
          aria-expanded={Boolean(expanded[area.id])}
          onclick={() => (expanded[area.id] = !expanded[area.id])}
        >
          <!-- The real page's markup has a space before the label. -->
          {" "}<span class="u-default-max-width">{area.title}</span>
        </button>
        <div
          id="{area.id}__section"
          class="p-accordion__section"
          aria-labelledby="{area.id}__label"
          aria-hidden={!open}
          hidden={!open}
        >
          <SolutionArea {area} eager={index === 0} />
        </div>
      {/each}
    </main>
  </div>
</section>

<section class="p-section">
  <div class="row">
    <hr class="p-rule u-hide--small u-hide--medium" />
    <div class="col-9 col-start-large-4">
      <div class="p-section--shallow">
        <h2>Browse solutions by industry</h2>
      </div>
    </div>
    <div class="p-section--shallow">
      <div class="p-equal-height-row--wrap">
        {#each industries as industry (industry.href)}
          <div class="p-equal-height-row__col">
            <div class="p-equal-height-row__item">
              <div
                class="{industry.tall
                  ? 'p-image-container--2-3-on-large'
                  : 'p-image-container'} u-hide--medium u-hide--small"
              >
                <Image
                  url={industry.images.large}
                  alt=""
                  width="568"
                  height="852"
                  hi_def
                  loading="lazy"
                  class="p-image-container__image"
                />
              </div>
              <div class="p-image-container u-hide--large">
                <Image
                  url={industry.images.small}
                  alt=""
                  width="864"
                  height="576"
                  hi_def
                  loading="lazy"
                  class="p-image-container__image"
                />
              </div>
            </div>
            <div class="p-equal-height-row__item">
              <hr class="p-rule--highlight" />
              <h3 class="p-heading--5">
                <a href={industry.href}>{industry.title}</a>
              </h3>
            </div>
            <p class="p-equal-height-row__item">{industry.description}</p>
          </div>
        {/each}
      </div>
    </div>
  </div>
</section>
<hr class="p-rule is-fixed-width" />

<section class="p-strip">
  <div class="p-section">
    <div class="row">
      <div class="col-9 col-start-large-4">
        <h2>
          Don’t see your solution?
          <br />
          Let’s build it together.
        </h2>
        <p>
          Tell us about your problem, and we’ll help you solve it. It’s what we
          do best.
        </p>
        <div class="p-cta-block">
          <a href="/contact-us" class="p-button--positive">Get in touch</a>
          <a href="/consulting">Browse consulting services&nbsp;&rsaquo;</a>
        </div>
      </div>
    </div>
  </div>
</section>
