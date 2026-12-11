"use strict";

/**
 * HTML normalisation for the capture pre-filter.
 *
 * Two renders of the same page are byte-identical once per-request values are
 * removed: the CSP nonce (which also appears inside inline JavaScript) and
 * CSRF tokens. Port numbers are normalised too, because the base and PR
 * servers run on different ports. If the normalised HTML of a route is the
 * same on both sides and its CSS/JS is loaded through `versioned_static`
 * (content-hashed URLs), the route cannot render differently and can be
 * skipped.
 *
 * See .github/VISUAL-REGRESSION.md.
 */

/**
 * Remove per-request tokens from rendered HTML.
 *
 * @param {string} html Rendered page source.
 * @param {object} [options]
 * @param {Record<string,string>} [options.ports] Map of replacements applied
 *   as plain string swaps, e.g. { "localhost:8002": "localhost:PORT" }.
 * @param {Array<{pattern: string, replace?: string, flags?: string}>} [options.rules]
 *   Extra regular-expression rules from the config file.
 * @returns {string} Normalised HTML.
 */
function normaliseHtml(html, options = {}) {
  let out = String(html);

  // 1. CSP nonces. Collect every nonce value seen in an attribute, then
  // replace every occurrence of that value: the nonce is also copied into
  // inline JavaScript (window.liteYouTubeNonce, setAttribute('nonce', ...)).
  const nonces = new Set();
  for (const match of out.matchAll(/\bnonce="([^"]{8,})"/g)) {
    nonces.add(match[1]);
  }
  for (const nonce of nonces) {
    out = out.split(nonce).join("NONCE");
  }

  // 2. CSRF tokens.
  out = out.replace(/(name="csrf_token"[^>]*?value=")[^"]*"/g, "$1CSRF\"");
  out = out.replace(/(csrf_token=)[^&"'\s]+/g, "$1CSRF");

  // 3. Port normalisation between the base and PR servers.
  for (const [from, to] of Object.entries(options.ports || {})) {
    out = out.split(from).join(to);
  }

  // 4. Extra rules from the config file.
  for (const rule of options.rules || []) {
    out = out.replace(new RegExp(rule.pattern, rule.flags || "g"), rule.replace ?? "");
  }

  return out;
}

/**
 * Compare two rendered pages.
 *
 * @returns {boolean} true when the pages are equivalent after normalisation.
 */
function htmlEqual(baseHtml, headHtml, options = {}) {
  return normaliseHtml(baseHtml, options) === normaliseHtml(headHtml, options);
}

module.exports = { normaliseHtml, htmlEqual };
