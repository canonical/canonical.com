"use strict";

/**
 * The pass/fail policy for the visual regression report.
 *
 * This runs in the trusted reporting workflow (.github/workflows/
 * visual-regression-report.yaml), never in the same job as PR code. It turns
 * three inputs into one decision:
 *
 *   gate      visual-gate.json written by the capture workflow
 *   manifest  manifest.json written by scripts/visual/run.js
 *   context   assembled from the workflow_run event and the GitHub API
 *
 * The current build is advisory: changes never require approval unless the
 * repository variable VISUAL_REQUIRE_APPROVAL is "true". The Copilot judging
 * step (still to be built) will plug in here by downgrading "changes" to
 * "approved"; nothing else needs to change.
 *
 * CLI:
 *   node decide.js --gate gate.json --manifest manifest.json \
 *     --context context.json --out decision.json
 *
 * See .github/VISUAL-REGRESSION.md.
 */

const fs = require("fs");
const { validateManifest, summarise } = require("./manifest.js");

const MAX_DESCRIPTION = 140;

function readJson(file) {
  if (!file || !fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function truncate(text) {
  const value = String(text);
  return value.length <= MAX_DESCRIPTION ? value : `${value.slice(0, MAX_DESCRIPTION - 1)}…`;
}

/**
 * @param {object} inputs
 * @param {object|null} inputs.gate
 * @param {object|null} inputs.manifest
 * @param {object} inputs.context
 * @returns {object} decision
 */
function decide({ gate, manifest, context }) {
  const conclusion = context.conclusion || "unknown";
  const decision = {
    state: null,
    kind: "none",
    description: "",
    expire_label: false,
    approved: null,
    require_approval: Boolean(context.require_approval),
    manifest_errors: [],
  };

  // A newer push cancels the in-flight capture; the newer run owns the status.
  if (conclusion === "cancelled") {
    decision.description = "Superseded by a newer run";
    return decision;
  }

  // Manual runs and other non-PR triggers have no PR to report on.
  if (context.pr_number === null || context.pr_number === undefined) {
    decision.description = "No pull request associated with this run";
    return decision;
  }

  if (!gate) {
    decision.state = "error";
    decision.kind = "error";
    decision.description = truncate("Visual capture did not start");
    return decision;
  }

  if (gate.should_run !== true) {
    // Draft PRs and bot authors are skipped silently.
    if (gate.reason === "not-ready" || gate.reason === "bot-author-disabled") {
      decision.description = gate.reason === "not-ready"
        ? "Skipped (draft pull request)"
        : "Skipped (bot author)";
      return decision;
    }
    decision.state = "success";
    decision.kind = "skipped";
    decision.description = truncate("No visual-affecting changes");
    return decision;
  }

  // The gate asked for a run, so a manifest must exist.
  const validation = manifest ? validateManifest(manifest) : { ok: false, errors: ["manifest missing"] };
  if (!validation.ok) {
    decision.state = "error";
    decision.kind = "error";
    decision.description = truncate("Visual capture failed or produced invalid results");
    decision.manifest_errors = validation.errors.slice(0, 10);
    return decision;
  }

  const summary = summarise(manifest);
  const changed = summary.changed + summary.new + summary.removed;

  const approvedSha = context.approved && context.approved.sha;
  const approvedForThisCommit = Boolean(approvedSha && approvedSha === context.head_sha);
  decision.approved = approvedForThisCommit ? context.approved : null;
  decision.expire_label = Boolean(context.label_present) && !approvedForThisCommit;

  if (summary.blocking > 0) {
    decision.state = "failure";
    decision.kind = "blocking";
    decision.description = truncate(`${summary.blocking} blocking visual problem(s)`);
    return decision;
  }

  if (changed === 0) {
    decision.state = "success";
    decision.kind = "no-changes";
    decision.description = truncate(`No visual changes (${summary.snapshots} snapshots)`);
    return decision;
  }

  if (approvedForThisCommit) {
    decision.state = "success";
    decision.kind = "approved";
    decision.description = truncate(`Approved by @${context.approved.by}`);
    return decision;
  }

  if (decision.require_approval) {
    decision.state = "failure";
    decision.kind = "changes";
    decision.description = truncate(`${changed} snapshots changed: approval required`);
    return decision;
  }

  decision.state = "success";
  decision.kind = "changes";
  decision.description = truncate(`${changed} snapshots changed (advisory)`);
  return decision;
}

function readArg(args, name, fallback = undefined) {
  const index = args.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return args[index + 1];
}

function main(argv) {
  const gatePath = readArg(argv, "gate");
  const manifestPath = readArg(argv, "manifest");
  const contextPath = readArg(argv, "context");
  const outPath = readArg(argv, "out");
  if (!contextPath || !outPath) {
    process.stderr.write("decide.js requires --context <file> and --out <file>\n");
    return 2;
  }
  const context = readJson(contextPath);
  if (!context || typeof context !== "object") {
    process.stderr.write(`Could not read context from ${contextPath}\n`);
    return 2;
  }
  const decision = decide({
    gate: readJson(gatePath),
    manifest: readJson(manifestPath),
    context,
  });
  fs.writeFileSync(outPath, `${JSON.stringify(decision, null, 2)}\n`);
  process.stdout.write(`${decision.state || "no-status"}: ${decision.description}\n`);
  return 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { decide, MAX_DESCRIPTION };
