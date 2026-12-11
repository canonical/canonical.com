/** @jest-environment node */

const {
  SCHEMA_VERSION,
  validateManifest,
  summarise,
  changeSummary,
  safeFileName,
} = require("../../../scripts/visual/manifest.js");

function validManifest(overrides = {}) {
  return {
    schema: SCHEMA_VERSION,
    run: { base_sha: "aaaaaaa", head_sha: "bbbbbbb", mode: "auto", chrome: "159", playwright_core: "1.55.0", widths: [375], duration_ms: 10 },
    selection: { full: false, captured: ["/@375"], skipped: [], notes: [], static_changes: [] },
    snapshots: [
      {
        id: "home-375",
        route: "/",
        width: 375,
        source: "fixed",
        state: "changed",
        regions: [
          { id: "home-375-r1", kind: "inserted", pixels: 10, composite: "composites/home-375-r1.png" },
        ],
      },
    ],
    groups: [],
    checks: [{ snapshot: "home-375", type: "failed_asset", severity: "blocking", detail: "img missing" }],
    summary: { snapshots: 1, changed: 1, new: 0, removed: 0, blocking: 1, warnings: 0 },
    ...overrides,
  };
}

describe("safeFileName", () => {
  it("accepts plain file names and rejects traversal", () => {
    expect(safeFileName("composites/home-375-r1.png")).toBe(true);
    expect(safeFileName("home-375-r1.jpg")).toBe(true);
    expect(safeFileName("../../etc/passwd")).toBe(false);
    expect(safeFileName("composites/home 375.png")).toBe(false);
    expect(safeFileName("x.svg")).toBe(false);
  });
});

describe("validateManifest", () => {
  it("accepts a well-formed manifest", () => {
    expect(validateManifest(validManifest())).toEqual({ ok: true, errors: [] });
  });

  it("rejects the wrong schema version", () => {
    const { ok, errors } = validateManifest(validManifest({ schema: 2 }));
    expect(ok).toBe(false);
    expect(errors.join("\n")).toMatch(/schema/);
  });

  it("rejects unsafe region file names", () => {
    const manifest = validManifest();
    manifest.snapshots[0].regions[0].composite = "../../evil.png";
    const { ok, errors } = validateManifest(manifest);
    expect(ok).toBe(false);
    expect(errors.join("\n")).toMatch(/composite/);
  });

  it("rejects unknown severities and states", () => {
    const manifest = validManifest();
    manifest.checks[0].severity = "catastrophic";
    expect(validateManifest(manifest).ok).toBe(false);
    manifest.checks[0].severity = "blocking";
    manifest.snapshots[0].state = "weird";
    expect(validateManifest(manifest).ok).toBe(false);
  });

  it("rejects non-integer summaries", () => {
    const manifest = validManifest();
    manifest.summary.changed = "1";
    expect(validateManifest(manifest).ok).toBe(false);
  });

  it("rejects a missing list", () => {
    const { ok, errors } = validateManifest(validManifest({ snapshots: null }));
    expect(ok).toBe(false);
    expect(errors.join("\n")).toMatch(/snapshots/);
  });
});

describe("summarise", () => {
  it("counts states and severities", () => {
    const manifest = validManifest({
      snapshots: [
        { id: "a-375", route: "/a", width: 375, state: "changed", regions: [] },
        { id: "b-375", route: "/b", width: 375, state: "new", regions: [] },
        { id: "c-375", route: "/c", width: 375, state: "removed", regions: [] },
        { id: "d-375", route: "/d", width: 375, state: "flaky", regions: [] },
        { id: "e-375", route: "/e", width: 375, state: "unchanged", regions: [] },
      ],
      checks: [
        { snapshot: "a-375", type: "blank", severity: "blocking", detail: "" },
        { snapshot: "a-375", type: "unstable", severity: "warning", detail: "" },
      ],
    });
    const summary = summarise(manifest);
    expect(summary).toMatchObject({ snapshots: 5, changed: 1, new: 1, removed: 1, unstable: 1, blocking: 1, warnings: 1 });
  });
});

describe("changeSummary", () => {
  it("describes the headline", () => {
    expect(changeSummary(validManifest({ snapshots: [], checks: [], summary: {} }))).toBe("No visual changes (0 snapshots)");
    const changed = validManifest({
      snapshots: [
        { id: "a-375", route: "/a", width: 375, state: "changed", regions: [] },
        { id: "b-375", route: "/b", width: 375, state: "unchanged", regions: [] },
      ],
      checks: [],
    });
    expect(changeSummary(changed)).toBe("1 of 2 snapshots changed");
    const blocking = validManifest({
      snapshots: [],
      checks: [{ snapshot: "", type: "blank", severity: "blocking", detail: "" }],
    });
    expect(changeSummary(blocking)).toBe("1 blocking visual problem(s)");
  });
});
