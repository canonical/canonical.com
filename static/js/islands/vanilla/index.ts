// Vanilla's patterns as Svelte components.
//
// - VfHero, VfBasicSection and the rest: Vanilla's Jinja macros, compiled by
//   scripts/vanilla_macros.py (run by `yarn build-islands`).
// - Tabs, LogoSection and SideNavigation: written by hand, for patterns that
//   pages build from Vanilla's classes, with the behaviour the site's scripts
//   gave them.
//
//   import { VfHero, Tabs } from "../vanilla";
//
// Use them in islands with `territory: "vanilla"`. See README.md.
export * from "./generated/index";
export { default as LogoSection } from "./components/LogoSection.svelte";
export { default as SideNavigation } from "./components/SideNavigation.svelte";
export { default as Tabs } from "./components/Tabs.svelte";
