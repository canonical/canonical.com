<!--
  Vanilla and pragma in one island. VfHero and VfBasicSection are Vanilla's
  vf_hero and vf_basic_section macros, compiled to Svelte components at build
  time (static/js/islands/vanilla). The island's territory is "vanilla", so
  Vanilla styles their markup; pragma's Badge and Modal carry `.ds` on their own
  roots, so pragma styles them.

  Everything goes in as props, the description slot included, as an HTML
  string. Only the CTA slot is a snippet, because it holds live Svelte
  content: the buttons change the pragma badge. The section takes the same
  arguments as the vf_basic_section call in templates/islands-example/
  index.html, so the page shows the Jinja render and the Svelte render one
  after the other. Only the id differs.
-->
<script lang="ts">
  import { Badge, Modal } from "@canonical/svelte-ds-global";
  import PragmaButton from "../lib/PragmaButton.svelte";
  import { VfBasicSection, VfHero } from "../vanilla";

  interface Props {
    /** Products in the meganav's products panel (navigation.yaml). */
    productCount: number;
  }

  let { productCount }: Props = $props();

  // Deliberately the starting value: the buttons change it, the modal resets it.
  // svelte-ignore state_referenced_locally
  let count = $state(productCount);
</script>

{#snippet cta()}
  <button type="button" class="p-button--positive" onclick={() => count++}>
    Add one
  </button>
  <Modal closedby="any">
    {#snippet trigger(triggerProps)}
      <button
        type="button"
        class="p-button"
        disabled={count === productCount}
        {...triggerProps}
      >
        Reset…
      </button>
    {/snippet}
    {#snippet children(closeProps, close)}
      <Modal.Header>Reset the badge?</Modal.Header>
      <Modal.Content>It goes back to {productCount}.</Modal.Content>
      <Modal.Footer>
        <!-- Inside the dialog's `.ds`, so pragma-styled, not .p-button. -->
        <PragmaButton {...closeProps}>Keep it</PragmaButton>
        <PragmaButton
          primary
          onclick={() => {
            count = productCount;
            close();
          }}>Reset</PragmaButton
        >
      </Modal.Footer>
    {/snippet}
  </Modal>
  <Badge value={count} criticality="information" />
{/snippet}

<VfHero
  title_text="Vanilla and pragma in one island"
  subtitle_text="Vanilla's vf_hero macro as a Svelte component, with pragma components in its slots."
  layout="50/50"
  description={"<p>The layout, type and buttons are Vanilla's, and this text is an HTML string prop. The badge and the reset dialog are pragma's, and keep their own styles inside Vanilla's markup.</p>"}
  {cta}
/>

<VfBasicSection
  label_text="Product Overview"
  title={{ text: "Ubuntu Server" }}
  subtitle={{
    text: "The world's most popular Linux server platform, now with enhanced security and performance features.",
  }}
  items={[
    {
      type: "description",
      item: {
        type: "html",
        content:
          "\n          <p>\n            Ubuntu Server provides the best value scale-out performance available.\n            It includes everything you need to deploy and operate OpenStack, Kubernetes, and a wide range of workloads.\n          </p>\n        ",
      },
    },
    {
      type: "image",
      item: {
        aspect_ratio: "16-9",
        caption_html: "Ubuntu Server running in production environment",
        attrs: {
          src: "https://assets.ubuntu.com/v1/9b4c074f-Kernelt%20industries-80-short.png",
          class: "another-classname",
          alt: "Ubuntu Server dashboard",
        },
      },
    },
    {
      type: "list",
      item: {
        list_items: [
          { list_item_type: "tick", content: "Enhanced security with AppArmor and live kernel patching" },
          { list_item_type: "tick", content: "Optimized performance for cloud and container workloads" },
          { list_item_type: "tick", content: "10-year long term support with regular security updates" },
        ],
      },
    },
    {
      type: "code-block",
      item: {
        content:
          "\n          # Install Ubuntu Server\n          sudo apt update\n          sudo apt install ubuntu-server\n          \n          # Enable security features\n          sudo ufw enable\n          sudo ufw default deny incoming\n        ",
      },
    },
    {
      type: "logo-block",
      item: {
        logos: [
          { attrs: { src: "https://assets.ubuntu.com/v1/38fdfd23-Dell-logo.png", alt: "Dell Technologies" } },
          { attrs: { src: "https://assets.ubuntu.com/v1/cd5f636a-hp-logo.png", alt: "Hewlett Packard" } },
          { attrs: { src: "https://assets.ubuntu.com/v1/f90702cd-lenovo-logo.png", alt: "Lenovo" } },
        ],
      },
    },
    {
      type: "cta-block",
      item: {
        primary: { content_html: "Download Ubuntu Server", attrs: { href: "#" } },
        secondaries: [
          { content_html: "View Documentation", attrs: { href: "#" } },
          { content_html: "Contact Sales", attrs: { href: "#" } },
        ],
        link: {
          content_html: "Learn more about Ubuntu Server ›",
          attrs: { href: "#" },
        },
      },
    },
  ]}
  attrs={{ id: "mixed-content-section-svelte" }}
/>
