<script lang="ts">
  import {
    Announcement,
    Badge,
    Breadcrumbs,
    Modal,
    type BreadcrumbItem,
  } from "@canonical/svelte-ds-global";

  type Criticality = "information" | "success" | "warning" | "error";
  type Choice = Criticality | "none";

  interface Props {
    /** Products in the meganav's products panel (navigation.yaml). */
    productCount: number;
    /** This page's place in the site, for the breadcrumbs. */
    trail: BreadcrumbItem[];
  }

  let { productCount, trail }: Props = $props();

  const CHOICES: { value: Choice; label: string }[] = [
    { value: "none", label: "None" },
    { value: "information", label: "Information" },
    { value: "success", label: "Success" },
    { value: "warning", label: "Warning" },
    { value: "error", label: "Error" },
  ];
  const CRITICALITIES: Criticality[] = [
    "information",
    "success",
    "warning",
    "error",
  ];
  const MESSAGES: Record<Criticality, { heading: string; body: string }> = {
    information: {
      heading: "Rendered at build time",
      body: "This announcement was in the page's HTML before any JavaScript ran.",
    },
    success: {
      heading: "Hydrated",
      body: "The controls work because this island's JavaScript has attached to the HTML the build rendered.",
    },
    warning: {
      heading: "Work in progress",
      body: "Announcement and Modal come from pragma's work-in-progress set. Their APIs may change before they are stable.",
    },
    error: {
      heading: "Not for production pages yet",
      body: "This is an example page, kept out of search results with noindex.",
    },
  };
  const START: Choice = "information";

  let criticality = $state<Choice>(START);
  // Deliberately the starting value: the controls change it, reset() restores it.
  // svelte-ignore state_referenced_locally
  let value = $state(productCount);
  let capped = $state(false);

  // An emptied number field binds to null; the badge and the text need a number.
  const count = $derived(Math.max(0, Math.round(Number(value) || 0)));
  const modifier = $derived(criticality === "none" ? undefined : criticality);
  const message = $derived(MESSAGES[modifier ?? "information"]);
  const countNote = $derived(
    capped && count > 999
      ? `${count.toLocaleString("en-GB")}, capped`
      : count > 999
        ? `${count.toLocaleString("en-GB")}, shortened by the badge's formatter`
        : count.toLocaleString("en-GB")
  );
  const changed = $derived(
    criticality !== START || count !== productCount || capped
  );

  function reset(): void {
    criticality = START;
    value = productCount;
    capped = false;
  }
</script>

<div class="showcase">
  <Breadcrumbs items={trail} />

  <div class="controls">
    <fieldset class="field">
      <legend>Criticality</legend>
      <div class="choices">
        {#each CHOICES as choice (choice.value)}
          <label class="choice">
            <input
              type="radio"
              name="pragma-showcase-criticality"
              value={choice.value}
              bind:group={criticality}
            />
            {choice.label}
          </label>
        {/each}
      </div>
    </fieldset>
    <div class="field">
      <label for="pragma-showcase-value">Badge value</label>
      <div class="value">
        <input type="range" min="0" max="5000" aria-label="Badge value" bind:value />
        <input id="pragma-showcase-value" type="number" min="0" bind:value />
      </div>
    </div>
    <label class="check">
      <input type="checkbox" bind:checked={capped} />
      Cap at 999+
    </label>
  </div>

  <div class="samples">
    <section class="sample">
      <h3 class="name">Badge <span class="status">stable</span></h3>
      <p class="line">
        <Badge value={count} criticality={modifier} {capped} />
        <span class="note">{countNote}</span>
      </p>
      <p class="line">
        {#each CRITICALITIES as level (level)}
          <Badge value={productCount} criticality={level} />
        {/each}
        <span class="note">the four criticalities; {productCount} meganav products</span>
      </p>
    </section>

    <section class="sample">
      <h3 class="name">Announcement <span class="status wip">work in progress</span></h3>
      <Announcement criticality={modifier} heading={message.heading}>
        {message.body}
      </Announcement>
    </section>

    <section class="sample">
      <h3 class="name">Modal <span class="status wip">work in progress</span></h3>
      <p class="note">
        A native &lt;dialog&gt;, opened with the browser's invoker commands, so
        focus, the backdrop and Escape come from the platform.
      </p>
      <Modal closedby="any">
        {#snippet trigger(triggerProps)}
          <button type="button" class="button" disabled={!changed} {...triggerProps}>
            Reset the controls…
          </button>
        {/snippet}
        {#snippet children(closeProps, close)}
          <Modal.Header>Reset the controls?</Modal.Header>
          <Modal.Content>
            The criticality, the badge value and the cap go back to how this
            island was built.
          </Modal.Content>
          <Modal.Footer>
            <button type="button" class="button" {...closeProps}>Keep my changes</button>
            <button
              type="button"
              class="button primary"
              onclick={() => {
                reset();
                close();
              }}>Reset</button
            >
          </Modal.Footer>
        {/snippet}
      </Modal>
    </section>
  </div>
</div>

<style>
  .showcase {
    display: grid;
    gap: var(--dimension-300, 1.5rem);
    padding: var(--dimension-300, 1.5rem);
    border: 1px solid var(--color-border, #ccc);
    border-radius: var(--dimension-radius-medium, 4px);
    background: var(--color-background, #fff);
    color: var(--color-text, #000);
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: var(--dimension-200, 1rem) var(--dimension-400, 2rem);
    padding-bottom: var(--dimension-300, 1.5rem);
    border-bottom: 1px solid var(--color-border, #ccc);
  }

  .field {
    display: grid;
    gap: var(--dimension-075, 0.375rem);
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .field legend,
  .field > label {
    padding: 0;
    font-weight: 600;
  }

  .choices,
  .value {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--dimension-100, 0.5rem) var(--dimension-200, 1rem);
  }

  .choice,
  .check {
    display: inline-flex;
    align-items: center;
    gap: var(--dimension-050, 0.25rem);
  }

  .value input[type="number"] {
    width: 6em;
    padding: var(--dimension-050, 0.25rem) var(--dimension-100, 0.5rem);
    border: 1px solid var(--color-border, #999);
    border-radius: var(--dimension-radius-small, 2px);
    background: var(--color-background, #fff);
    color: var(--color-text, #000);
  }

  .samples {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
    gap: var(--dimension-300, 1.5rem);
  }

  .sample {
    display: grid;
    align-content: start;
    gap: var(--dimension-150, 0.75rem);
    min-width: 0;
  }

  .name {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: var(--dimension-100, 0.5rem);
    margin: 0;
    font-size: var(--typography-heading-5-font-size, 1.25rem);
    line-height: var(--typography-heading-5-line-height, 1.3);
  }

  .status {
    padding: 0 var(--dimension-075, 0.375rem);
    line-height: 1.6;
    border: 1px solid var(--color-border, #999);
    border-radius: var(--dimension-radius-small, 2px);
    color: var(--color-text-muted, #666);
    font-size: 0.75rem;
    font-weight: 400;
  }

  .status.wip {
    border-color: var(--color-border-warning, #c7162b);
  }

  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--dimension-100, 0.5rem);
    margin: 0;
  }

  .note {
    margin: 0;
    color: var(--color-text-muted, #666);
    font-size: 0.875rem;
  }

  .button {
    justify-self: start;
    padding: var(--dimension-075, 0.375rem) var(--dimension-200, 1rem);
    border: 1px solid var(--color-border, #999);
    border-radius: var(--dimension-radius-small, 2px);
    background: var(--color-foreground-secondary, #f2f2f2);
    color: var(--color-text, #000);
    font: inherit;
    cursor: pointer;
  }

  .button:hover:not(:disabled) {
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

  .button:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  .button:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--color-focus-ring, #2463c8);
    outline-offset: 2px;
  }
</style>
