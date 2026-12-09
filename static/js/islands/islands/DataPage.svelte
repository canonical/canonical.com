<!--
  /data (templates/data/index.html and data/tabs/*.html) rebuilt as one
  island. Three Vanilla macros (compiled to Svelte components) with the
  arguments the Jinja page passes them, the rest Vanilla's markup written in
  Svelte. The packaging formats are Vanilla's tabs, which the real page
  drives with tabbed-content.js; here Tabs does it, so the island is
  hydrated.

  The "Get in touch" links open a Marketo form on the real page; here they go
  to /contact-us.
-->
<svelte:options runes />

<script lang="ts">
  import Image from "../lib/Image.svelte";
  import {
    LogoSection,
    Tabs,
    VfEqualHeights,
    VfLinkedLogoSection,
    VfTieredList,
  } from "../vanilla";
</script>

<div class="data-page">
  <section class="p-section--hero u-no-padding--bottom">
    <div class="row--50-50-on-large">
      <div class="col">
        <h1>Enterprise-grade solutions<br />for your mission critical data</h1>
      </div>
      <div class="col">
        <div class="p-section--shallow">
          <p>
            Data flows better with the right tools. Canonical offers security,
            compliance, and lifecycle management solutions for the most popular
            open source databases and big data applications, on any cloud.
          </p>
        </div>
        <div class="p-cta-block">
          <a class="p-button--positive" href="/contact-us">Get in touch</a>
        </div>
      </div>
    </div>
  </section>

  <VfLinkedLogoSection
    title_text=""
    layout="25/75"
    top_rule_variant="none"
    links={[
      {
        href: "/data/postgresql",
        text: "PostgreSQL&nbsp;&rsaquo;",
        label: "Learn more about PostgreSQL",
        image_attrs: {
          src: "https://assets.ubuntu.com/v1/44403a2d-postgresql_logo_mark.png",
          alt: "",
          width: "107",
          height: "312",
        },
      },
      {
        href: "/data/mysql",
        text: "MySQL&nbsp;&rsaquo;",
        label: "Learn more about MySQL",
        image_attrs: {
          src: "https://assets.ubuntu.com/v1/ec74a6a5-mysql.png",
          alt: "",
          width: "852",
          height: "480",
        },
      },
      {
        href: "/data/mongodb",
        text: "MongoDB&nbsp;&rsaquo;",
        label: "Learn more about MongoDB",
        image_attrs: {
          src: "https://assets.ubuntu.com/v1/da9761f5-mongodb.png",
          alt: "",
          width: "852",
          height: "480",
        },
      },
      {
        href: "/data/valkey",
        text: "Valkey&nbsp;&rsaquo;",
        label: "Learn more about Valkey",
        image_attrs: {
          src: "https://assets.ubuntu.com/v1/fc75b6bf-valkey.png",
          alt: "",
          width: "852",
          height: "480",
        },
      },
      {
        href: "/data/spark",
        text: "Spark&nbsp;&rsaquo;",
        label: "Learn more about Spark",
        image_attrs: {
          src: "https://assets.ubuntu.com/v1/4527eb20-apache_spark.png",
          alt: "",
          width: "852",
          height: "480",
        },
      },
      {
        href: "/data/kafka",
        text: "Kafka&nbsp;&rsaquo;",
        label: "Learn more about Kafka",
        image_attrs: {
          src: "https://assets.ubuntu.com/v1/7118eb45-kafka.png",
          alt: "",
          width: "852",
          height: "480",
        },
      },
      {
        href: "/data/opensearch",
        text: "OpenSearch&nbsp;&rsaquo;",
        label: "Learn more about OpenSearch",
        image_attrs: {
          src: "https://assets.ubuntu.com/v1/d79505ed-opensearch.png",
          alt: "",
          width: "852",
          height: "480",
        },
      },
      {
        href: "/data/etcd",
        text: "etcd&nbsp;&rsaquo;",
        label: "Learn more about etcd",
        image_attrs: {
          src: "https://assets.ubuntu.com/v1/f30078ad-etcd.png",
          alt: "",
          width: "852",
          height: "480",
        },
      },
      {
        href: "/data/cassandra",
        text: "Cassandra&nbsp;&rsaquo;",
        label: "Learn more about Cassandra",
        image_attrs: {
          src: "https://assets.ubuntu.com/v1/af4ce55a-cassandra.png",
          alt: "",
          width: "852",
          height: "480",
          style: "max-width: 120px; max-height: 72px; object-fit: contain;",
        },
      },
    ]}
  />

  <section class="p-section u-no-padding--top">
    <div class="row--50-50">
      <hr class="p-rule" />
      <div class="col-6">
        <h2>Security, support, and automation across clouds</h2>
      </div>
      <div class="col-6">
        <p>
          Receive support, deploy, and automate the lifecycle management of your
          open source databases and big data applications across public clouds,
          Kubernetes, virtual (VM), and bare metal machines.
        </p>
        <div class="u-fixed-width">
          <!-- Each logo goes through the site's image() helper (lib/image.ts). -->
          <LogoSection
            logos={[
              { url: "https://assets.ubuntu.com/v1/9faa9b91-aws-logo.png", alt: "AWS", width: 125, height: 256, hi_def: true, loading: "lazy" },
              { url: "https://assets.ubuntu.com/v1/f53b5c3a-microsoft_azure_logo.png", alt: "Microsoft Azure", width: 272, height: 312, hi_def: true, loading: "lazy" },
              { url: "https://assets.ubuntu.com/v1/9eff127d-google_cloud_logo.png", alt: "Google Cloud", width: 369, height: 312, hi_def: true, loading: "lazy" },
              { url: "https://assets.ubuntu.com/v1/ed406468-oracle_new_logo.png", alt: "Oracle", width: 312, height: 312, hi_def: true, loading: "lazy" },
              { url: "https://assets.ubuntu.com/v1/db869316-vmware_logo_s.png", alt: "VMWare", width: 322, height: 312, hi_def: true, loading: "lazy" },
              { url: "https://assets.ubuntu.com/v1/e27a7f51-kubernetes_logo.png", alt: "Kubernetes", width: 104, height: 312, hi_def: true, loading: "lazy" },
              { url: "https://assets.ubuntu.com/v1/3f2ac020-amazon_kubernetes_services.png", alt: "Amazon Kubernetes Services", width: 111, height: 312, hi_def: true, loading: "lazy" },
              { url: "https://assets.ubuntu.com/v1/94509f8a-amazon_eks_logo.png", alt: "Amazon EKS", width: 106, height: 312, hi_def: true, loading: "lazy" },
              { url: "https://assets.ubuntu.com/v1/d9d5c92d-google_gke_logo.png", alt: "Google GKE", width: 111, height: 312, hi_def: true, loading: "lazy" },
              { url: "https://assets.ubuntu.com/v1/f9096c4a-kubernetes_logo_1.png", alt: "Canonical Kubernetes", width: 396, height: 312, hi_def: true, loading: "lazy" },
              { url: "https://assets.ubuntu.com/v1/13c01f2f-canonical_openstack.png", alt: "Canonical OpenStack", width: 378, height: 312, hi_def: true, loading: "lazy" },
              { url: "https://assets.ubuntu.com/v1/49a4cfe3-maas_logo.png", alt: "Canonical MAAS", width: 249, height: 312, hi_def: true, loading: "lazy" },
              { url: "https://assets.ubuntu.com/v1/0f1f1fc0-microcloud_logo.png", alt: "Canonical MicroCloud", width: 393, height: 312, hi_def: true, loading: "lazy" },
            ]}
          />
        </div>
      </div>
    </div>
  </section>

  <section class="p-section">
    <div class="row--50-50">
      <hr class="p-rule" />
      <div class="col-6">
        <h2>Multiple packaging formats to meet your environment needs</h2>
      </div>
      <div class="col-6">
        <div class="p-section--shallow">
          <p>
            We provide our open source databases and big data applications in
            various packaging formats, enabling you to seamlessly integrate them
            with your current automation systems or use them as the foundation
            for a new one.
          </p>
        </div>
        <div>
          <Tabs
            label="Packaging formats"
            tabs={[
              {
                id: "containers",
                label: "Containers",
                title: "Security maintained, hardened containers",
                paragraphs: [
                  "We deliver all our data applications as Ubuntu-based container images that meet the security, stability, and compliance requirements of cloud-native software.",
                  "Data applications containers comply with the Open Container Initiative’s (OCI) image format specification, can be stored in any OCI-compliant container registry, and are supported on all CNCF compliant Kubernetes distributions.",
                ],
                image: "https://assets.ubuntu.com/v1/f1b930ee-containers.png",
                link: { href: "https://ubuntu.com/containers", text: "Learn more about our containers\u00a0›" },
              },
              {
                id: "snaps",
                label: "Snaps",
                title: "Self-contained, sandboxed applications",
                paragraphs: [
                  "Where applicable, we deliver supported data applications as snaps – a type of application package that bundles the application itself, along with all its libraries and dependencies, into a single compressed file.",
                  "This allows for rigorous confinement, meaning that every stage of the application installation and operation can be kept secure.",
                ],
                image: "https://assets.ubuntu.com/v1/69998913-snaps.png",
                link: { href: "https://snapcraft.io/docs", text: "Learn more about Snaps\u00a0›" },
              },
              {
                id: "debs",
                label: "Debs",
                title: "Debian Package Archives",
                paragraphs: [
                  "Where applicable, we offer deb packages for a seamless integration with your Ubuntu installations.",
                  "Debian (deb) packages are archive files that contain all the necessary components for a specific piece of software. They generally include binaries, executables and libraries, configuration files, and install and removal scripts.",
                ],
                image: "https://assets.ubuntu.com/v1/6e68b0fb-debs.png",
                link: {
                  href: "https://ubuntu.com/about/release-cycle#packaging-formats",
                  text: "Learn more about Debs\u00a0›",
                },
              },
              {
                id: "operators",
                label: "Software operators",
                title: "Lifecycle management on all clouds",
                paragraphs: [
                  "Our software operators enable you to use a single codebase to automate the lifecycle management of your data applications across public clouds, Kubernetes, virtual (VM) and bare metal machines. This includes supporting services like observability, identity, secrets, and more.",
                  "This is possible thanks to Juju and charms. Juju is an open source orchestration engine that enables the deployment, integration, and lifecycle management of applications at any scale, on any infrastructure. A charm is an operator – business logic encapsulated in reusable software packages that automate every aspect of an application's life.",
                ],
                image: "https://assets.ubuntu.com/v1/d6f43b07-software_operators.png",
                link: { href: "https://canonical.com/juju", text: "Learn more about Charms\u00a0›" },
              },
            ]}
          >
            {#snippet panel(format)}
              <div class="row">
                <div class="col">
                  <h3 class="p-heading--5">{format.title}</h3>
                  {#each format.paragraphs as paragraph}
                    <p>{paragraph}</p>
                  {/each}
                  <div class="p-section--shallow u-hide--medium">
                    <div class="p-image-container is-highlighted">
                      <Image
                        url={format.image}
                        alt=""
                        width="1800"
                        height="1013"
                        hi_def
                        loading="lazy"
                      />
                    </div>
                  </div>
                  <div class="tabs-cta">
                    <a href={format.link.href}>{format.link.text}</a>
                  </div>
                </div>
              </div>
            {/snippet}
          </Tabs>
        </div>
      </div>
    </div>
  </section>

  <VfEqualHeights
    title_text={"A complete solution<br />for your data use cases"}
    items={[
      {
        title_text: "Fully integrated system",
        description_html:
          "<p>A single vendor for all your data needs. A complete, fully open source data solutions portfolio founded on Ubuntu and Canonical enterprise-grade orchestration products.</p>",
      },
      {
        title_text: "Data warehouse",
        description_html:
          "<p>Centralize analytics for structured data processing. Perform terabyte-scale querying on multi-cloud PostgreSQL clusters and enable business intelligence dashboards and reporting.</p>",
      },
      {
        title_text: "Data lakehouse",
        description_html:
          "<p>Handle petabytes of unstructured data for AI/ML preparation. Integrations with Apache Spark and Kubeflow support model training on raw logs or sensor data.</p>",
      },
      {
        title_text: "Streaming and Real-Time Analytics",
        description_html:
          "<p>Perform low-latency streaming analytics using Apache kafka for event ingestion, integrated with PostgreSQL, OpenSearch, and spark on Ubuntu for real-time processing across clouds.</p>",
      },
    ]}
    description={
      "<p>Unify your data lifecycle, from warehousing to streaming, with secure, scalable Ubuntu-based solutions to simplify infrastructure and power your workloads.</p>" +
      '<p><a class="p-button--positive" href="/contact-us">Discuss your use case</a></p>'
    }
  />

  <section class="p-section">
    <div class="row">
      <hr />
      <div class="col-6">
        <h2>Proven security, automation, and reliability</h2>
      </div>
    </div>
    <div class="grid-row">
      <div class="grid-col-8">
        <div class="p-equal-height-row--wrap">
          <div class="p-equal-height-row__col is-borderless">
            <div class="p-equal-height-row__item">
              <div class="p-image-container p-image-container--square is-cover is-highlighted">
                <img src="https://assets.ubuntu.com/v1/71cc81de-support.png" class="p-image-container__image" width="852" height="852" alt="" />
              </div>
              <hr class="p-rule--highlight" />
            </div>
            <div class="p-equal-height-row__item">
              <p class="p-heading--5">Up to 15 years of support</p>
            </div>
            <div class="p-equal-height-row__item">
              <p>Get up to 15 years of security maintenance for critical and high severity issues across the full stack, and up to 15 years of break-fix support on selected releases with weekday or 24/7 coverage.</p>
            </div>
          </div>
          <div class="p-equal-height-row__col is-borderless">
            <div class="p-equal-height-row__item">
              <div class="p-image-container p-image-container--square is-cover is-highlighted">
                <img src="https://assets.ubuntu.com/v1/e006612f-hardening.png" class="p-image-container__image" width="852" height="852" alt="" />
              </div>
              <hr class="p-rule--highlight" />
            </div>
            <div class="p-equal-height-row__item">
              <p class="p-heading--5">Hardening and compliance</p>
            </div>
            <div class="p-equal-height-row__item">
              <p>All artifacts are thoroughly hardened and thoughtfully configured with secure defaults out of the box, ensuring they meet the rigorous demands of modern security and compliance frameworks.</p>
            </div>
          </div>
          <div class="p-equal-height-row__col is-borderless">
            <div class="p-equal-height-row__item">
              <div class="p-image-container p-image-container--square is-cover is-highlighted">
                <img src="https://assets.ubuntu.com/v1/bd9dabac-multi_cloud.png" class="p-image-container__image" width="852" height="852" alt="" />
              </div>
              <hr class="p-rule--highlight" />
            </div>
            <div class="p-equal-height-row__item">
              <p class="p-heading--5">Multi-cloud and airgap ready</p>
            </div>
            <div class="p-equal-height-row__item">
              <p>From security and break fix support to automation, our data solutions are made to work on all public, private and hybrid cloud environments, including airgapped deployments.</p>
            </div>
          </div>
          <div class="p-equal-height-row__col is-borderless">
            <div class="p-equal-height-row__item">
              <div class="p-image-container p-image-container--square is-cover is-highlighted">
                <img src="https://assets.ubuntu.com/v1/720a7a51-open_source.png" class="p-image-container__image" width="852" height="852" alt="" />
              </div>
              <hr class="p-rule--highlight" />
            </div>
            <div class="p-equal-height-row__item">
              <p class="p-heading--5">Open source automation</p>
            </div>
            <div class="p-equal-height-row__item">
              <p>Our automation helps streamline your site reliability engineering. Canonical data solutions simplify operations at any scale, with advanced features for deployment scaling, security, backup, and monitoring.</p>
            </div>
          </div>
          <a href="https://www.ubuntu.com/pro">Get security maintenance with Ubuntu Pro&nbsp;&rsaquo;</a>
        </div>
      </div>
    </div>
  </section>

  <section class="p-section u-no-padding--bottom">
    <!-- vf_tiered_list numbers its slots: list_item_title_1, list_item_description_1… -->
    <VfTieredList
      is_description_full_width_on_desktop={false}
      is_list_full_width_on_tablet
      title={"<h2>Our services</h2>"}
      description={
        "<p>Whether you need supported packages or expert help to scale deployments and meet SLAs, our subscription supports your team and eliminates time-consuming, error-prone tasks. Our on-demand services address specific challenges with custom solutions, targeted knowledge transfer, or timely expert consulting.</p>" +
        '<p><a class="p-button--positive" href="/contact-us">Get in touch</a></p>'
      }
      list_item_title_1={'<h3 class="p-heading--5">Subscription-based</h3>'}
      list_item_description_1={
        '<ul class="p-list--divided">' +
        '<li class="p-list__item is-ticked">Security maintenance</li>' +
        '<li class="p-list__item is-ticked">24/7 phone and ticket support</li>' +
        '<li class="p-list__item is-ticked">SLA-backed firefighting support</li>' +
        '<li class="p-list__item is-ticked">Managed deployments</li>' +
        "</ul>"
      }
      list_item_title_2={'<h3 class="p-heading--5">On-demand</h3>'}
      list_item_description_2={
        '<ul class="p-list--divided">' +
        '<li class="p-list__item is-ticked">Workshops</li>' +
        '<li class="p-list__item is-ticked">Deployment packages</li>' +
        '<li class="p-list__item is-ticked">Ops consultancy packages</li>' +
        '<li class="p-list__item is-ticked">Trainings</li>' +
        "</ul>"
      }
    />
  </section>

  <section class="p-section">
    <div class="row p-section--shallow">
      <hr class="p-rule-muted" />
      <h2 class="p-text--small-caps">
        These companies trust Canonical to run their open source data platform
      </h2>
    </div>
    <div class="u-fixed-width">
      <!-- Linked directly on the real page, not through image(). -->
      <LogoSection
        optimise={false}
        logos={[
          { url: "https://assets.ubuntu.com/v1/788e434d-bt_logo.png", alt: "BT", width: 13, height: 32 },
          { url: "https://assets.ubuntu.com/v1/4a6a5fa8-deutsche_telekom.png", alt: "Deutsche Telekom", width: 32, height: 32 },
          { url: "https://assets.ubuntu.com/v1/7e02dc6b-ibm_logo_1.png", alt: "IBM", width: 16, height: 32 },
          { url: "https://assets.ubuntu.com/v1/50e4bdac-intel_new_logo.png", alt: "Intel", width: 16, height: 32 },
          { url: "https://assets.ubuntu.com/v1/f53b5c3a-microsoft_azure_logo.png", alt: "Microsoft Azure", width: 28, height: 32 },
          { url: "https://assets.ubuntu.com/v1/51dfa33e-cisco_logo.png", alt: "Cisco", width: 26, height: 32 },
          { url: "https://assets.ubuntu.com/v1/55357fcc-nvidia_logo.png", alt: "Nvidia", width: 32, height: 32 },
          { url: "https://assets.ubuntu.com/v1/02bfe494-nec_logo.png", alt: "NEC", width: 20, height: 32 },
          { url: "https://assets.ubuntu.com/v1/8ab0bbe7-hp_logo.png", alt: "Hewlett Packard", width: 13, height: 32 },
          { url: "https://assets.ubuntu.com/v1/3273252a-swissquote_logo.png", alt: "Swissquote", width: 44, height: 32 },
          { url: "https://assets.ubuntu.com/v1/3ed20843-yahoo_jp_logo.png", alt: "Yahoo Japan", width: 26, height: 32 },
          { url: "https://assets.ubuntu.com/v1/93179bf1-verizon_logo.png", alt: "Verizon", width: 32, height: 32 },
          { url: "https://assets.ubuntu.com/v1/dfcf1be9-bell_logo.png", alt: "Bell", width: 10, height: 32 },
          { url: "https://assets.ubuntu.com/v1/3ae576e9-amd_logo.png", alt: "AMD", width: 23, height: 32 },
          { url: "https://assets.ubuntu.com/v1/a2ca7cd8-china_telecom_logo.png", alt: "China Telecom", width: 32, height: 32 },
          { url: "https://assets.ubuntu.com/v1/978097e3-dell_logo.png", alt: "Dell", width: 42, height: 32 },
          { url: "https://assets.ubuntu.com/v1/8bc70046-scania_logo.png", alt: "Scania", width: 43, height: 32 },
          { url: "https://assets.ubuntu.com/v1/dad383c3-rabobank_logo.png", alt: "Rabobank", width: 32, height: 32 },
        ]}
      />
    </div>
  </section>

  <section class="p-section">
    <div class="row p-section--shallow">
      <hr class="p-rule-muted" />
      <h2>Community and support</h2>
    </div>
    <div class="row--25-75">
      <div class="col">
        <div class="row--50-50 p-section--shallow">
          <div class="col">
            <h3 class="p-text--small-caps">Connect with the community</h3>
          </div>
          <div class="col">
            <p><a href="https://matrix.to/#/#charmhub-data-platform:ubuntu.com">Matrix channel</a></p>
            <p><a href="https://discourse.charmhub.io/">Discourse forum</a></p>
          </div>
        </div>
        <hr class="p-rule--muted" />
        <div class="row--50-50 p-section--shallow">
          <div class="col">
            <h3 class="p-text--small-caps">Contact us</h3>
          </div>
          <div class="col">
            <p><a href="/data#get-in-touch">Talk to a Canonical expert</a></p>
          </div>
        </div>
        <hr class="p-rule--muted" />
        <div class="row--50-50 p-section--shallow">
          <div class="col">
            <h3 class="p-text--small-caps">Read more</h3>
          </div>
          <div class="col">
            <p><a href="/data/docs">Data products documentation</a></p>
            <p><a href="https://discourse.charmhub.io/">Charmhub, the operator collection</a></p>
            <p><a href="https://snapcraft.io/">Snapcraft, the app store for Linux</a></p>
          </div>
        </div>
        <hr class="p-rule--muted" />
        <div class="row--50-50 p-section">
          <div class="col">
            <h3 class="p-text--small-caps">Other resources</h3>
          </div>
          <div class="col">
            <p><a href="https://ubuntu.com/pro">Ubuntu Pro</a></p>
            <p><a href="https://ubuntu.com/support">Canonical support</a></p>
          </div>
        </div>
      </div>
    </div>
  </section>
</div>

<style>
  /* The real page's inline styles. */
  .data-page :global(.p-logo-section__item) {
    /* Avoid wrapping logos */
    margin-right: 2rem !important;
  }

  .tabs-cta {
    padding-bottom: 2rem;
  }
</style>
