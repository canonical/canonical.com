/**
 * Island names in templates are kebab-case; component files are PascalCase.
 * "product-finder" → "ProductFinder" (static/js/islands/islands/ProductFinder.svelte)
 */
export function toComponentName(island: string): string {
  return island.replace(/(^|-)([a-z0-9])/g, (_match, _dash, char: string) =>
    char.toUpperCase()
  );
}
