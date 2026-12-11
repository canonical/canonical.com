"use strict";

/**
 * Network policy for the visual regression capture.
 *
 * The page's own server (base or PR) is always allowed. A small allowlist of
 * external hosts that contribute to the rendering (images, fonts) is fetched
 * once and cached for the whole run, so the base and PR captures see
 * byte-identical assets. Configured stub URLs are answered from local
 * fixtures. Everything else (tag managers, analytics, video embeds) gets an
 * empty 200, mirroring tests/playwright/helpers/network.ts.
 *
 * See .github/VISUAL-REGRESSION.md.
 */

const fs = require("fs");
const path = require("path");

const SKIP_HEADERS = new Set([
  "content-encoding",
  "content-length",
  "content-disposition",
  "transfer-encoding",
  "connection",
  "set-cookie",
  "keep-alive",
]);

function escapeRegExp(value) {
  return String(value).replace(/[.+^${}()|[\]\\]/g, "\\$&");
}

/** Wildcard matching for URLs: "*" matches any characters, including "/". */
function urlMatches(pattern, url) {
  const re = new RegExp(`^${String(pattern).split("*").map(escapeRegExp).join(".*")}$`);
  return re.test(url);
}

function contentTypeFor(file) {
  const extension = path.extname(file).toLowerCase();
  const types = {
    ".json": "application/json",
    ".html": "text/html; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".css": "text/css",
    ".js": "text/javascript",
  };
  return types[extension] || "application/octet-stream";
}

/** Load stub configs into {matcher, body, contentType}. */
function loadStubs(stubConfigs, baseDir) {
  return (stubConfigs || []).map((stub) => {
    const fixture = path.resolve(baseDir, stub.fixture);
    return {
      pattern: stub.url,
      body: fs.readFileSync(fixture),
      contentType: contentTypeFor(fixture),
      matcher: (url) => urlMatches(stub.url, url),
    };
  });
}

function pickHeaders(headers) {
  const out = {};
  for (const [key, value] of Object.entries(headers || {})) {
    if (SKIP_HEADERS.has(key.toLowerCase())) continue;
    out[key] = value;
  }
  return out;
}

/**
 * Create the shared network layer.
 *
 * @param {object} options
 * @param {string[]} options.selfOrigins Origins of the base and PR servers.
 * @param {string[]} options.allowHosts Hostnames fetched once and cached.
 * @param {object[]} options.stubs Stubs from loadStubs().
 */
function createNetwork({ selfOrigins, allowHosts, stubs }) {
  const cache = new Map();
  let inflight = 0;
  let lastActivity = Date.now();

  const track = () => {
    inflight += 1;
    lastActivity = Date.now();
    return () => {
      inflight -= 1;
      lastActivity = Date.now();
    };
  };

  /** A route handler bound to a per-capture sink that records blocked hosts. */
  function handlerFor(sink) {
    return async (route) => {
      const request = route.request();
      const url = request.url();
      if (!/^https?:/i.test(url)) return route.continue();
      const parsed = new URL(url);

      const stub = stubs.find((candidate) => candidate.matcher(url));
      if (stub) {
        lastActivity = Date.now();
        return route.fulfill({
          status: 200,
          headers: { "content-type": stub.contentType, "access-control-allow-origin": "*" },
          body: stub.body,
        });
      }

      if (selfOrigins.includes(parsed.origin)) {
        const done = track();
        try {
          return await route.continue();
        } finally {
          done();
        }
      }

      if (allowHosts.includes(parsed.hostname)) {
        if (cache.has(url)) {
          lastActivity = Date.now();
          return route.fulfill(cache.get(url));
        }
        const done = track();
        try {
          const response = await route.fetch();
          const entry = {
            status: response.status(),
            headers: pickHeaders(response.headers()),
            body: await response.body(),
          };
          cache.set(url, entry);
          lastActivity = Date.now();
          return route.fulfill(entry);
        } catch (error) {
          lastActivity = Date.now();
          return route.fulfill({
            status: 502,
            headers: { "content-type": "text/plain" },
            body: `visual regression: external fetch failed: ${String(error.message).slice(0, 200)}`,
          });
        } finally {
          done();
        }
      }

      sink && sink.blocked && sink.blocked.add(parsed.hostname);
      lastActivity = Date.now();
      return route.fulfill({
        status: 200,
        headers: { "content-type": "text/plain" },
        body: "",
      });
    };
  }

  /**
   * Resolve when no request has started or finished for `quietMs`, or when
   * `timeoutMs` elapses. Returns true when the network went quiet.
   */
  async function waitForQuiet({ quietMs, timeoutMs }) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (inflight === 0 && Date.now() - lastActivity >= quietMs) return true;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return false;
  }

  return {
    handlerFor,
    waitForQuiet,
    stats: () => ({ cached: cache.size, inflight }),
  };
}

module.exports = { createNetwork, loadStubs, urlMatches, pickHeaders };
