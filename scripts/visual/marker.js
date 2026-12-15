"use strict";

/**
 * The sticky PR comment marker and the approval record.
 *
 * The visual regression workflow keeps one comment per PR. It carries two
 * hidden HTML comments:
 *
 *   <!-- visual-regression -->                       identifies the comment
 *   <!-- visual-regression-approval: <sha> by <user> -->  records who
 *                                                    approved which commit
 *
 * Approval applies to a single commit; a new push invalidates it.
 *
 * CLI (used by .github/workflows/visual-regression-approve.yaml):
 *   node marker.js find --comments comments.jsonl --login github-actions[bot] \
 *     [--json-out approval.json] [--body-out body.md]
 *   node marker.js set-approval --body current.md --sha <sha> --by <user> --out out.md
 *
 * See .github/VISUAL-REGRESSION.md.
 */

const fs = require("fs");

const MARKER = "<!-- visual-regression -->";
const APPROVAL_PATTERN = /<!--\s*visual-regression-approval:\s*([0-9a-f]{7,40})\s+by\s+@?([A-Za-z0-9][A-Za-z0-9-]*)\s*-->/i;

const PLACEHOLDER_BODY = [
  MARKER,
  "### Visual regression",
  "",
  "Waiting for the first capture run. Results will appear here.",
].join("\n");

/** True when a comment is a visual regression sticky comment. */
function isSticky(body) {
  return typeof body === "string" && body.includes(MARKER);
}

/** Extract the approval record, or null. */
function extractApproval(body) {
  if (typeof body !== "string") return null;
  const match = body.match(APPROVAL_PATTERN);
  if (!match) return null;
  return { sha: match[1], by: match[2] };
}

/** Render the hidden approval line. */
function renderApproval({ sha, by }) {
  return `<!-- visual-regression-approval: ${sha} by ${by} -->`;
}

/**
 * Replace (or add) the approval record, keeping the sticky marker.
 * An empty or marker-less body becomes the placeholder body.
 */
function setApproval(body, { sha, by }) {
  let out = typeof body === "string" ? body : "";
  if (!isSticky(out)) out = PLACEHOLDER_BODY;
  out = out.replace(new RegExp(`\\n?${APPROVAL_PATTERN.source}\\n?`, "i"), "\n");
  return `${out.replace(/\s+$/, "")}\n${renderApproval({ sha, by })}\n`;
}

/** Remove the approval record, if present. */
function stripApproval(body) {
  if (typeof body !== "string") return "";
  return body.replace(new RegExp(`\\n?${APPROVAL_PATTERN.source}\\n?`, "i"), "\n");
}

/**
 * Find the sticky comment in a JSONL dump of issue comments
 * (one comment object per line, as produced by
 * `gh api .../comments --paginate --jq '.[]'`).
 *
 * Only comments written by `login` are considered, so a user cannot fake the
 * marker by quoting it.
 *
 * @returns {{commentId: number|null, body: string|null, approval: object|null}}
 */
function findStickyComment(comments, login) {
  for (const comment of comments) {
    if (!comment) continue;
    if (login && comment.user && comment.user.login !== login) continue;
    if (!isSticky(comment.body)) continue;
    return {
      commentId: typeof comment.id === "number" ? comment.id : null,
      body: comment.body,
      approval: extractApproval(comment.body),
    };
  }
  return { commentId: null, body: null, approval: null };
}

/** Parse a JSONL string into an array, skipping invalid lines. */
function parseCommentsJsonl(text) {
  const out = [];
  for (const line of String(text).split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      out.push(JSON.parse(trimmed));
    } catch {
      // Ignore malformed lines; a partial download must not break the run.
    }
  }
  return out;
}

function readArg(args, name, fallback = undefined) {
  const index = args.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return args[index + 1];
}

function main(argv) {
  const [command, ...args] = argv;
  const fail = (message) => {
    process.stderr.write(`${message}\n`);
    process.exit(2);
  };

  if (command === "find") {
    const commentsPath = readArg(args, "comments");
    if (!commentsPath) return fail("find requires --comments <file>");
    const login = readArg(args, "login");
    const comments = parseCommentsJsonl(fs.readFileSync(commentsPath, "utf8"));
    const found = findStickyComment(comments, login);
    const jsonPath = readArg(args, "json-out");
    if (jsonPath) {
      fs.writeFileSync(jsonPath, `${JSON.stringify({
        comment_id: found.commentId,
        approved_sha: found.approval ? found.approval.sha : null,
        approved_by: found.approval ? found.approval.by : null,
      })}\n`);
    }
    const bodyPath = readArg(args, "body-out");
    if (bodyPath) {
      fs.writeFileSync(bodyPath, found.body || "");
    }
    process.stdout.write(`${JSON.stringify(found.approval)}\n`);
    return 0;
  }

  if (command === "set-approval") {
    const bodyPath = readArg(args, "body");
    const sha = readArg(args, "sha");
    const by = readArg(args, "by");
    const out = readArg(args, "out");
    if (!bodyPath || !sha || !by || !out) {
      return fail("set-approval requires --body, --sha, --by and --out");
    }
    if (!/^[0-9a-f]{7,40}$/i.test(sha)) return fail(`Invalid sha: ${sha}`);
    if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(by)) return fail(`Invalid user: ${by}`);
    const body = fs.existsSync(bodyPath) ? fs.readFileSync(bodyPath, "utf8") : "";
    fs.writeFileSync(out, setApproval(body, { sha, by }));
    return 0;
  }

  if (command === "extract") {
    const bodyPath = readArg(args, "body");
    if (!bodyPath) return fail("extract requires --body <file>");
    const body = fs.existsSync(bodyPath) ? fs.readFileSync(bodyPath, "utf8") : "";
    process.stdout.write(`${JSON.stringify(extractApproval(body))}\n`);
    return 0;
  }

  return fail(`Unknown command: ${command || "(none)"}`);
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  MARKER,
  PLACEHOLDER_BODY,
  isSticky,
  extractApproval,
  renderApproval,
  setApproval,
  stripApproval,
  findStickyComment,
  parseCommentsJsonl,
};
