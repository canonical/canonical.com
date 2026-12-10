/** @jest-environment node */

const { DEFAULTS, deepMerge } = require("../../../scripts/visual/config.js");
const { runChecks, normaliseMessage } = require("../../../scripts/visual/checks.js");

const config = () => deepMerge(DEFAULTS, {});

function side(overrides = {}) {
  return {
    httpStatus: 200,
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
    httpErrors: [],
    overflowX: { value: false, elements: [] },
    height: 800,
    stable: true,
    cookieBannerVisible: false,
    blockedHosts: [],
    blank: { share: 0.2, colour: "#ffffff" },
    ...overrides,
  };
}

function snapshot(overrides = {}) {
  return {
    id: "x-1280",
    route: "/x",
    width: 1280,
    source: "fixed",
    state: "unchanged",
    base: side(),
    head: side(),
    diff: { truncatedRegions: 0 },
    regions: [],
    ...overrides,
  };
}

const types = (checks) => checks.map((check) => check.type);

describe("normaliseMessage", () => {
  it("ignores positions, numbers and URLs", () => {
    expect(normaliseMessage("Error at https://example.com/x.js:10:5 code 404"))
      .toBe(normaliseMessage("Error at https://example.com/y.js:99:2 code 500"));
  });
});

describe("runChecks", () => {
  it("flags new console errors only", () => {
    const checks = runChecks([
      snapshot({ head: side({ consoleErrors: ["boom:12:3"] }) }),
      snapshot({ id: "y-1280", base: side({ consoleErrors: ["old:1:2"] }), head: side({ consoleErrors: ["old:9:8"] }) }),
    ], config());
    expect(types(checks).filter((type) => type === "new_console_error")).toHaveLength(1);
    expect(checks[0].severity).toBe("warning");
  });

  it("flags new failed assets and pre-existing ones differently", () => {
    const checks = runChecks([
      snapshot({
        head: side({ httpErrors: [{ url: "http://x/img.png", status: 404 }] }),
      }),
      snapshot({
        id: "y-1280",
        base: side({ httpErrors: [{ url: "http://x/old.png", status: 404 }] }),
        head: side({ httpErrors: [{ url: "http://x/old.png", status: 404 }] }),
      }),
    ], config());
    expect(types(checks).filter((type) => type === "failed_asset")).toHaveLength(1);
    expect(checks[0].severity).toBe("blocking");
  });

  it("flags new uncaught exceptions", () => {
    const checks = runChecks([
      snapshot({ head: side({ pageErrors: ["TypeError: x is undefined"] }) }),
    ], config());
    expect(types(checks)).toContain("uncaught_error");
    expect(checks[0].severity).toBe("blocking");
  });

  it("flags route errors on the PR only", () => {
    const checks = runChecks([
      snapshot({ head: side({ httpStatus: 500 }) }),
      snapshot({ id: "y-1280", base: side({ httpStatus: 500 }), head: side({ httpStatus: 500 }) }),
    ], config());
    const httpErrors = checks.filter((check) => check.type === "http_error");
    expect(httpErrors).toHaveLength(2);
    expect(httpErrors[0].severity).toBe("blocking");
    expect(httpErrors[1].severity).toBe("info");
  });

  it("flags blank pages only when the base renders", () => {
    const checks = runChecks([
      snapshot({ head: side({ blank: { share: 0.995, colour: "#ffffff" } }) }),
      snapshot({ id: "y-1280", base: side({ blank: { share: 0.99, colour: "#ffffff" } }), head: side({ blank: { share: 0.99, colour: "#ffffff" } }) }),
    ], config());
    expect(types(checks).filter((type) => type === "blank")).toHaveLength(1);
    expect(checks[0].severity).toBe("blocking");
  });

  it("marks a removed fixed route as blocking and a derived one as info", () => {
    const checks = runChecks([
      snapshot({ state: "removed", source: "fixed" }),
      snapshot({ id: "y-1280", state: "removed", source: "derived" }),
    ], config());
    const removed = checks.filter((check) => check.type === "route_removed");
    expect(removed).toHaveLength(2);
    expect(removed[0].severity).toBe("blocking");
    expect(removed[1].severity).toBe("info");
  });

  it("flags new horizontal overflow", () => {
    const checks = runChecks([
      snapshot({ head: side({ overflowX: { value: true, elements: ["div#wide"] } }) }),
      snapshot({ id: "y-1280", base: side({ overflowX: { value: true, elements: [] } }), head: side({ overflowX: { value: true, elements: [] } }) }),
    ], config());
    const overflow = checks.filter((check) => check.type === "overflow_x");
    expect(overflow).toHaveLength(1);
    expect(overflow[0].detail).toContain("div#wide");
  });

  it("warns about unstable captures and flaky diffs", () => {
    const checks = runChecks([
      snapshot({ head: side({ stable: false }) }),
      snapshot({ id: "y-1280", state: "flaky" }),
    ], config());
    expect(types(checks)).toContain("unstable");
    expect(types(checks)).toContain("flaky_diff");
  });
});
