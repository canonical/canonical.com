// The site's image() template helper (canonicalwebteam.image_template),
// ported so Svelte renders the same <img> a Jinja page does: the image through
// Cloudinary, with a srcset at Vanilla's breakpoint widths. It returns the
// attributes, in the order the helper writes them; Image.svelte renders them.
// tests/test_islands_image.py checks the port against the Python original.

const CLOUDINARY = "https://res.cloudinary.com/canonical/image/fetch";
// https://vanillaframework.io/docs/settings/breakpoint-settings
const SRCSET_WIDTHS = [460, 620, 1036, 1681, 1920];

export interface ImageOptions {
  url: string;
  alt: string;
  width: number | string;
  height?: number | string;
  /** Crop to the requested ratio (Cloudinary's c_fill). */
  fill?: boolean;
  e_sharpen?: boolean;
  loading?: "lazy" | "eager" | "auto";
  fmt?: string;
  /** With `{}` for the width, as in "(min-width: {}px) {}px, 100vw". */
  sizes?: string;
  srcset_widths?: number[];
  /** Offer up to twice the width, for high-density screens. */
  hi_def?: boolean;
}

export interface ImageAttributes {
  src: string;
  srcset?: string;
  sizes?: string;
  alt: string;
  width: number;
  height?: number | string;
  loading: string;
}

/** Python's urllib.parse.quote(value, safe=""). */
function quote(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function unquote(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function imageAttributes({
  url,
  alt,
  width,
  height,
  fill = false,
  e_sharpen = false,
  loading = "lazy",
  fmt = "auto",
  sizes = "(min-width: {}px) {}px, 100vw",
  srcset_widths = SRCSET_WIDTHS,
  hi_def = false,
}: ImageOptions): ImageAttributes {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`image url must contain a hostname: ${url}`);
  }
  const extension = parsed.pathname.toLowerCase().split(".").pop();

  let format = `f_${fmt}`;
  let srcset = true;
  if (extension === "svg") {
    format = fmt === "auto" ? "f_svg" : `f_${fmt}`;
    srcset = false;
  } else if (extension === "webp" || extension === "avif") {
    format = fmt === "auto" ? `f_${extension}` : `f_${fmt}`;
  }

  const options = [format, "q_auto", "fl_sanitize"];
  if (e_sharpen) options.push("e_sharpen");
  if (fill) options.push("c_fill");

  // Decoded first, so an already encoded URL isn't encoded twice.
  const encoded = quote(unquote(url));
  const at = (w: number | string) =>
    `${CLOUDINARY}/${[...options, `w_${w}`].join(",")}/${encoded}`;

  const pixels = parseInt(String(width), 10);
  // Built in the helper's attribute order: src, srcset, sizes, alt, width,
  // height, loading.
  const attributes = { src: at(width) } as ImageAttributes;
  if (srcset) {
    let widths: number[];
    if (pixels <= 460) {
      // Small images get a 2x version, so they stay sharp on dense screens.
      widths = [pixels, pixels * 2];
    } else {
      const largest = Math.max(...srcset_widths);
      const limit = Math.min(hi_def ? pixels * 2 : pixels, largest);
      widths = srcset_widths.filter((w) => w <= limit);
      if (pixels <= limit && !widths.includes(pixels)) widths.push(pixels);
    }
    attributes.srcset = widths.map((w) => `${at(w)} ${w}w`).join(", ");
    attributes.sizes = sizes.replace(/\{\}/g, String(width));
  }
  attributes.alt = alt;
  attributes.width = pixels;
  if (height) attributes.height = height;
  attributes.loading = loading;
  return attributes;
}
