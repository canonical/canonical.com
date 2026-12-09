<!--
  /data/kafka (templates/data/kafka/index.html) rebuilt as one island: seven
  Vanilla macros, compiled to Svelte components, and the trademark notice in
  Vanilla's classes. Each macro gets the arguments the Jinja page passes it,
  as props; slots are HTML strings, as the {% call %} blocks render them.
  Nothing on it is interactive, so it's built with `hydrate: false` and ships
  no JavaScript.

  The "Contact us" links open a Marketo form on the real page
  (js-invoke-modal and load_form()); here they go to /contact-us.
-->
<svelte:options runes />

<script lang="ts">
  import {
    VfDataSpotlight,
    VfEqualHeights,
    VfHero,
    VfLogoSection,
    VfPricingBlock,
    VfResources,
    VfTieredList,
  } from "../vanilla";
</script>

<div class="kafka-page">
  <VfHero
    title_text="Enterprise support for Apache Kafka"
    layout="25/75"
    blocks={[
      {
        type: "description",
        padding: "shallow",
        item: {
          type: "html",
          content:
            '<p><span class="p-chip--branded"><i class="p-icon--circle-of-friends"></i><span class="p-chip__value">Supported with Ubuntu Pro</span></span></p>' +
            "<p>Unlock a robust, open source foundation for your mission-critical streaming workloads. Canonical&rsquo;s Apache Kafka automation and artifacts provide you with up to 15 years of security maintenance, 24/7 SLA-backed support, and expert consulting services to meet your specific requirements.</p>",
        },
      },
      {
        type: "cta-block",
        padding: "shallow",
        item: {
          primary: {
            content_html: "Contact us",
            attrs: { href: "/contact-us", class: "p-button--positive" },
          },
        },
      },
      {
        type: "signpost_image",
        item: {
          is_highlighted: false,
          attrs: {
            src: "https://assets.ubuntu.com/v1/72dd0e93-kafka_signpost_1.png",
            alt: "",
          },
        },
      },
    ]}
  />

  <VfLogoSection
    title={{ text: "Run Apache Kafka across public and private clouds" }}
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
    description={"<p>When you use our Apache Kafka artifacts, you benefit from optimized configurations for every cloud. You can run Apache Kafka on public clouds, or in your private data center on top of MAAS and MicroCloud, OpenStack, or VMWare.</p>"}
  />

  <VfDataSpotlight
    title={{ text: "Our offering by the numbers" }}
    blocks={[
      {
        stat: '100+<br class="u-hide--small"> clusters',
        headline: "Relying on our services",
        description:
          "Our stack is tried and tested in production in numerous sectors ranging from banking to aerospace engineering.",
        link: { url: "/data/kafka#get-in-touch", text: "Contact us&nbsp;&rsaquo;" },
      },
      {
        stat: '10+<br class="u-hide--small"> automations',
        headline: "To scale your operations",
        description:
          "Includes deployment, scaling, backups, restores, auto-tuning, encryption, monitoring, and upgrades.",
        link: {
          url: "https://canonical.com/data/kafka/docs/4/how-to/",
          text: "Check our automation&nbsp;&rsaquo;",
        },
      },
      {
        stat: '~&nbsp;30<br class="u-hide--small"> minutes',
        headline: "To get started",
        description:
          "Get up and running quickly in your local lab environment or your live production infrastructure setup.",
        link: {
          url: "https://canonical.com/data/kafka/docs/4/tutorial/",
          text: "Try it yourself&nbsp;&rsaquo;",
        },
      },
    ]}
  />

  <!-- vf_tiered_list numbers its slots: list_item_title_1, list_item_description_1… -->
  <VfTieredList
    is_list_full_width_on_tablet
    title={"<h2>Apache Kafka deployment options</h2>"}
    list_item_title_1={'<h3 class="p-heading--5">Container</h3>'}
    list_item_description_1={
      "<p>Get our Apache Kafka container to benefit from a minimalist and self-contained solution for deploying Apache Kafka clusters in all of your environments.</p>" +
      '<a href="https://hub.docker.com/r/ubuntu/kafka" class="p-button">Try the container</a>'
    }
    list_item_title_2={'<h3 class="p-heading--5">Software operator</h3>'}
    list_item_description_2={
      "<p>Our software operator helps you automate the operations of your Apache Kafka clusters including deployment, scaling, encryption, and upgrades.</p>" +
      '<a href="https://charmhub.io/kafka" class="p-button">Check our software operator</a>'
    }
  />

  <VfEqualHeights
    title_text="Popular Apache Kafka use cases"
    attrs={{ id: "4-columns-responsive" }}
    highlight_images
    subtitle_text=""
    items={[
      {
        title_text: "Backbone of microservices-based architectures",
        image_html:
          '<img src="https://assets.ubuntu.com/v1/28364838-backbone.png" class="p-image-container__image" width="284" height="426" alt="" />',
        description_html:
          "<p>Apache Kafka is often used as a performant asynchronous communication middleware to allow distinct microservices to exchange data in real time. It also reduces tight coupling and cascading failures, improving the overall resiliency of the solution.</p>",
      },
      {
        title_text: "Real-time analytics and business intelligence",
        image_html:
          '<img src="https://assets.ubuntu.com/v1/f3701d30-real_time_analytics.png" class="p-image-container__image" width="284" height="426" alt="" />',
        description_html:
          "<p>Apache Kafka enables enterprises to transition from delayed batch processing to real-time operational insights. It is often used to capture, transform, and process live data streams to power real-time dashboards, automated fraud detection, and dynamic pricing models.</p>",
      },
      {
        title_text: "Enterprise data hub",
        image_html:
          '<img src="https://assets.ubuntu.com/v1/2146b23e-enterprise.png" class="p-image-container__image" width="284" height="426" alt="" />',
        description_html:
          "<p>Apache Kafka is a powerful solution to break down data silos by establishing a centralized, high-throughput event as a universal data hub, continuously ingesting and synchronizing information across distributed systems.</p>",
      },
      {
        title_text: "Logs aggregation and observability",
        image_html:
          '<img src="https://assets.ubuntu.com/v1/b222e12e-logs.png" class="p-image-container__image" width="284" height="426" alt="" />',
        description_html:
          "<p>Apache Kafka is uniquely suited to handle the massive scale and high frequency of data generated by edge devices or by large-scale distributed systems. It acts as a high-capacity buffer for routing layer to reliably aggregate telemetry and logs across your enterprise infrastructure before feeding them into specialized monitoring, SIEM, and observability platforms.</p>",
      },
    ]}
  />

  <VfPricingBlock
    title_text="Apache Kafka support services"
    tiers={[
      {
        tier_price_text: "Subscription-based",
        tier_price_explanation: "",
        tier_offerings: [
          { list_item_style: "ticked", list_item_content_html: "Security maintenance" },
          { list_item_style: "ticked", list_item_content_html: "24/7 phone and ticket support" },
          { list_item_style: "ticked", list_item_content_html: "SLA-backed firefighting support" },
          { list_item_style: "ticked", list_item_content_html: "Managed deployments" },
          { list_item_style: "ticked", list_item_content_html: "And much more" },
        ],
      },
      {
        tier_price_text: "On-demand",
        tier_price_explanation: "",
        tier_offerings: [
          { list_item_style: "ticked", list_item_content_html: "Workshops" },
          { list_item_style: "ticked", list_item_content_html: "Deployment packages" },
          { list_item_style: "ticked", list_item_content_html: "Consulting packages" },
          { list_item_style: "ticked", list_item_content_html: "Trainings" },
          { list_item_style: "ticked", list_item_content_html: "And much more" },
        ],
      },
    ]}
    section_description={
      '<p>Whether you are exploring Apache Kafka or need deep expertise to scale your deployments and meet your SLAs, our subscription-based services &ndash; including <a href="https://ubuntu.com/pro">Ubuntu Pro</a> &ndash; are designed to support your team and free them from time-consuming and error-prone tasks.</p>' +
      "<p>Our on-demand services help you address specific challenges by designing the right solutions, providing targeted knowledge transfer, or delivering timely expert consulting tailored to your needs.</p>" +
      '<div class="p-cta-block"><a href="https://canonical.com/data/services" class="p-button">More details on our services</a></div>'
    }
  />

  <VfResources
    title={{ text: "Community and support" }}
    padding="deep"
    blocks={[
      {
        type: "resources",
        render_images: false,
        render_categories: true,
        categories: [
          {
            title: "Connect with the community",
            items: [
              {
                title: {
                  text: "Matrix chat",
                  link_attrs: { href: "https://matrix.to/#/#charmhub-data-platform:ubuntu.com" },
                },
              },
            ],
          },
          {
            title: "Contact us",
            items: [
              { title: { text: "Tell us more about your needs", link_attrs: { href: "/contact-us" } } },
            ],
          },
          {
            title: "Read more",
            items: [
              { title: { text: "Data backups", link_attrs: { href: "https://ubuntu.com/engage/data-backups" } } },
              {
                title: {
                  text: "How to choose a DBMS",
                  link_attrs: { href: "https://ubuntu.com/engage/choose-a-database" },
                },
              },
              {
                title: {
                  text: "Database cloud migration",
                  link_attrs: { href: "https://ubuntu.com/engage/database-cloud-migration" },
                },
              },
            ],
          },
          {
            title: "Contribute",
            items: [
              {
                title: {
                  text: "Software operator for Apache Kafka",
                  link_attrs: { href: "https://github.com/canonical/kafka-operator" },
                },
              },
            ],
          },
        ],
      },
    ]}
  />

  <section class="p-section">
    <div class="row">
      <hr class="p-rule" />
      <div class="col-start-large-7 col-6">
        <p class="u-text--muted">
          Apache&reg;, Apache Kafka, Kafka&reg;, and the Kafka logo are either
          registered trademarks or trademarks of the Apache Software Foundation
          in the United States and/or other countries.
        </p>
      </div>
    </div>
  </section>
</div>

<style>
  /* The real page's inline style. The hero is rendered by VfHero, so the
     rule is global, kept to this page by .kafka-page. */
  @media screen and (max-width: 1035px) {
    .kafka-page :global(.p-section--hero .p-image-container__image) {
      max-width: 18.75rem;
    }
  }
</style>
