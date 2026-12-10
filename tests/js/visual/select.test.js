/** @jest-environment node */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { DEFAULTS, deepMerge } = require("../../../scripts/visual/config.js");
const {
  globToRegExp,
  matchesAny,
  isForceFullPath,
  diffStaticTrees,
  findStaticReferences,
  buildSelection,
} = require("../../../scripts/visual/select.js");

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "vr-select-"));
}

function writeFiles(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
}

function config(overrides) {
  return deepMerge(DEFAULTS, overrides);
}

describe("glob helpers", () => {
  it("matches ** across directories and * within one", () => {
    expect(globToRegExp("static/json/**").test("static/json/a/b.json")).toBe(true);
    expect(globToRegExp("static/json/**").test("static/css/styles.css")).toBe(false);
    expect(globToRegExp("webapp/*.py").test("webapp/app.py")).toBe(true);
    expect(globToRegExp("webapp/*.py").test("webapp/sub/app.py")).toBe(false);
  });

  it("treats force paths conservatively", () => {
    const patterns = ["webapp/**", "requirements.txt"];
    expect(isForceFullPath("webapp/views.py", patterns)).toBe(true);
    expect(isForceFullPath("requirements.txt", patterns)).toBe(true);
    expect(isForceFullPath("templates/index.html", patterns)).toBe(false);
    expect(matchesAny(patterns, "templates/index.html")).toBe(false);
  });
});

describe("diffStaticTrees", () => {
  it("compares built assets and ignores source maps", () => {
    const base = tmpDir();
    const head = tmpDir();
    writeFiles(base, {
      "static/js/same.js": "same",
      "static/js/changed.js": "old",
      "static/js/removed.js": "gone",
      "static/js/ignored.js.map": "map",
    });
    writeFiles(head, {
      "static/js/same.js": "same",
      "static/js/changed.js": "new",
      "static/css/added.css": "new",
      "static/js/ignored.js.map": "different map",
    });
    expect(diffStaticTrees({ baseDir: base, headDir: head })).toEqual([
      "static/css/added.css",
      "static/js/changed.js",
      "static/js/removed.js",
    ]);
  });
});

describe("findStaticReferences", () => {
  it("distinguishes versioned and unversioned template references", () => {
    const head = tmpDir();
    writeFiles(head, {
      "templates/a.html": "{{ versioned_static('js/vendored.js') }}",
      "templates/b.html": '<script src="/static/js/unversioned.js"></script>',
      "templates/c.html": "<p>nothing</p>",
    });
    const versioned = findStaticReferences({ headDir: head, staticRel: "js/vendored.js" });
    expect(versioned).toHaveLength(1);
    expect(versioned[0].versioned).toBe(true);
    expect(versioned[0].unversioned).toBe(false);

    const unversioned = findStaticReferences({ headDir: head, staticRel: "js/unversioned.js" });
    expect(unversioned).toHaveLength(1);
    expect(unversioned[0].unversioned).toBe(true);

    expect(findStaticReferences({ headDir: head, staticRel: "js/absent.js" })).toEqual([]);
  });
});

describe("buildSelection", () => {
  const links = [{ path: "/", name: "Home", visual: {} }, { path: "/maas", name: "Maas", visual: {} }];

  it("forces a full capture for views and lockfiles", () => {
    const selection = buildSelection({
      config: config({ force_full_capture_paths: ["webapp/**", "yarn.lock"] }),
      links,
      changedFiles: ["webapp/views.py"],
      prBody: "",
      baseDir: tmpDir(),
      headDir: tmpDir(),
      forceFull: false,
    });
    expect(selection.full).toBe(true);
    expect(selection.routes.every((route) => route.forced)).toBe(true);
  });

  it("derives routes from changed templates", () => {
    const head = tmpDir();
    writeFiles(head, { "templates/foo/index.html": "<p>foo</p>" });
    const selection = buildSelection({
      config: config({}),
      links,
      changedFiles: ["templates/foo/index.html"],
      prBody: "",
      baseDir: tmpDir(),
      headDir: head,
      forceFull: false,
    });
    const derived = selection.routes.find((route) => route.path === "/foo");
    expect(derived).toBeTruthy();
    expect(derived.source).toBe("derived");
    expect(derived.forced).toBe(false);
  });

  it("honours routes requested in the PR body", () => {
    const selection = buildSelection({
      config: config({}),
      links,
      changedFiles: [],
      prBody: "Visual routes: /custom/page",
      baseDir: tmpDir(),
      headDir: tmpDir(),
      forceFull: false,
    });
    const requested = selection.routes.find((route) => route.path === "/custom/page");
    expect(requested).toBeTruthy();
    expect(requested.source).toBe("requested");
    expect(requested.forced).toBe(true);
  });

  it("forces the canary route and flags unversioned static references", () => {
    const base = tmpDir();
    const head = tmpDir();
    writeFiles(base, {
      "static/js/unversioned.js": "old",
      "templates/page.html": '<script src="/static/js/unversioned.js"></script>',
    });
    writeFiles(head, {
      "static/js/unversioned.js": "new",
      "templates/page.html": '<script src="/static/js/unversioned.js"></script>',
      "templates/page/index.html": "<p>page</p>",
    });
    const selection = buildSelection({
      config: config({ always_capture: ["/"] }),
      links,
      changedFiles: ["templates/page/index.html"],
      prBody: "",
      baseDir: base,
      headDir: head,
      forceFull: false,
    });
    expect(selection.full).toBe(false);
    expect(selection.routes.find((route) => route.path === "/").forced).toBe(true);
    const derived = selection.routes.find((route) => route.path === "/page");
    expect(derived.forced).toBe(true);
    expect(selection.notes.join("\n")).toMatch(/unversioned\.js is referenced without a version hash/);
  });
});
