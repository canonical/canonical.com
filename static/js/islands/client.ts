// Browser entry: the only island script on a page. It finds the island roots
// that the Flask helper (webapp/islands.py) put in the page and hydrates each
// one with the same props the build rendered it with. Chunks are loaded only
// for the islands that are on the page.
import "./pragma.css";
import { hydrate, type Component } from "svelte";
import { toComponentName } from "./lib/names";

type IslandModule = { default: Component<Record<string, unknown>> };

const islands = import.meta.glob<IslandModule>("./islands/*.svelte");

for (const root of document.querySelectorAll<HTMLElement>("[data-island]")) {
  const name = root.dataset.island ?? "";
  const load = islands[`./islands/${toComponentName(name)}.svelte`];
  if (!load) {
    console.warn(`[islands] No component for island "${name}"`);
    continue;
  }
  const props = JSON.parse(root.dataset.props ?? "{}");
  load()
    .then(({ default: Island }) => hydrate(Island, { target: root, props }))
    .catch((error) =>
      console.error(`[islands] Island "${name}" failed to hydrate`, error)
    );
}
