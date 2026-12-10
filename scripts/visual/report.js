"use strict";

/**
 * The single-file HTML report and the job summary.
 *
 * The report is uploaded with actions/upload-artifact@v7 and archive: false,
 * so it opens directly in the browser, standing in for the Percy dashboard.
 * All images are embedded as data URIs and a strict Content-Security-Policy
 * keeps the file inert: it loads nothing from the network and runs no script.
 *
 * See .github/VISUAL-REGRESSION.md.
 */

const fs = require("fs");
const path = require("path");
const { summarise } = require("./manifest.js");

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[character]));
}

function shortSha(sha) {
  return typeof sha === "string" && sha.length >= 7 ? sha.slice(0, 7) : "";
}

function dataUri(file) {
  const extension = path.extname(file).slice(1).toLowerCase();
  const mime = extension === "jpg" ? "jpeg" : extension;
  return `data:image/${mime};base64,${fs.readFileSync(file).toString("base64")}`;
}

const STATE_STYLE = {
  changed: ["#fff4e5", "#8a5300"],
  new: ["#e8f5e9", "#1b5e20"],
  removed: ["#fdecea", "#7f1d1d"],
  unstable: ["#f3e8ff", "#5b21b6"],
  flaky: ["#f1f5f9", "#475569"],
  error: ["#fdecea", "#7f1d1d"],
};

function stateBadge(state) {
  const [background, colour] = STATE_STYLE[state] || ["#f1f5f9", "#334155"];
  return `<span style="background:${background};color:${colour};border-radius:3px;padding:1px 6px;font-size:11px;font-weight:600">${escapeHtml(state)}</span>`;
}

function checkSection(manifest, severity, title) {
  const checks = (manifest.checks || []).filter((check) => check.severity === severity);
  if (checks.length === 0) return "";
  const rows = checks.map((check) => `<tr>
      <td><code>${escapeHtml(check.snapshot || "–")}</code></td>
      <td>${escapeHtml(check.type)}</td>
      <td>${escapeHtml(check.detail)}</td>
    </tr>`).join("");
  return `<section id="checks-${severity}">
    <h2>${escapeHtml(title)} (${checks.length})</h2>
    <table><thead><tr><th>Snapshot</th><th>Check</th><th>Detail</th></tr></thead><tbody>${rows}</tbody></table>
  </section>`;
}

function regionFigure(region, groupCounts, image) {
  const groupNote = region.group && groupCounts.get(region.group) > 1
    ? ` <span style="color:#777">· the same change appears on ${groupCounts.get(region.group) - 1} other snapshot(s)</span>`
    : "";
  const box = region.headBox || region.baseBox || { x: 0, y: 0, w: 0, h: 0 };
  return `<figure id="${escapeHtml(region.id)}" style="margin:16px 0">
    ${image ? `<img src="${image}" style="max-width:100%;border:1px solid #d0d0d0">` : ""}
    <figcaption style="font-size:12px;color:#555;margin-top:4px">
      <code>${escapeHtml(region.id)}</code> · ${escapeHtml(region.kind)} · ${region.pixels} changed px · region y=${box.y}, ${box.w}×${box.h}px${groupNote}
    </figcaption>
  </figure>`;
}

function snapshotSection(snapshot, outDir, groups, options) {
  const groupCounts = groups;
  const badges = stateBadge(snapshot.state);
  const parts = [];
  parts.push(`<article id="${escapeHtml(snapshot.id)}" style="border-top:2px solid #e5e5e5;padding-top:12px;margin-top:24px">`);
  parts.push(`<h3 style="margin:0 0 4px"><code>${escapeHtml(snapshot.route)}</code> @ ${snapshot.width}px ${badges}</h3>`);
  const details = [];
  if (snapshot.source) details.push(`source: ${escapeHtml(snapshot.source)}`);
  if (snapshot.diff) {
    details.push(`changed pixels: ${snapshot.diff.changedPixels}`);
    if (snapshot.diff.heightDelta) details.push(`height ${snapshot.diff.heightDelta > 0 ? "+" : ""}${snapshot.diff.heightDelta}px`);
    if (snapshot.diff.alignment && snapshot.diff.alignment !== "exact") details.push(`alignment: ${escapeHtml(snapshot.diff.alignment)}`);
  }
  if (details.length) parts.push(`<p style="font-size:12px;color:#555;margin:4px 0">${details.join(" · ")}</p>`);

  if (snapshot.thumbnail) {
    const thumbnail = path.join(outDir, snapshot.thumbnail);
    if (fs.existsSync(thumbnail)) {
      parts.push(`<details><summary style="cursor:pointer;font-size:12px">Full-page comparison</summary><img src="${dataUri(thumbnail)}" style="max-width:480px;border:1px solid #d0d0d0;margin:8px 0"></details>`);
    }
  }

  for (const region of snapshot.regions || []) {
    let image = "";
    if (options.includeImages && region.composite) {
      const composite = path.join(outDir, region.composite);
      if (fs.existsSync(composite)) image = dataUri(composite);
    }
    parts.push(regionFigure(region, groupCounts, image));
  }

  if (snapshot.aria_diff) {
    parts.push(`<details><summary style="cursor:pointer;font-size:12px">Content and structure changes (accessibility tree)</summary><pre style="font-size:11px;background:#f8f8f8;padding:8px;overflow:auto;max-height:400px">${escapeHtml(snapshot.aria_diff)}</pre></details>`);
  }
  parts.push(`</article>`);
  return parts.join("");
}

/**
 * @param {object} options
 * @param {object} options.manifest
 * @param {string} options.outDir Run output directory (composites live here).
 * @param {object} options.config
 * @param {boolean} [options.includeImages]
 * @returns {string} Complete HTML document.
 */
function renderReport({ manifest, outDir, config, includeImages = true }) {
  const summary = summarise(manifest);
  const groupCounts = new Map();
  for (const group of manifest.groups || []) {
    groupCounts.set(group.id, group.count);
  }

  const blocking = (manifest.checks || []).filter((check) => check.severity === "blocking");
  const changedSnapshots = (manifest.snapshots || []).filter(
    (snapshot) => !["unchanged"].includes(snapshot.state),
  );

  const banner = blocking.length
    ? `<div style="background:#fdecea;border:1px solid #f5c6cb;border-radius:4px;padding:12px;margin:16px 0">
        <strong>${blocking.length} blocking problem(s)</strong> — see the checks below.
      </div>`
    : "";

  const selection = manifest.selection || {};
  const skippedList = (selection.skipped || []).length
    ? `<details><summary style="cursor:pointer">Routes checked but not captured (${selection.skipped.length})</summary>
        <ul>${selection.skipped.map((entry) => `<li><code>${escapeHtml(entry.route)}</code> — ${escapeHtml(entry.reason)}</li>`).join("")}</ul>
      </details>`
    : "";
  const notesList = (selection.notes || []).length
    ? `<details><summary style="cursor:pointer">Selection notes (${selection.notes.length})</summary>
        <ul>${selection.notes.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}</ul>
      </details>`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>Visual regression report</title>
<style>
  body { font: 14px/1.6 system-ui, sans-serif; color: #111; margin: 24px auto; max-width: 1000px; padding: 0 16px; }
  table { border-collapse: collapse; width: 100%; font-size: 13px; }
  th, td { border: 1px solid #ddd; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f5f5f5; }
  code { background: #f4f4f4; padding: 1px 4px; border-radius: 3px; }
  details { margin: 8px 0; }
</style>
</head>
<body>
<h1>Visual regression report</h1>
<p style="color:#555;font-size:13px">
  base <code>${escapeHtml(shortSha(manifest.run && manifest.run.base_sha))}</code> →
  PR <code>${escapeHtml(shortSha(manifest.run && manifest.run.head_sha))}</code>
  · ${manifest.run && manifest.run.mode === "full" ? "full capture" : "selection based on the diff"}
  ${manifest.run && manifest.run.chrome ? `· Chrome ${escapeHtml(manifest.run.chrome)}` : ""}
</p>
${banner}
<section id="summary">
  <h2>Summary</h2>
  <ul>
    <li>${summary.snapshots} snapshot(s): ${summary.changed} changed, ${summary.removed} removed, ${summary.new} new, ${summary.unstable} unstable/flickering</li>
    <li>${summary.blocking} blocking problem(s), ${summary.warnings} warning(s)</li>
  </ul>
</section>
${checkSection(manifest, "blocking", "Blocking problems")}
${checkSection(manifest, "warning", "Warnings")}
${checkSection(manifest, "info", "Information")}
<section id="snapshots">
  <h2>Snapshots (${changedSnapshots.length} changed of ${summary.snapshots} captured)</h2>
  ${changedSnapshots.length === 0 ? "<p>No visual differences.</p>" : changedSnapshots.map((snapshot) => snapshotSection(snapshot, outDir, groupCounts, { includeImages })).join("")}
</section>
<section id="selection">
  <h2>Coverage</h2>
  ${skippedList}
  ${notesList}
</section>
</body>
</html>
`;
}

/** Markdown for $GITHUB_STEP_SUMMARY in the capture job. */
function renderJobSummary(manifest) {
  const summary = summarise(manifest);
  const changed = (manifest.snapshots || []).filter(
    (snapshot) => !["unchanged"].includes(snapshot.state),
  );
  const lines = [
    `### Visual regression: ${summary.changed + summary.new + summary.removed} of ${summary.snapshots} snapshots changed`,
    "",
    `- ${summary.blocking} blocking problem(s), ${summary.warnings} warning(s)`,
    `- base \`${shortSha(manifest.run && manifest.run.base_sha)}\` → PR \`${shortSha(manifest.run && manifest.run.head_sha)}\``,
  ];
  if (changed.length) {
    lines.push("");
    lines.push("| Page | Width | State |");
    lines.push("|---|---|---|");
    for (const snapshot of changed.slice(0, 20)) {
      lines.push(`| \`${snapshot.route}\` | ${snapshot.width} | ${snapshot.state} |`);
    }
  }
  return `${lines.join("\n")}\n`;
}

module.exports = { renderReport, renderJobSummary, escapeHtml };
