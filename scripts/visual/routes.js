"use strict";

/**
 * Mapping between templates and routes.
 *
 * The site serves templates through canonicalwebteam.templatefinder:
 * templates/x.html, templates/x/index.html and their .md equivalents all map
 * to /x, and any path segment starting with "_" is a partial that is never
 * served directly. When a PR changes a partial, the templates that include it
 * are found instead.
 *
 * See .github/VISUAL-REGRESSION.md.
 */

const fs = require("fs");
const path = require("path");

const INCLUDE_SOURCE = "\\{%-?\\s*(?:include|extends|import|from)\\s+[\"']([^\"']+)[\"']";

function isTemplatePath(file) {
  return /^templates\/.+\.(html|md)$/.test(file);
}

/** True when any path segment is a partial (starts with "_"). */
function isPartial(relPath) {
  return relPath.split("/").some((segment) => segment.startsWith("_"));
}

/**
 * Map a repo-relative template path to the route that serves it.
 * Returns null for partials and non-template paths.
 */
function templateToRoute(templatePath) {
  if (!templatePath.startsWith("templates/") || !/\.(html|md)$/.test(templatePath)) {
    return null;
  }
  let rel = templatePath.slice("templates/".length).replace(/\.(html|md)$/, "");
  if (isPartial(rel)) return null;
  if (rel === "index") return "/";
  if (rel.endsWith("/index")) rel = rel.slice(0, -"/index".length);
  if (!rel) return null;
  return `/${rel}`;
}

/** Every .html/.md template under a templates directory, relative paths. */
function listTemplates(templatesRoot) {
  const out = [];
  if (!fs.existsSync(templatesRoot)) return out;
  const walk = (dir, rel) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const abs = path.join(dir, entry.name);
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(abs, relPath);
      else if (/\.(html|md)$/.test(entry.name)) out.push(relPath);
    }
  };
  walk(templatesRoot, "");
  return out;
}

/**
 * Find templates that include a partial, following chains of partials.
 *
 * @param {object} options
 * @param {string} options.templatesRoot Absolute path to templates/.
 * @param {string} options.partialRel Partial path relative to templates/.
 * @returns {string[]} Repo-relative template paths (templates/...).
 */
function findPartialUsers({ templatesRoot, partialRel, maxDepth = 5 }) {
  const templates = listTemplates(templatesRoot);
  const cache = new Map();
  const readSource = (rel) => {
    if (!cache.has(rel)) cache.set(rel, fs.readFileSync(path.join(templatesRoot, rel), "utf8"));
    return cache.get(rel);
  };

  const users = new Set();
  const visited = new Set();
  const queue = [{ rel: partialRel, depth: 0 }];
  while (queue.length) {
    const { rel, depth } = queue.shift();
    if (depth > maxDepth || visited.has(rel)) continue;
    visited.add(rel);
    for (const template of templates) {
      const source = readSource(template);
      const pattern = new RegExp(INCLUDE_SOURCE, "g");
      for (const match of source.matchAll(pattern)) {
        const reference = match[1].replace(/^\.\//, "");
        if (reference !== rel) continue;
        if (isPartial(template)) {
          queue.push({ rel: template, depth: depth + 1 });
        } else {
          users.add(`templates/${template}`);
        }
      }
    }
  }
  return [...users];
}

/**
 * Routes implied by changed templates.
 *
 * @returns {{routes: Array<{path, template}>, unresolved: string[], truncated: number}}
 */
function deriveRoutes({ changedFiles, templatesRoot, maxRoutes }) {
  const routes = new Map();
  const unresolved = [];
  for (const file of changedFiles) {
    if (!isTemplatePath(file)) continue;
    const rel = file.slice("templates/".length);
    if (isPartial(rel)) {
      const users = findPartialUsers({ templatesRoot, partialRel: rel });
      if (users.length === 0) {
        unresolved.push(file);
        continue;
      }
      for (const user of users) {
        const route = templateToRoute(user);
        if (route) routes.set(route, { path: route, template: user });
        else unresolved.push(user);
      }
    } else {
      const route = templateToRoute(file);
      if (route) routes.set(route, { path: route, template: file });
      else unresolved.push(file);
    }
  }
  let list = [...routes.values()];
  let truncated = 0;
  if (list.length > maxRoutes) {
    truncated = list.length - maxRoutes;
    list = list.slice(0, maxRoutes);
  }
  return { routes: list, unresolved, truncated };
}

/**
 * Routes requested in the PR body with a "Visual routes: /a, /b" line.
 * Only safe path shapes are accepted.
 */
function parseRequestedRoutes(body) {
  const routes = [];
  const invalid = [];
  if (!body) return { routes, invalid };
  for (const line of String(body).split(/\r?\n/)) {
    const match = line.match(/^\s*Visual routes:\s*(.+)$/i);
    if (!match) continue;
    for (const raw of match[1].split(",")) {
      const candidate = raw.trim();
      if (!candidate) continue;
      if (/^\/[A-Za-z0-9/_.-]*$/.test(candidate)) {
        routes.push(candidate.replace(/\/+$/, "") || "/");
      } else {
        invalid.push(candidate.slice(0, 40));
      }
    }
  }
  return { routes: [...new Set(routes)].slice(0, 10), invalid };
}

module.exports = {
  isTemplatePath,
  isPartial,
  templateToRoute,
  listTemplates,
  findPartialUsers,
  deriveRoutes,
  parseRequestedRoutes,
};
