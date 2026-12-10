/** @jest-environment node */

const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  templateToRoute,
  isPartial,
  deriveRoutes,
  parseRequestedRoutes,
} = require("../../../scripts/visual/routes.js");

function tmpTemplates(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vr-templates-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return root;
}

describe("templateToRoute", () => {
  it("maps templates the way templatefinder serves them", () => {
    expect(templateToRoute("templates/index.html")).toBe("/");
    expect(templateToRoute("templates/maas/index.html")).toBe("/maas");
    expect(templateToRoute("templates/maas/what-is-maas.html")).toBe("/maas/what-is-maas");
    expect(templateToRoute("templates/legal/terms.md")).toBe("/legal/terms");
    expect(templateToRoute("templates/index.md")).toBe("/");
  });

  it("rejects partials and non-templates", () => {
    expect(isPartial("foo/_partial.html")).toBe(true);
    expect(templateToRoute("templates/foo/_partial.html")).toBeNull();
    expect(templateToRoute("webapp/app.py")).toBeNull();
    expect(templateToRoute("templates/foo/notes.txt")).toBeNull();
  });
});

describe("deriveRoutes", () => {
  it("maps changed templates to routes", () => {
    const root = tmpTemplates({
      "index.html": "<h1>home</h1>",
      "maas/index.html": "<h1>maas</h1>",
      "maas/what-is-maas.html": "<h1>what</h1>",
    });
    const { routes, unresolved } = deriveRoutes({
      changedFiles: ["templates/maas/what-is-maas.html", "templates/maas/index.html"],
      templatesRoot: root,
      maxRoutes: 10,
    });
    expect(routes.map((route) => route.path).sort()).toEqual(["/maas", "/maas/what-is-maas"]);
    expect(unresolved).toEqual([]);
  });

  it("finds pages through partial include chains", () => {
    const root = tmpTemplates({
      "foo/index.html": '<h1>foo</h1>{% include "foo/_partial.html" %}',
      "foo/_partial.html": "<p>partial</p>",
      "bar/_nested.html": '{% include "foo/_partial.html" %}',
      "bar/index.html": '{% include "bar/_nested.html" %}',
      "unrelated/index.html": "<p>nothing</p>",
    });
    const { routes } = deriveRoutes({
      changedFiles: ["templates/foo/_partial.html"],
      templatesRoot: root,
      maxRoutes: 10,
    });
    expect(routes.map((route) => route.path).sort()).toEqual(["/bar", "/foo"]);
  });

  it("reports partials with no users and caps the route count", () => {
    const root = tmpTemplates({
      "a/index.html": "<p>a</p>",
      "b/index.html": "<p>b</p>",
      "c/index.html": "<p>c</p>",
      "orphan/_partial.html": "<p>orphan</p>",
    });
    const { routes, unresolved, truncated } = deriveRoutes({
      changedFiles: [
        "templates/a/index.html",
        "templates/b/index.html",
        "templates/c/index.html",
        "templates/orphan/_partial.html",
      ],
      templatesRoot: root,
      maxRoutes: 2,
    });
    expect(routes).toHaveLength(2);
    expect(truncated).toBe(1);
    expect(unresolved).toEqual(["templates/orphan/_partial.html"]);
  });
});

describe("parseRequestedRoutes", () => {
  it("reads a Visual routes line", () => {
    const { routes, invalid } = parseRequestedRoutes(
      "## Done\n\nVisual routes: /foo, /bar/baz\n\nMore text",
    );
    expect(routes).toEqual(["/foo", "/bar/baz"]);
    expect(invalid).toEqual([]);
  });

  it("rejects unsafe entries", () => {
    const { routes, invalid } = parseRequestedRoutes("Visual routes: /ok, javascript:alert(1)");
    expect(routes).toEqual(["/ok"]);
    expect(invalid).toHaveLength(1);
  });

  it("returns nothing without the line", () => {
    expect(parseRequestedRoutes("no commands here").routes).toEqual([]);
    expect(parseRequestedRoutes("").routes).toEqual([]);
  });
});
