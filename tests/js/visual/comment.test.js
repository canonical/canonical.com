/** @jest-environment node */

const { renderComment } = require("../../../scripts/visual/comment.js");
const { MARKER } = require("../../../scripts/visual/marker.js");
const { SCHEMA_VERSION } = require("../../../scripts/visual/manifest.js");

function manifest(overrides = {}) {
  return {
    schema: SCHEMA_VERSION,
    run: { base_sha: "aaaaaaa", head_sha: "bbbbbbb" },
    snapshots: [
      {
        id: "maas-1280",
        route: "/maas",
        width: 1280,
        state: "changed",
        regions: [{ id: "maas-1280-r1", kind: "inserted" }],
      },
    ],
    groups: [],
    checks: [],
    summary: { snapshots: 30, changed: 1, new: 0, removed: 0, blocking: 0, warnings: 0 },
    ...overrides,
  };
}

const context = {
  head_sha: "bbbbbbb",
  run_url: "https://example.com/run",
  report_url: "https://example.com/report",
};

describe("renderComment", () => {
  it("stays silent for none and skipped decisions", () => {
    expect(renderComment({ decision: { kind: "none" }, manifest: null, context })).toBe("");
    expect(renderComment({ decision: { kind: "skipped" }, manifest: null, context })).toBe("");
  });

  it("renders an advisory comment for changes", () => {
    const decision = {
      kind: "changes",
      state: "success",
      description: "1 snapshots changed (advisory)",
      approved: null,
      expire_label: false,
      require_approval: false,
    };
    const body = renderComment({ decision, manifest: manifest(), context });
    expect(body).toContain(MARKER);
    expect(body).toContain("/maas");
    expect(body).toContain("[Open the full report](https://example.com/report)");
    expect(body).toMatch(/advisory/);
    expect(body).not.toContain("visual-regression-approval");
  });

  it("records an approval so later runs can find it", () => {
    const decision = {
      kind: "approved",
      state: "success",
      description: "Approved by @reviewer",
      approved: { sha: "bbbbbbb", by: "reviewer" },
      expire_label: false,
      require_approval: true,
    };
    const body = renderComment({ decision, manifest: manifest(), context });
    expect(body).toContain("<!-- visual-regression-approval: bbbbbbb by reviewer -->");
  });

  it("asks for approval when enforcement is on", () => {
    const decision = {
      kind: "changes",
      state: "failure",
      description: "1 snapshots changed: approval required",
      approved: null,
      expire_label: false,
      require_approval: true,
    };
    const body = renderComment({ decision, manifest: manifest(), context });
    expect(body).toContain("visual-changes-approved");
  });

  it("notes an expired approval", () => {
    const decision = {
      kind: "changes",
      state: "success",
      description: "1 snapshots changed (advisory)",
      approved: null,
      expire_label: true,
      require_approval: false,
    };
    const body = renderComment({ decision, manifest: manifest(), context });
    expect(body).toMatch(/previous approval no longer applies/);
  });

  it("lists blocking problems and links the run for errors", () => {
    const blocking = renderComment({
      decision: { kind: "blocking", state: "failure", description: "1 blocking visual problem(s)" },
      manifest: manifest({
        checks: [{ snapshot: "maas-1280", type: "blank", severity: "blocking", detail: "Nearly uniform page" }],
      }),
      context,
    });
    expect(blocking).toContain("Blocking problems");
    expect(blocking).toContain("Nearly uniform page");

    const error = renderComment({
      decision: { kind: "error", state: "error", description: "capture failed", manifest_errors: ["schema must be 1"] },
      manifest: null,
      context,
    });
    expect(error).toContain("capture failed");
    expect(error).toContain("schema must be 1");
    expect(error).toContain("[workflow run](https://example.com/run)");
  });

  it("escapes untrusted text from the manifest", () => {
    const hostile = manifest({
      snapshots: [
        {
          id: "x-1280",
          route: "/x|<script>alert(1)</script>",
          width: 1280,
          state: "changed",
          regions: [{ id: "x-1280-r1", kind: "modified" }],
        },
      ],
      checks: [{ snapshot: "x-1280", type: "new_console_error", severity: "warning", detail: "<b>boom</b>" }],
    });
    const body = renderComment({
      decision: { kind: "changes", state: "success", description: "1 snapshot changed (advisory)", approved: null, expire_label: false },
      manifest: hostile,
      context,
    });
    expect(body).not.toContain("<script>");
    expect(body).not.toContain("<b>boom</b>");
    expect(body).toContain("&lt;script&gt;");
    expect(body).toContain("\\|");
  });
});
