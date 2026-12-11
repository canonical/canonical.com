"use strict";

/**
 * Renders the sticky PR comment for a visual regression run.
 *
 * Runs in the trusted reporting workflow. The decision (scripts/visual/
 * decide.js) tells it what happened; this module only formats. Everything
 * that reaches the markdown goes through a sanitiser, because the manifest is
 * produced by a workflow that ran PR code.
 *
 * CLI:
 *   node comment.js --decision decision.json --manifest manifest.json \
 *     --context context.json --out comment.md
 *
 * See .github/VISUAL-REGRESSION.md.
 */

const fs = require("fs");
const { summarise, changeSummary } = require("./manifest.js");
const { MARKER, renderApproval } = require("./marker.js");

const MAX_ROWS = 25;
const MAX_CHECKS = 10;

/** Markdown-safe single line: no newlines, no table pipes, no raw HTML. */
function sanitise(value, maxLength = 160) {
  const text = String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/\|/g, "\\|")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .trim();
  return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}…`;
}

function shortSha(sha) {
  return typeof sha === "string" && sha.length >= 7 ? sha.slice(0, 7) : "";
}

function readJson(file) {
  if (!file || !fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function routesTable(manifest) {
  const rows = [];
  for (const snapshot of manifest.snapshots || []) {
    if (!["changed", "new", "removed", "unstable"].includes(snapshot.state)) continue;
    const regions = (snapshot.regions || []).length;
    rows.push([
      sanitise(snapshot.route || "?", 80),
      String(snapshot.width),
      regions > 0 ? `${regions} region${regions === 1 ? "" : "s"}` : "unstable",
    ]);
  }
  if (rows.length > MAX_ROWS) {
    const extra = rows.length - MAX_ROWS;
    rows.length = MAX_ROWS;
    rows.push([`… and ${extra} more`, "", ""]);
  }
  return [
    "| Page | Width | Change |",
    "|---|---|---|",
    ...rows.map(([route, width, regions]) => `| \`${route}\` | ${width} | ${regions} |`),
  ].join("\n");
}

function checkLines(manifest, severity) {
  const checks = (manifest.checks || []).filter((c) => c.severity === severity);
  if (checks.length === 0) return [];
  const lines = checks.slice(0, MAX_CHECKS).map(
    (check) => `- ${sanitise(check.type, 60)}${check.snapshot ? ` (${sanitise(check.snapshot, 60)})` : ""}: ${sanitise(check.detail)}`,
  );
  if (checks.length > MAX_CHECKS) lines.push(`- … and ${checks.length - MAX_CHECKS} more`);
  return lines;
}

/**
 * @returns {string} Markdown for the sticky comment ("" means leave it alone).
 */
function renderComment({ decision, manifest, context }) {
  if (!decision || decision.kind === "none") return "";
  // Skipped runs (draft, bots, nothing visual) don't rewrite the comment.
  if (decision.kind === "skipped") return "";

  const lines = [];

  if (decision.kind === "error") {
    lines.push("### Visual regression: capture failed");
    lines.push("");
    lines.push(`The capture workflow did not produce usable results. See the [workflow run](${context.run_url || "#"}) for logs.`);
    if (decision.manifest_errors && decision.manifest_errors.length) {
      lines.push("");
      lines.push(`\`\`\`\n${decision.manifest_errors.map((e) => sanitise(e, 120)).join("\n")}\n\`\`\``);
    }
  } else if (!manifest) {
    lines.push("### Visual regression");
    lines.push("");
    lines.push("No result details are available.");
  } else {
    const summary = summarise(manifest);
    const changed = summary.changed + summary.new + summary.removed;
    lines.push(`### Visual regression: ${changeSummary(manifest)}`);
    lines.push("");

    const blocking = checkLines(manifest, "blocking");
    if (blocking.length) {
      lines.push("**Blocking problems**");
      lines.push(...blocking);
      lines.push("");
    }
    const warnings = checkLines(manifest, "warning");
    if (warnings.length) {
      lines.push("**Warnings**");
      lines.push(...warnings);
      lines.push("");
    }

    if (changed > 0) {
      lines.push(routesTable(manifest));
      lines.push("");
    }

    const notes = [];
    if (decision.kind === "approved") {
      notes.push(`Approved by @${sanitise(decision.approved && decision.approved.by, 40)} for commit \`${shortSha(context.head_sha)}\`.`);
    } else if (decision.kind === "changes") {
      if (decision.require_approval) {
        notes.push(`Add the \`visual-changes-approved\` label to approve. Approval applies to commit \`${shortSha(context.head_sha)}\` and resets on the next push.`);
      } else {
        notes.push("This check is advisory: it never blocks a merge. Approval is not required until the automated reviewer is enabled.");
      }
    }
    if (decision.expire_label) {
      notes.push(`A previous approval no longer applies because the PR has new commits (now \`${shortSha(context.head_sha)}\`); the label has been removed.`);
    }
    if (notes.length) {
      lines.push(...notes);
      lines.push("");
    }
  }

  const links = [];
  if (context.report_url) links.push(`[Open the full report](${context.report_url})`);
  if (context.run_url) links.push(`[Workflow run](${context.run_url})`);
  if (manifest && manifest.run) {
    links.push(`\`${shortSha(manifest.run.base_sha)} → ${shortSha(manifest.run.head_sha)}\``);
  }
  if (links.length) {
    lines.push(links.join(" · "));
    lines.push("");
  }

  lines.push(MARKER);
  if (decision.approved) {
    lines.push(renderApproval({
      sha: decision.approved.sha,
      by: decision.approved.by,
    }));
  }
  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}

function readArg(args, name, fallback = undefined) {
  const index = args.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return args[index + 1];
}

function main(argv) {
  const decisionPath = readArg(argv, "decision");
  const outPath = readArg(argv, "out");
  if (!decisionPath || !outPath) {
    process.stderr.write("comment.js requires --decision <file> and --out <file>\n");
    return 2;
  }
  const body = renderComment({
    decision: readJson(decisionPath),
    manifest: readJson(readArg(argv, "manifest")),
    context: readJson(readArg(argv, "context")) || {},
  });
  fs.writeFileSync(outPath, body);
  return 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { renderComment, sanitise };
