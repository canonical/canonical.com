<!--
  The site's image() helper as a component: the same options under the same
  names, and any other prop as an attribute.

    {{ image(url=…, alt="", width="852", height="480", hi_def=True,
             attrs={"class": "p-image-container__image"}) | safe }}

  becomes

    <Image url={…} alt="" width="852" height="480" hi_def
           class="p-image-container__image" />
-->
<script lang="ts">
  import { imageAttributes, type ImageOptions } from "./image";

  type Props = ImageOptions & Record<string, unknown>;

  let {
    url,
    alt,
    width,
    height,
    fill,
    e_sharpen,
    loading,
    fmt,
    sizes,
    srcset_widths,
    hi_def,
    ...attrs
  }: Props = $props();

  const image = $derived(
    imageAttributes({
      url,
      alt,
      width,
      height,
      fill,
      e_sharpen,
      loading,
      fmt,
      sizes,
      srcset_widths,
      hi_def,
    })
  );
</script>

<img {...image} {...attrs} />
