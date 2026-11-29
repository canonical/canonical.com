// Server entry: compiled by Vite for Node and used only during the build
// (static/js/islands/build.mjs). It never runs in the browser or in Flask.
import type { Component } from "svelte";
import { render } from "svelte/server";
import { toComponentName } from "./lib/names";

type IslandModule = { default: Component<Record<string, unknown>> };

const islands = import.meta.glob<IslandModule>("./islands/*.svelte", {
  eager: true,
});

export function renderIsland(
  name: string,
  props: Record<string, unknown>
): string {
  const file = `./islands/${toComponentName(name)}.svelte`;
  const island = islands[file];
  if (!island) {
    throw new Error(`No component for island "${name}" (expected ${file})`);
  }
  return render(island.default, { props }).body;
}
