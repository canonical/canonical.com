/** @jest-environment node */

const { decide } = require("../../../scripts/visual/decide.js");
const { SCHEMA_VERSION } = require("../../../scripts/visual/manifest.js");

function manifestWithSnapshots(snapshots, checks = []) {
  return {
    schema: SCHEMA_VERSION,
    run: { base_sha: "aaaaaaa", head_sha: "bbbbbbb" },
    snapshots,
    groups: [],
    checks,
    summary: { snapshots: snapshots.length, changed: 0, new: 0, removed: 0, blocking: 0, warnings: 0 },
  };
}

const unchanged = () => ({ id: "home-375", route: "/", width: 375, state: "unchanged", regions: [] });
const changedSnapshot = () => ({
  id: "home-375",
  route: "/",
  width: 375,
  state: "changed",
  regions: [{ id: "home-375-r1", kind: "modified" }],
});

function baseContext(overrides = {}) {
  return {
    conclusion: "success",
    run_url: "https://example.com/run",
    head_sha: "bbbbbbb",
    pr_number: 12,
    approved: null,
    label_present: false,
    require_approval: false,
    ...overrides,
  };
}

const gate = { should_run: true, full: false, reason: "visual-affecting changes" };

describe("decide", () => {
  it("ignores cancelled runs", () => {
    const decision = decide({ gate, manifest: manifestWithSnapshots([unchanged()]), context: baseContext({ conclusion: "cancelled" }) });
    expect(decision.state).toBeNull();
    expect(decision.kind).toBe("none");
  });

  it("ignores runs without a pull request", () => {
    const decision = decide({ gate, manifest: null, context: baseContext({ pr_number: null }) });
    expect(decision.state).toBeNull();
  });

  it("errors when the gate is missing", () => {
    const decision = decide({ gate: null, manifest: null, context: baseContext() });
    expect(decision.state).toBe("error");
    expect(decision.kind).toBe("error");
  });

  it("skips silently for drafts and bots", () => {
    expect(decide({ gate: { should_run: false, reason: "not-ready" }, manifest: null, context: baseContext() }).state).toBeNull();
    expect(decide({ gate: { should_run: false, reason: "bot-author-disabled" }, manifest: null, context: baseContext() }).state).toBeNull();
  });

  it("reports a green status when nothing visual changed", () => {
    const decision = decide({ gate: { should_run: false, reason: "no-visual-changes" }, manifest: null, context: baseContext() });
    expect(decision.state).toBe("success");
    expect(decision.kind).toBe("skipped");
    expect(decision.description).toMatch(/No visual-affecting changes/);
  });

  it("errors when the capture produced no manifest", () => {
    const decision = decide({ gate, manifest: null, context: baseContext() });
    expect(decision.state).toBe("error");
    expect(decision.kind).toBe("error");
  });

  it("errors when the manifest is invalid", () => {
    const decision = decide({
      gate,
      manifest: { schema: 999, snapshots: "not-a-list" },
      context: baseContext(),
    });
    expect(decision.state).toBe("error");
    expect(decision.manifest_errors.length).toBeGreaterThan(0);
  });

  it("fails on blocking checks", () => {
    const manifest = manifestWithSnapshots(
      [changedSnapshot()],
      [{ snapshot: "home-375", type: "blank", severity: "blocking", detail: "blank" }],
    );
    const decision = decide({ gate, manifest, context: baseContext() });
    expect(decision.state).toBe("failure");
    expect(decision.kind).toBe("blocking");
  });

  it("succeeds with no changes", () => {
    const decision = decide({ gate, manifest: manifestWithSnapshots([unchanged()]), context: baseContext() });
    expect(decision.state).toBe("success");
    expect(decision.kind).toBe("no-changes");
  });

  it("is advisory for changes by default", () => {
    const decision = decide({ gate, manifest: manifestWithSnapshots([changedSnapshot()]), context: baseContext() });
    expect(decision.state).toBe("success");
    expect(decision.kind).toBe("changes");
    expect(decision.description).toMatch(/advisory/);
  });

  it("requires approval when configured", () => {
    const decision = decide({
      gate,
      manifest: manifestWithSnapshots([changedSnapshot()]),
      context: baseContext({ require_approval: true }),
    });
    expect(decision.state).toBe("failure");
    expect(decision.kind).toBe("changes");
    expect(decision.description).toMatch(/approval required/);
  });

  it("accepts an approval for the current commit", () => {
    const decision = decide({
      gate,
      manifest: manifestWithSnapshots([changedSnapshot()]),
      context: baseContext({ approved: { sha: "bbbbbbb", by: "reviewer" }, label_present: true }),
    });
    expect(decision.state).toBe("success");
    expect(decision.kind).toBe("approved");
    expect(decision.description).toBe("Approved by @reviewer");
    expect(decision.expire_label).toBe(false);
  });

  it("expires an approval for an older commit", () => {
    const decision = decide({
      gate,
      manifest: manifestWithSnapshots([changedSnapshot()]),
      context: baseContext({ approved: { sha: "aaaaaaa", by: "reviewer" }, label_present: true }),
    });
    expect(decision.kind).toBe("changes");
    expect(decision.expire_label).toBe(true);
  });

  it("keeps descriptions inside the status limit", () => {
    const decision = decide({ gate, manifest: manifestWithSnapshots([changedSnapshot()]), context: baseContext() });
    expect(decision.description.length).toBeLessThanOrEqual(140);
  });
});
