"use strict";

/**
 * Configuration for the visual regression tooling.
 *
 * Defaults live in DEFAULTS; a repository can override them in
 * visual-regression.yaml. Paths inside the config file are resolved relative
 * to that file's directory, so the same config works locally and in CI.
 *
 * See .github/VISUAL-REGRESSION.md.
 */

const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");

const DEFAULTS = {
  widths: [375, 1280],
  viewport_height: 1024,
  concurrency: 4,
  routes_file: "test-links.yaml",
  max_derived_routes: 15,
  always_capture: ["/"],
  browser: {
    channel: "chrome",
    args: ["--force-color-profile=srgb", "--font-render-hinting=none"],
  },
  network: {
    allow_hosts: [],
    stubs: [],
  },
  stabilise: {
    fixed_time: "2026-01-01T00:00:00Z",
    random_seed: 42,
    settle_ms: 300,
    max_attempts: 3,
    network_quiet_ms: 500,
    network_timeout_ms: 15000,
    fonts_timeout_ms: 10000,
    cookie_name: "_cookies_accepted",
    cookie_value: "all",
    mask: ["video", "iframe"],
    scroll_step_px: 900,
  },
  html_normalise: [],
  force_full_capture_paths: [],
  diff: {
    pixel_threshold: 0.1,
    min_region_pixels: 20,
    min_cell_pixels: 4,
    cell_size: 16,
    region_padding: 24,
    merge_region_gap: 32,
    max_regions_per_snapshot: 10,
    max_edit_length: 2000,
    fallback_max_changed_ratio: 0.4,
    confirm_changes: true,
  },
  report: {
    thumbnail_width: 400,
    side_by_side_max_width: 800,
    region_max_height: 1600,
    max_report_bytes: 20 * 1024 * 1024,
  },
  checks: {
    max_page_height: 16000,
  },
  pages: {},
};

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Merge config overrides into defaults. Objects merge, arrays replace. */
function deepMerge(base, override) {
  if (override === undefined) return base;
  if (!isPlainObject(override) || !isPlainObject(base)) {
    return Array.isArray(override) ? override.slice() : override;
  }
  const out = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    out[key] = isPlainObject(value) && isPlainObject(base[key])
      ? deepMerge(base[key], value)
      : Array.isArray(value) ? value.slice() : value;
  }
  return out;
}

function assertNumber(errors, config, key, value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    errors.push(`${key} must be a number (got ${JSON.stringify(value)})`);
  }
}

function validate(config) {
  const errors = [];
  if (!Array.isArray(config.widths) || config.widths.length === 0) {
    errors.push("widths must be a non-empty list");
  } else {
    config.widths.forEach((w, i) => assertNumber(errors, config, `widths[${i}]`, w));
  }
  assertNumber(errors, config, "viewport_height", config.viewport_height);
  assertNumber(errors, config, "concurrency", config.concurrency);
  if (config.concurrency < 1) errors.push("concurrency must be at least 1");
  if (typeof config.routes_file !== "string" || !config.routes_file) {
    errors.push("routes_file must be a path");
  }
  if (!Array.isArray(config.always_capture)) errors.push("always_capture must be a list");
  if (!Array.isArray(config.html_normalise)) errors.push("html_normalise must be a list");
  for (const [i, rule] of config.html_normalise.entries()) {
    if (!isPlainObject(rule) || typeof rule.pattern !== "string") {
      errors.push(`html_normalise[${i}] must be an object with a string "pattern"`);
    }
  }
  if (!Array.isArray(config.force_full_capture_paths)) {
    errors.push("force_full_capture_paths must be a list");
  }
  if (!isPlainObject(config.pages)) errors.push("pages must be a map of route to options");
  const diff = config.diff || {};
  for (const key of [
    "pixel_threshold", "min_region_pixels", "min_cell_pixels", "cell_size",
    "region_padding", "merge_region_gap", "max_regions_per_snapshot", "max_edit_length",
  ]) {
    assertNumber(errors, config, `diff.${key}`, diff[key]);
  }
  if (!isPlainObject(config.network)) {
    errors.push("network must be a map");
  } else {
    if (!Array.isArray(config.network.allow_hosts)) errors.push("network.allow_hosts must be a list");
    if (!Array.isArray(config.network.stubs)) errors.push("network.stubs must be a list");
  }
  if (errors.length) {
    throw new Error(`Invalid visual regression config:\n- ${errors.join("\n- ")}`);
  }
}

/**
 * Load a config file and merge it with the defaults.
 *
 * @param {string} [configPath] Path to the YAML file; defaults to
 *   visual-regression.yaml in the current working directory.
 * @returns {object} The merged config, with `dir`, `configPath` and
 *   `routesFile` resolved.
 */
function loadConfig(configPath) {
  const abs = path.resolve(configPath || "visual-regression.yaml");
  const warnings = [];
  let raw = {};
  if (fs.existsSync(abs)) {
    try {
      raw = yaml.load(fs.readFileSync(abs, "utf8")) || {};
    } catch (error) {
      throw new Error(`Could not parse ${abs}: ${error.message}`);
    }
  } else {
    warnings.push(`Config file ${abs} not found; using built-in defaults`);
  }
  if (!isPlainObject(raw)) {
    throw new Error(`Config file ${abs} must contain a mapping`);
  }
  const config = deepMerge(DEFAULTS, raw);
  validate(config);
  config.configPath = abs;
  config.dir = path.dirname(abs);
  config.routesFile = path.resolve(config.dir, config.routes_file);
  config.warnings = warnings;
  return config;
}

/** Turn a full URL into a site-relative route path ("/", "/maas"). */
function routePathFromUrl(url) {
  let pathname = String(url).trim();
  try {
    pathname = new URL(pathname).pathname;
  } catch {
    // Not a URL; maybe already a path. Strip a known origin prefix if present.
    pathname = pathname.replace(/^https?:\/\/[^/]+/, "");
  }
  if (!pathname.startsWith("/")) pathname = `/${pathname}`;
  pathname = pathname.replace(/\/+$/, "");
  return pathname === "" ? "/" : pathname;
}

/**
 * Read the route list (test-links.yaml by default) into route descriptors.
 *
 * Extra keys are tolerated so the other workflows that share this file are
 * unaffected; a `visual` block can be attached to a route for per-page
 * options.
 */
function loadRoutes(config) {
  if (!fs.existsSync(config.routesFile)) {
    throw new Error(`Routes file not found: ${config.routesFile}`);
  }
  const doc = yaml.load(fs.readFileSync(config.routesFile, "utf8")) || {};
  const links = Array.isArray(doc.links) ? doc.links : [];
  const routes = [];
  for (const link of links) {
    if (!link || typeof link.url !== "string") continue;
    routes.push({
      name: link.name || link.url,
      url: link.url,
      path: routePathFromUrl(link.url),
      visual: isPlainObject(link.visual) ? link.visual : {},
    });
  }
  return routes;
}

/** Masks configured for a route across all three sources. */
function masksForRoute(config, route) {
  const page = config.pages[route.path] || {};
  const link = route.visual || {};
  const collected = [
    ...(config.stabilise.mask || []),
    ...(link.mask || []),
    ...(page.mask || []),
  ];
  return [...new Set(collected)];
}

/** True when the route should always be captured, even when its HTML matches. */
function isAlwaysCaptured(config, routePath) {
  return (config.always_capture || []).includes(routePath);
}

module.exports = {
  DEFAULTS,
  deepMerge,
  isPlainObject,
  loadConfig,
  loadRoutes,
  routePathFromUrl,
  masksForRoute,
  isAlwaysCaptured,
};
