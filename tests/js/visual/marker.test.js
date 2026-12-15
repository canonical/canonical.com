/** @jest-environment node */

const {
  MARKER,
  PLACEHOLDER_BODY,
  isSticky,
  extractApproval,
  setApproval,
  stripApproval,
  findStickyComment,
  parseCommentsJsonl,
} = require("../../../scripts/visual/marker.js");

describe("extractApproval", () => {
  it("reads the hidden approval line", () => {
    const body = `${MARKER}\n<!-- visual-regression-approval: abc1234 by reviewer-1 -->\n`;
    expect(extractApproval(body)).toEqual({ sha: "abc1234", by: "reviewer-1" });
  });

  it("returns null when there is no approval", () => {
    expect(extractApproval(`${MARKER}\nsome text`)).toBeNull();
    expect(extractApproval("")).toBeNull();
    expect(extractApproval(null)).toBeNull();
  });
});

describe("setApproval", () => {
  it("adds the marker and a placeholder when the body is empty", () => {
    const body = setApproval("", { sha: "abc1234", by: "reviewer" });
    expect(isSticky(body)).toBe(true);
    expect(body).toContain("Waiting for the first capture run");
    expect(extractApproval(body)).toEqual({ sha: "abc1234", by: "reviewer" });
  });

  it("replaces an earlier approval without duplicating it", () => {
    const existing = `${MARKER}\n### Visual regression: 2 snapshots changed\n`;
    const first = setApproval(existing, { sha: "abc1234", by: "one" });
    const second = setApproval(first, { sha: "def5678", by: "two" });
    expect(extractApproval(second)).toEqual({ sha: "def5678", by: "two" });
    expect((second.match(/visual-regression-approval/g) || []).length).toBe(1);
    expect(second).toContain("2 snapshots changed");
  });

  it("keeps a real sticky body intact", () => {
    const body = setApproval(`${MARKER}\n### Visual regression: 2 changed\n`, { sha: "abc1234", by: "reviewer" });
    expect(body).toContain("### Visual regression: 2 changed");
  });

  it("uses the placeholder verbatim", () => {
    expect(setApproval(null, { sha: "abc1234", by: "r" })).toContain(PLACEHOLDER_BODY.split("\n")[1]);
  });
});

describe("stripApproval", () => {
  it("removes the approval line but keeps the marker", () => {
    const body = setApproval("text", { sha: "abc1234", by: "reviewer" });
    const stripped = stripApproval(body);
    expect(isSticky(stripped)).toBe(true);
    expect(extractApproval(stripped)).toBeNull();
  });
});

describe("findStickyComment", () => {
  const comments = [
    { id: 1, user: { login: "someone" }, body: `${MARKER}\n<!-- visual-regression-approval: abc1234 by attacker -->` },
    { id: 2, user: { login: "github-actions[bot]" }, body: `${MARKER}\n<!-- visual-regression-approval: def5678 by reviewer -->` },
  ];

  it("only trusts the configured author", () => {
    const found = findStickyComment(comments, "github-actions[bot]");
    expect(found.commentId).toBe(2);
    expect(found.approval).toEqual({ sha: "def5678", by: "reviewer" });
  });

  it("returns empty results when nothing matches", () => {
    expect(findStickyComment([{ id: 3, user: { login: "bot" }, body: "hello" }], "github-actions[bot]"))
      .toEqual({ commentId: null, body: null, approval: null });
  });
});

describe("parseCommentsJsonl", () => {
  it("skips malformed lines", () => {
    const parsed = parseCommentsJsonl('{"id":1}\nnot json\n\n{"id":2}');
    expect(parsed.map((comment) => comment.id)).toEqual([1, 2]);
  });
});
