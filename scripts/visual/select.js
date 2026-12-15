"use strict";

/**
 * Route selection: which pages need capturing, and is a full capture needed?
 *
 * The rules are conservative: when the tooling cannot prove a change is
 * invisible, it captures. The HTML pre-filter (scripts/visual/html-filter.js)
 * is applied later by run.js to skip routes whose rendered HTML is identical;
 * this module decides the candidate set and the routes that must be captured
 * regardless.
 *
 * See .github/VISUAL-REGRESSION.md.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { deriveRoutes, parseRequestedRoutes, templateToRoute } = require("./routes.js");
const { isAlwaysCaptured } = require("./config.js");

/** Glob matching where "**" spans directories and "*" stays within one. */
function globToRegExp(pattern) {
  const DOUBLE = "\u0000";
  let out = "";
  for (const ch of String(pattern).replace(/\*\*/g, DOUBLE)) {
    if (ch === DOUBLE) out += ".*";
    else if (ch === "*") out += "[^/]*";
    else if (ch === "?") out += "[^/]";
    else out += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

function matchesAny(patternList, value) {
  return (patternList || []).some((pattern) => globToRegExp(pattern).test(value));
}

/** True for changed files that force a full capture (webapp/**, static/json/**...). */
function isForceFullPath(file, patterns) {
  return matchesAny(patterns, file);
}

function hashFile(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function walkStatic(staticRoot) {
  const map = new Map();
  if (!fs.existsSync(staticRoot)) return map;
  const walk = (dir, rel) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const abs = path.join(dir, entry.name);
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(abs, relPath);
      else if (entry.isFile() && !entry.name.endsWith(".map")) {
        map.set(relPath, hashFile(abs));
      }
    }
  };
  walk(staticRoot, "");
  return map;
}

/**
 * Compare the built static/ trees of the base and PR checkouts.
 * Catches generated differences that are invisible to `git diff`, such as a
 * rebuild producing different output for unchanged sources.
 *
 * @returns {string[]} Changed paths, prefixed "static/...".
 */
function diffStaticTrees({ baseDir, headDir }) {
  const base = walkStatic(path.join(baseDir, "static"));
  const head = walkStatic(path.join(headDir, "static"));
  const changed = [];
  for (const rel of new Set([...base.keys(), ...head.keys()])) {
    if (base.get(rel) !== head.get(rel)) changed.push(`static/${rel}`);
  }
  return changed.sort();
}

function escapeRegExp(value) {
  return String(value).replace(/[.+^${}()|[\]\\]/g, "\\$&");
}

/**
 * Templates that reference a changed file under static/.
 *
 * `versioned` references go through versioned_static (content-hashed URLs), so
 * the HTML comparison already covers them. `unversioned` references (for
 * example /static/js/modules/... copied from node_modules) do not, so their
 * pages are captured explicitly.
 *
 * @param {object} options
 * @param {string} options.headDir PR checkout root.
 * @param {string} options.staticRel Path relative to static/, e.g. "js/dist/x.js".
 */
function findStaticReferences({ headDir, staticRel }) {
  const templatesRoot = path.join(headDir, "templates");
  const results = [];
  if (!fs.existsSync(templatesRoot)) return results;
  const withSlash = `/static/${staticRel}`;
  const unversionedRe = new RegExp(`${escapeRegExp(withSlash)}(?!\\?v=)`);
  const walk = (dir, rel) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const abs = path.join(dir, entry.name);
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(abs, relPath);
      else if (/\.(html|md)$/.test(entry.name)) {
        const source = fs.readFileSync(abs, "utf8");
        const versioned = source.includes(`versioned_static("${staticRel}")`)
          || source.includes(`versioned_static('${staticRel}')`)
          || source.includes(`${withSlash}?v=`);
        const unversioned = unversionedRe.test(source);
        if (versioned || unversioned) {
          results.push({ template: `templates/${relPath}`, versioned, unversioned });
        }
      }
    }
  };
  walk(templatesRoot, "");
  return results;
}

/**
 * Decide the routes to capture and whether a full capture is needed.
 *
 * @returns {object} {full, routes, notes, staticChanges, unresolved}
 */
function buildSelection({ config, links, changedFiles, prBody, baseDir, headDir, forceFull }) {
  const notes = [];
  let full = Boolean(forceFull);
  if (full) notes.push("Full capture requested");

  const routes = new Map();
  for (const link of links) {
    routes.set(link.path, {
      path: link.path,
      name: link.name,
      source: "fixed",
      forced: false,
      visual: link.visual,
    });
  }

  const derived = deriveRoutes({
    changedFiles,
    templatesRoot: path.join(headDir, "templates"),
    maxRoutes: config.max_derived_routes,
  });
  for (const route of derived.routes) {
    if (routes.has(route.path)) continue;
    routes.set(route.path, {
      path: route.path,
      name: route.template,
      source: "derived",
      forced: false,
      visual: {},
    });
  }
  if (derived.truncated > 0) {
    notes.push(`Derived ${derived.truncated} more route(s) than max_derived_routes; they were not captured`);
  }
  if (derived.unresolved.length) {
    notes.push(`Templates with no route; add them to ${config.routes_file} if they need coverage: ${derived.unresolved.slice(0, 10).join(", ")}`);
  }

  const requested = parseRequestedRoutes(prBody);
  for (const routePath of requested.routes) {
    if (routes.has(routePath)) continue;
    routes.set(routePath, {
      path: routePath,
      name: "Requested in the PR body",
      source: "requested",
      forced: true,
      visual: {},
    });
  }
  if (requested.invalid.length) {
    notes.push(`Ignored invalid Visual routes entries: ${requested.invalid.join(", ")}`);
  }

  // Python or lockfile changes can alter pages without changing the template
  // or any versioned asset URL.
  for (const file of changedFiles) {
    if (isForceFullPath(file, config.force_full_capture_paths)) {
      notes.push(`${file} changed; capturing every route`);
      full = true;
    }
  }

  const staticChanges = diffStaticTrees({ baseDir, headDir });
  const forceRoutes = new Set();
  for (const changed of staticChanges) {
    const rel = changed.replace(/^static\//, "");
    if (isForceFullPath(changed, config.force_full_capture_paths)) {
      notes.push(`${changed} changed; capturing every route`);
      full = true;
      continue;
    }
    if (changedFiles.includes(changed)) continue; // already handled above
    const references = findStaticReferences({ headDir, staticRel: rel });
    const unversioned = references.filter((reference) => reference.unversioned);
    if (unversioned.length) {
      notes.push(`${changed} is referenced without a version hash; capturing its pages`);
      for (const reference of unversioned) {
        const route = templateToRoute(reference.template);
        if (route && routes.has(route)) forceRoutes.add(route);
      }
    } else if (references.length === 0) {
      notes.push(`${changed} changed but is not referenced from any template; capturing every route`);
      full = true;
    } else {
      notes.push(`${changed} uses versioned references only; the HTML check covers it`);
    }
  }

  for (const route of routes.values()) {
    if (full) route.forced = true;
    if (forceRoutes.has(route.path)) route.forced = true;
    if (isAlwaysCaptured(config, route.path)) route.forced = true;
  }

  return { full, routes: [...routes.values()], notes, staticChanges, unresolved: derived.unresolved };
}

module.exports = {
  globToRegExp,
  matchesAny,
  isForceFullPath,
  diffStaticTrees,
  findStaticReferences,
  buildSelection,
};
