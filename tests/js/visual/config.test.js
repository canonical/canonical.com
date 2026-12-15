/** @jest-environment node */

const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  loadConfig,
  loadRoutes,
  routePathFromUrl,
} = require("../../../scripts/visual/config.js");

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "vr-config-"));
}

describe("routePathFromUrl", () => {
  it("maps canonical.com URLs to routes", () => {
    expect(routePathFromUrl("https://canonical.com/")).toBe("/");
    expect(routePathFromUrl("https://canonical.com/maas")).toBe("/maas");
    expect(routePathFromUrl("https://canonical.com/maas/")).toBe("/maas");
    expect(routePathFromUrl("https://canonical.com/solutions/ai")).toBe("/solutions/ai");
  });

  it("accepts bare paths", () => {
    expect(routePathFromUrl("/data")).toBe("/data");
    expect(routePathFromUrl("data")).toBe("/data");
  });
});

describe("loadConfig", () => {
  it("merges overrides into the defaults and resolves paths", () => {
    const dir = tmpDir();
    const configPath = path.join(dir, "visual-regression.yaml");
    fs.writeFileSync(
      configPath,
      [
        "widths: [800]",
        "concurrency: 2",
        "network:",
        "  allow_hosts: [example.com]",
      ].join("\n"),
    );
    const config = loadConfig(configPath);
    expect(config.widths).toEqual([800]);
    expect(config.concurrency).toBe(2);
    expect(config.network.allow_hosts).toEqual(["example.com"]);
    expect(config.network.stubs).toEqual([]);
    expect(config.diff.min_region_pixels).toBe(20);
    expect(config.routesFile).toBe(path.join(dir, "test-links.yaml"));
    expect(config.configPath).toBe(configPath);
  });

  it("falls back to the defaults with a warning when the file is missing", () => {
    const config = loadConfig(path.join(tmpDir(), "missing.yaml"));
    expect(config.warnings).toHaveLength(1);
    expect(config.widths).toEqual([375, 1280]);
  });

  it("rejects invalid values", () => {
    const dir = tmpDir();
    const configPath = path.join(dir, "visual-regression.yaml");
    fs.writeFileSync(configPath, "widths: []\n");
    expect(() => loadConfig(configPath)).toThrow(/widths/);

    fs.writeFileSync(configPath, "html_normalise:\n  - pattern: 3\n");
    expect(() => loadConfig(configPath)).toThrow(/html_normalise/);

    fs.writeFileSync(configPath, "diff:\n  pixel_threshold: nope\n");
    expect(() => loadConfig(configPath)).toThrow(/pixel_threshold/);
  });
});

describe("loadRoutes", () => {
  it("reads links, converts URLs and keeps per-route visual options", () => {
    const dir = tmpDir();
    fs.writeFileSync(
      path.join(dir, "test-links.yaml"),
      [
        "links:",
        "  - name: Homepage",
        "    url: https://canonical.com/",
        "    visual:",
        "      mask: ['[data-js=\"latest-news\"]']",
        "  - name: Maas page",
        "    url: https://canonical.com/maas",
      ].join("\n"),
    );
    const config = loadConfig(path.join(dir, "visual-regression.yaml"));
    const routes = loadRoutes(config);
    expect(routes).toHaveLength(2);
    expect(routes[0].path).toBe("/");
    expect(routes[0].visual.mask).toEqual(['[data-js="latest-news"]']);
    expect(routes[1].path).toBe("/maas");
    expect(routes[1].visual).toEqual({});
  });

  it("throws when the routes file is missing", () => {
    const config = loadConfig(path.join(tmpDir(), "visual-regression.yaml"));
    expect(() => loadRoutes(config)).toThrow(/Routes file/);
  });
});
