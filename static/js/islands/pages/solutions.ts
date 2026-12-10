// Content of /solutions (templates/solutions/index.html), for
// islands/SolutionsPage.svelte. The real page repeats one block of markup
// per solution area; here each area is data and pages/SolutionArea.svelte
// is the markup. The "Get in touch" links open a Marketo form on the real
// page; here they go to /contact-us.
import type { ImageOptions } from "../lib/image";

const asset = (file: string) => `https://assets.ubuntu.com/v1/${file}`;
const MORE = " ›";

const logo = (file: string, alt: string, width: number): ImageOptions => ({
  url: asset(file),
  alt,
  width,
  height: 208,
  hi_def: true,
  loading: "lazy",
});

interface Link {
  href: string;
  text: string;
  /** aria-label, where the link text alone is vague. */
  label?: string;
}

interface Quote {
  type: "quote";
  logo: ImageOptions;
  quote: string;
  name: string;
  role: string;
  company: string;
  link: Link;
}

interface News {
  type: "news";
  logo: ImageOptions;
  text: string;
  link: Link;
}

interface Strip {
  type: "strip";
  text: string;
  link: Link;
}

export interface SolutionArea {
  id: string;
  title: string;
  href: string;
  description: string;
  /** The wide image for large screens and the one for small screens. */
  images: { large: string; small: string };
  links: Link[];
  logos: { title: string; dense?: boolean; items: ImageOptions[]; more?: Link };
  story?: Quote | News | Strip;
  /** The real page gives this area's heading extra space below. */
  spaciousHeading?: boolean;
}

const story = (file: string, alt: string, width: number, height: number) => ({
  ...logo(file, alt, width),
  height,
});

export const areas: SolutionArea[] = [
  {
    id: "ubuntu-platform",
    title: "Ubuntu platform",
    href: "/solutions/ubuntu-os",
    description:
      "Built for simplicity, resilience, and longevity, Ubuntu is your launchpad for innovation.",
    images: {
      large: asset("c55ce9f5-ubuntu platform.png"),
      small: asset("6642d2e2-ubuntu platform-mobile.png"),
    },
    links: [
      { href: "https://ubuntu.com/desktop", text: "Desktop" },
      { href: "https://ubuntu.com/server", text: "Server" },
      { href: "https://ubuntu.com/internet-of-things", text: "IoT" },
      { href: "https://ubuntu.com/cloud/public-cloud", text: "Public clouds" },
      { href: "https://ubuntu.com/containers", text: "Containers" },
    ],
    logos: {
      title: "Available on",
      dense: true,
      items: [
        logo("af91ef03-aws-logo.png", "AWS", 101),
        logo("ae8fdcc2-google-cloud-logo.png", "Google cloud", 255),
        { ...logo("98cf10e0-ibm-cloud-logo.png", "IBM", 341), height: 313 },
        logo("580794df-microsoft-azure-logo.png", "Microsoft Azure", 182),
        logo("d76e6776-oracle-cloud-logo.png", "Oracle cloud", 253),
      ],
      more: {
        href: "/partners/public-cloud",
        text: `Browse more${MORE}`,
        label: "Browse more about partners in public cloud",
      },
    },
    story: {
      type: "quote",
      logo: story("de69eb7d-launchdarkly-logo.png", "Launchdarkly", 130, 21),
      quote:
        "“It just works. Of all the things that give me trouble and keep me up at night, Ubuntu is not one of them.”",
      name: "Patrick Kaeding",
      role: "Staff Security Engineer",
      company: "LaunchDarkly",
      link: {
        href: "https://assets.ubuntu.com/v1/b97b2df6-AWS%20LaunchDarkly%20Case%20Study%20v3%203.6.2024.pdf",
        text: `Read the story${MORE}`,
        label: "Read the LaunchDarkly story",
      },
    },
  },
  {
    id: "cloud-infrastructure",
    title: "Cloud and infrastructure",
    href: "/solutions/infrastructure",
    description:
      "Infrastructure solutions built for scale, dependability, and efficiency.",
    images: {
      large: asset("e47e4aad-Cloud and infrastructure.png"),
      small: asset("efedbaf0-Cloud and infrastructure-mobile.png"),
    },
    links: [
      { href: "/openstack", text: "Canonical OpenStack" },
      { href: "https://ubuntu.com/ceph", text: "Ceph" },
      { href: "https://ubuntu.com/kubernetes", text: "Kubernetes" },
      { href: "/maas", text: "MAAS" },
      { href: "/microcloud", text: "MicroCloud" },
    ],
    logos: {
      title: "Partners include",
      items: [
        logo("c8387232-cisco-logo.png", "Cisco", 126),
        logo("729687a7-Dell-logo.png", "Dell", 231),
        logo("e6376309-ERI_horizontal_RGB 1.png", "Ericsson", 201),
        logo("ebe72f22-hp-enterprise-logo.png", "HPE", 171),
        logo("e8060e2b-lenovo-logo.png", "Lenovo", 151),
      ],
      more: {
        href: "/partners/ihv-and-oem",
        text: `Browse more${MORE}`,
        label: "Browse more about our IHV and OEM Partner Programme",
      },
    },
    story: {
      type: "quote",
      logo: story("48e0ffc6-btgroup-logo.png", "BT group", 88, 29),
      quote:
        "“Canonical’s open source software sits at the heart of BT Group’s network cloud infrastructure, underpinning our 5G mobile core capability and providing the stability and flexibility required to support the increasing convergence of BT services with confidence.” ",
      name: "Greg McCall",
      role: "Chief Networks Officer",
      company: "BT Group",
      link: {
        href: "https://pages.ubuntu.com/rs/066-EOV-335/images/BT_Open%20Source%20Infrastructure_Case%20Study.pdf",
        text: `Read the story${MORE}`,
        label: "Read about BT group open source infrastructure case study",
      },
    },
  },
  {
    id: "cloud-native-applications",
    title: "Cloud-native applications",
    href: "/solutions/cloud-native-development",
    description: "Composable and cost-effective  cloud-native development.",
    images: {
      large: asset("9280113e-cloud%20native%20applications.png"),
      small: asset("5c70b449-cloud native applications-mobile.png"),
    },
    links: [
      { href: "https://ubuntu.com/containers", text: "Containers" },
      { href: "https://ubuntu.com/kubernetes", text: "Canonical Kubernetes" },
      { href: "https://charmhub.io/", text: "Charmhub" },
      { href: "/juju", text: "Juju" },
    ],
    logos: {
      title: "Simplifying compliance",
      items: [
        logo("302b3bfb-cis-logo.png", "CIS", 96),
        logo("efc580cd-FedRAMP.png", "FedRamp", 75),
        logo("9d135f7a-nist-logo.png", "NIST", 124),
      ],
    },
    story: {
      type: "quote",
      logo: story("f26e8c6d-lucid-logo.png", "Lucid", 88, 22),
      quote:
        "“Ultimately the project was straightforward. We needed FedRAMP compliance. We love using Ubuntu, making Ubuntu Pro a natural choice. It was easy to set up and we had great support, so there was no dragon to slay.”",
      name: "Rocky Olsen",
      role: "Principal Software Engineer, SRE Operations",
      company: "Lucid Software",
      link: {
        href: "/case-study/lucid-aws-fedramp-compliance-case-study",
        text: `Read the story${MORE}`,
        label:
          "Read the case study about how Ubuntu Pro helped Lucid Software",
      },
    },
  },
  {
    id: "data-and-ai",
    title: "Data and AI",
    href: "/solutions/data-and-ai",
    description:
      "Accelerate AI and data-driven workflows with optimized solutions.",
    images: {
      large: asset("b6e9ac81-data and ai.png"),
      small: asset("0fee5a26-data and ai-mobile.png"),
    },
    links: [
      { href: "https://ubuntu.com/ai", text: "Ubuntu for AI" },
      { href: "/data", text: "Data solutions portfolio" },
      { href: "/solutions/ai", text: "AI infrastructure and MLOps" },
    ],
    logos: {
      title: "Partners include",
      items: [
        logo("25a94c06-amd-logo.png", "AMD", 150),
        logo("abc3229e-arm-logo.png", "ARM", 103),
        logo("f080f9bc-intel-new-logo.png", "Intel", 109),
        logo("69b9d659-nvidia-logo.png", "Nvidia", 207),
      ],
      more: {
        href: "/partners/silicon",
        text: `Browse more${MORE}`,
        label: "Browse more about our Silicon programme",
      },
    },
    story: {
      type: "strip",
      text: "Build a smarter enterprise with an open source data and AI stack.",
      link: {
        href: "https://ubuntu.com/engage/open-source-big-data-ai",
        text: "Download our guide",
      },
    },
  },
  {
    id: "devices-and-iot",
    title: "Devices and IoT",
    href: "/solutions/iot-and-devices",
    description: "Build, secure and manage IoT devices at scale.",
    images: {
      large: asset("45ae5724-devices and iot.png"),
      small: asset("7bc8bc6a-devices and iot-mobile.png"),
    },
    links: [
      { href: "https://ubuntu.com/certified", text: "Certified hardware" },
      {
        href: "https://ubuntu.com/internet-of-things/management",
        text: "Device management",
      },
      { href: "https://ubuntu.com/core", text: "Ubuntu Core" },
      { href: "https://ubuntu.com/pro/devices", text: "Ubuntu Pro for Devices" },
    ],
    logos: {
      title: "Partners include",
      items: [
        logo("620a730c-aaeon-logo.png", "AAEON", 156),
        logo("6607d7a3-adlink-logo.png", "AdLINK", 240),
        logo("4ad9e142-advantech-logo.png", "Advantech", 206),
        logo("9de2ce39-dfi-logo.png", "DFI", 74),
      ],
      more: {
        href: "/partners/find-a-partner",
        text: `Browse more${MORE}`,
        label: "Look for other Canonical partners",
      },
    },
    story: {
      type: "quote",
      logo: story("da68cca8-grundium-logo.png", "Grundium", 165, 13),
      quote:
        "“Our customers in the medical industry require a security scan of any technical product they are using. If you don’t have an OS that is continuously patched and maintained, you don’t pass. Ubuntu Pro for Devices ensures that we can meet the requirements of our clients.”",
      name: "Kimmo Alanen",
      role: "Vice President",
      company: "Grundium",
      link: {
        href: "/case-study/grundium-ubuntu-pro-for-devices",
        text: `Read the story${MORE}`,
        label: "Read the case study about how Ubuntu Pro helped Grundium",
      },
    },
  },
  {
    id: "open-source-security",
    title: "Open source security",
    href: "/solutions/open-source-security",
    description:
      "The apt way to stay secure. Simplify vulnerability management across your software supply chain.",
    spaciousHeading: true,
    images: {
      large: asset("5cf185d0-open source security.png"),
      small: asset("732d9cbd-open source security-mobile.png"),
    },
    links: [
      { href: "https://ubuntu.com/security", text: "Security features in Ubuntu" },
      { href: "https://ubuntu.com/pro", text: "Discover Ubuntu Pro" },
    ],
    logos: {
      title: "Partners include",
      items: [
        logo("7542e42b-aikido-logo.png", "Aikido", 207),
        logo("2b628f5a-anchore-logo.png", "Anchore", 186),
        logo("aeb0fef9-blackduck-logo.png", "Black Duck", 309),
        logo("8cee017c-netrise-logo.png", "Netrise", 266),
        logo("ea3a9093-tenable-logo.png", "Tenable", 208),
      ],
      more: {
        href: "/blog/canonical-announces-ubuntu-security-research-alliance-program",
        // The real page breaks the line before &nbsp;, which leaves a space.
        text: `Learn about our Security Research Alliance ${MORE}`,
      },
    },
    story: {
      type: "news",
      logo: story("f6b523ac-tuvsud-logo.png", "TUV SUD", 66, 66),
      text: "Canonical achieves ISO/SAE 21434 certification for its Security Management System.",
      link: {
        href: "/blog/canonical-achieves-iso-21434-certification",
        text: `Read more${MORE}`,
        label: "Read about Canonical ISO-21434 certification",
      },
    },
  },
  {
    id: "managed-solutions",
    title: "Managed solutions",
    href: "https://ubuntu.com/managed",
    description: "Let us handle the complexity while you focus on innovation.",
    images: {
      large: asset("2d5f124c-Managed%20solutions.png"),
      small: asset("8aac53f0-Managed solutions-mobile.png"),
    },
    links: [],
    logos: {
      title: "Trusted by",
      items: [
        logo("890d18c1-dyson-logo.png", "Dyson", 127),
        logo("a8a2fa41-eesa-logo.png", "EESA", 166),
        logo("6cdabf22-gamma-logo.png", "Gamma", 230),
      ],
    },
  },
];

export const industries = [
  {
    href: "/solutions/automotive",
    title: "Automotive",
    description:
      "Build smarter factories, vehicles and business models with open source.",
    images: {
      large: asset("e115ce21-automotive.png"),
      small: asset("87d732fb-automotive.png"),
    },
  },
  {
    href: "/solutions/financial-services",
    title: "Finance",
    description:
      "Innovate faster at a lower cost with open source that’s designed for efficiency, security and compliance.",
    images: {
      large: asset("7b2c346d-finance.png"),
      small: asset("6b4c0333-finance.png"),
    },
  },
  {
    href: "/public-sector",
    title: "Public sector",
    description:
      "Meet stringent compliance requirements and deliver better public services with open source.",
    images: {
      large: asset("8e3ea79d-public sector.png"),
      small: asset("d970f34f-public%20sector.png"),
    },
    tall: true,
  },
  {
    href: "/solutions/telco",
    title: "Telco",
    description:
      "Transform your infrastructure with secure and cloud-native telecom solutions",
    images: {
      large: asset("a7100e33-telco.png"),
      small: asset("5cdc04f2-telco.png"),
    },
    tall: true,
  },
];
