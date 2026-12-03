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
  // $props.id() (pragma's Modal uses it) numbers ids from 1 in every render()
  // call, so two islands on one page would repeat them. The prefix keeps them
  // unique; hydration reuses whatever ids the HTML carries.
  return render(island.default, { props, idPrefix: name }).body;
}
