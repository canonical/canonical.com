<!--
  A demo page, mostly Vanilla with a few pragma components. Vanilla's macros
  (compiled to Svelte components) and classes build the page: the hero, the
  logo strip, the basic section, the form and the closing CTA. Pragma adds
  the breadcrumbs, the notice, the counter on the form and the review
  dialog. Each pragma component carries `.ds` on its own root, so pragma
  styles it inside Vanilla's layout (the island's territory is "vanilla").

  The form's state lives in Svelte: the pragma badge counts the Vanilla
  checkboxes, and the pragma dialog summarises the choices. Nothing is sent;
  the dialog links on to /contact-us.
-->
<script lang="ts">
  import {
    Announcement,
    Badge,
    Breadcrumbs,
    Modal,
  } from "@canonical/svelte-ds-global";
  import PragmaButton from "../lib/PragmaButton.svelte";
  import {
    VfBasicSection,
    VfCtaSection,
    VfHero,
    VfLogoSection,
  } from "../vanilla";

  const PRODUCTS = [
    "PostgreSQL",
    "MySQL",
    "MongoDB",
    "Valkey",
    "Spark",
    "Kafka",
    "OpenSearch",
    "etcd",
    "Cassandra",
  ];
  const COVERAGE = ["Weekday", "24/7"];
  const ENVIRONMENTS = [
    "Public cloud",
    "Private cloud",
    "Kubernetes",
    "Bare metal",
  ];

  let products: string[] = $state([]);
  let coverage = $state("24/7");
  let environment = $state(ENVIRONMENTS[0]);

  const productList = $derived(
    new Intl.ListFormat("en", { type: "conjunction" }).format(products)
  );
</script>

<div class="demo-page">
  <div class="row">
    <div class="col-12 breadcrumbs">
      <Breadcrumbs
        items={[
          { url: "/", label: "Home" },
          { url: "/islands-example", label: "Svelte islands example" },
          { key: "demo", label: "Data support request", current: true },
        ]}
      />
    </div>
  </div>

  <div class="row">
    <div class="col-12 notice">
      <Announcement criticality="information" heading="This is a demo page">
        Vanilla's macros and classes build the page. The breadcrumbs, this
        notice, the counter and the review dialog are pragma components.
      </Announcement>
    </div>
  </div>

  <VfHero
    title_text="Support for your open source data stack"
    layout="50/50"
    description={"<p>Security maintenance, 24/7 support and expert consulting for the databases and big data applications Canonical packages, on any cloud. Pick what you run below, then continue to the contact form.</p>"}
    cta={
      '<a class="p-button--positive" href="#request">Build your request</a>' +
      '<a class="p-button" href="/islands-example/data">Explore data solutions</a>'
    }
  />

  <VfLogoSection
    title={{ text: "Run it on public and private clouds" }}
    blocks={[
      {
        type: "logo-block",
        item: {
          logos: [
            { src: "https://assets.ubuntu.com/v1/f8fbd78c-openstack_logo_1.png", alt: "OpenStack" },
            { src: "https://assets.ubuntu.com/v1/cfe1bb8a-microcloud_logo_1.png", alt: "MicroCloud" },
            { src: "https://assets.ubuntu.com/v1/cf4bde95-vmware_logo_1.png", alt: "VMware" },
            { src: "https://assets.ubuntu.com/v1/18fad36a-aws_logo_1.png", alt: "AWS" },
            { src: "https://assets.ubuntu.com/v1/eebb672a-google_cloud_logo_1.png", alt: "Google Cloud" },
            { src: "https://assets.ubuntu.com/v1/655ecd38-microsoft_azure_logo_1.png", alt: "Microsoft Azure" },
          ],
        },
      },
    ]}
  />

  <VfBasicSection
    title={{ text: "What support covers" }}
    items={[
      {
        type: "description",
        item: {
          type: "html",
          content:
            "<p>A subscription keeps your data applications patched and gives your team people to call. On-demand services help with a specific project.</p>",
        },
      },
      {
        type: "list",
        item: {
          list_items: [
            { list_item_type: "tick", content: "Up to 15 years of security maintenance" },
            { list_item_type: "tick", content: "24/7 phone and ticket support" },
            { list_item_type: "tick", content: "SLA-backed firefighting support" },
            { list_item_type: "tick", content: "Workshops, deployment and consulting packages, and trainings" },
          ],
        },
      },
    ]}
  />

  <section class="p-section" id="request">
    <div class="row--25-75">
      <hr class="p-rule" />
      <div class="col">
        <h2>Build your request</h2>
      </div>
      <div class="col">
        <form autocomplete="off" onsubmit={(event) => event.preventDefault()}>
          <div class="p-section--shallow" role="group" aria-labelledby="request-products">
            <p class="p-heading--5" id="request-products">
              Products <Badge value={products.length} criticality="information" />
            </p>
            <div class="options">
              {#each PRODUCTS as product (product)}
                <label class="p-checkbox">
                  <input
                    type="checkbox"
                    class="p-checkbox__input"
                    value={product}
                    bind:group={products}
                    aria-labelledby="product-{product}"
                  />
                  <span class="p-checkbox__label" id="product-{product}">{product}</span>
                </label>
              {/each}
            </div>
            <p class="u-off-screen" aria-live="polite">
              {products.length} selected
            </p>
          </div>

          <div class="p-section--shallow" role="radiogroup" aria-labelledby="request-coverage">
            <p class="p-heading--5" id="request-coverage">Coverage</p>
            {#each COVERAGE as option (option)}
              <label class="p-radio">
                <input
                  type="radio"
                  class="p-radio__input"
                  name="coverage"
                  value={option}
                  bind:group={coverage}
                  aria-labelledby="coverage-{option}"
                />
                <span class="p-radio__label" id="coverage-{option}">{option}</span>
              </label>
            {/each}
          </div>

          <div class="p-section--shallow">
            <label for="request-environment" class="p-heading--5">Where do you run it?</label>
            <select id="request-environment" bind:value={environment}>
              {#each ENVIRONMENTS as option (option)}
                <option value={option}>{option}</option>
              {/each}
            </select>
          </div>

          <Modal closedby="any">
            {#snippet trigger(triggerProps)}
              <!-- Outside the dialog, so a Vanilla button. -->
              <button
                type="button"
                class="p-button--positive"
                disabled={products.length === 0}
                {...triggerProps}
              >
                Review request
              </button>
            {/snippet}
            {#snippet children(closeProps)}
              <Modal.Header>Review your request</Modal.Header>
              <Modal.Content>
                <p>Products: {productList}</p>
                <p>Coverage: {coverage}</p>
                <p>Runs on: {environment}</p>
              </Modal.Content>
              <Modal.Footer>
                <!-- Inside the dialog's `.ds`, so pragma-styled, not .p-button. -->
                <PragmaButton {...closeProps}>Edit request</PragmaButton>
                <PragmaButton primary href="/contact-us">Continue to contact form</PragmaButton>
              </Modal.Footer>
            {/snippet}
          </Modal>
          {#if products.length === 0}
            <p class="u-text--muted">Pick at least one product to review your request.</p>
          {/if}
        </form>
      </div>
    </div>
  </section>

  <VfCtaSection
    title_text="Rather talk it through?"
    variant="block"
    description={"<p>Ask us about support, training or consulting for your data stack.</p>"}
    cta={'<a href="/contact-us" class="p-button--positive">Contact us</a>'}
  />
</div>

<style>
  .breadcrumbs {
    padding-top: 1.5rem;
  }

  .notice {
    padding-top: 1rem;
  }

  /* Vanilla's checkboxes, in as many columns as fit. */
  .options {
    columns: 3 10rem;
  }

  .options > :global(label) {
    break-inside: avoid;
  }
</style>
