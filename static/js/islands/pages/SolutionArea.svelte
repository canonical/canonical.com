<!--
  One solution area on /solutions: its images, title, product links, a row of
  logos and a closing quote, news item or call to action. The markup is the
  real page's, in Vanilla's classes.
-->
<script lang="ts">
  import Image from "../lib/Image.svelte";
  import { LogoSection } from "../vanilla";
  import type { SolutionArea } from "./solutions";

  interface Props {
    area: SolutionArea;
    /** Load the images straight away: the first area is above the fold. */
    eager?: boolean;
  }

  let { area, eager = false }: Props = $props();

  const loading = $derived(eager ? "auto" : "lazy");
</script>

{#snippet title()}
  <h2><a href={area.href}>{area.title}&nbsp;&rsaquo;</a></h2>
  <p>{area.description}</p>
{/snippet}

{#snippet heading()}
  {#if area.spaciousHeading}
    <div class="p-section--shallow">{@render title()}</div>
  {:else}
    {@render title()}
  {/if}
{/snippet}

<!-- The area that ends in a strip has less padding, as on the real page. -->
<div
  class="{area.story?.type === 'strip'
    ? 'p-section--shallow'
    : 'p-section'} section-heading"
  id={area.id}
>
  <div class="p-section--shallow">
    <div class="p-image-container u-hide--medium u-hide--small">
      <Image
        url={area.images.large}
        alt=""
        width="2748"
        height="1146"
        hi_def
        {loading}
        class="p-image-container__image"
      />
    </div>
    <div class="p-image-container u-hide--large">
      <Image
        url={area.images.small}
        alt=""
        width="864"
        height="576"
        hi_def
        {loading}
        class="p-image-container__image"
      />
    </div>
  </div>

  {#if area.links.length}
    <div class="row">
      <div class="col-6">{@render heading()}</div>
      <div class="col-3">
        <ul class="p-list--divided row">
          {#each area.links as link, index (link.href)}
            <li
              class="p-list__item col-3 col-medium-3"
              class:u-no-padding--top={index === 0}
            >
              {#if index === 0}<hr class="p-rule--muted u-hide--large" />{/if}
              <a href={link.href}>{link.text}</a>
            </li>
          {/each}
        </ul>
      </div>
    </div>
  {:else}
    <div class="p-section--shallow">{@render title()}</div>
  {/if}

  <div class="u-fixed-width">
    <div class="p-section--shallow">
      <hr class="p-rule--muted" />
      <h3 class="p-text--small-caps">{area.logos.title}</h3>
      <LogoSection logos={area.logos.items} dense={area.logos.dense} />
      {#if area.logos.more}
        <a href={area.logos.more.href} aria-label={area.logos.more.label}
          >{area.logos.more.text}</a
        >
      {/if}
    </div>

    {#if area.story?.type === "strip"}
      <hr class="p-rule--muted" />
      <div class="p-strip">
        <p class="p-heading--2">{area.story.text}</p>
        <a class="p-button--positive" href={area.story.link.href}
          >{area.story.link.text}</a
        >
      </div>
    {:else if area.story}
      <div class="p-section--shallow">
        <hr class="p-rule--muted" />
        <div class="row">
          <div class="col-3">
            <div class="p-image-wrapper u-sv2">
              <Image {...area.story.logo} class="p-image-container__image" />
            </div>
          </div>
          <div class="col-6">
            {#if area.story.type === "quote"}
              <p class="p-heading--4"><i>{area.story.quote}</i></p>
              <hr class="p-rule--muted" />
              <div class="row">
                <div class="col-3 col-medium-3">
                  <p class="p-heading--5 u-no-margin--bottom">
                    {area.story.name}
                  </p>
                </div>
                <div class="col-3 col-medium-3">
                  <p class="u-text--muted">
                    {area.story.role}<br />{area.story.company}
                  </p>
                </div>
              </div>
              <hr class="p-rule--muted" />
            {:else}
              <p class="p-heading--4">{area.story.text}</p>
            {/if}
            <a href={area.story.link.href} aria-label={area.story.link.label}
              >{area.story.link.text}</a
            >
          </div>
        </div>
      </div>
    {/if}
  </div>
</div>
