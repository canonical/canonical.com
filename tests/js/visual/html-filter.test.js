/** @jest-environment node */

const { normaliseHtml, htmlEqual } = require("../../../scripts/visual/html-filter.js");

describe("normaliseHtml", () => {
  it("removes every occurrence of a CSP nonce, including inside inline JS", () => {
    const nonceA = "AbC123AbC123AbC123AbC12";
    const nonceB = "XyZ987XyZ987XyZ987XyZ98";
    const page = (nonce) => [
      "<html><head>",
      `<script nonce="${nonce}">window.liteYouTubeNonce = "${nonce}";</script>`,
      "</head><body></body></html>",
    ].join("");
    const a = normaliseHtml(page(nonceA));
    const b = normaliseHtml(page(nonceB));
    expect(a).toBe(b);
    expect(a).toContain("NONCE");
    expect(a).not.toContain(nonceA);
    expect(a).not.toContain(nonceB);
  });

  it("removes CSRF tokens", () => {
    const html = '<input type="hidden" name="csrf_token" value="secret-token" data-x><a href="/f?csrf_token=abc123">x</a>';
    const out = normaliseHtml(html);
    expect(out).not.toContain("secret-token");
    expect(out).not.toContain("abc123");
    expect(out).toContain("CSRF");
  });

  it("normalises the base and PR server ports", () => {
    const ports = { "localhost:8002": "localhost:HOST", "localhost:8003": "localhost:HOST" };
    const base = normaliseHtml('<img src="http://localhost:8002/x.png">', { ports });
    const head = normaliseHtml('<img src="http://localhost:8003/x.png">', { ports });
    expect(base).toBe(head);
    expect(base).toContain("localhost:HOST");
  });

  it("applies extra rules from the config", () => {
    const rules = [{ pattern: "data-request-id=\"[^\"]*\"", replace: 'data-request-id="ID"' }];
    const a = normaliseHtml('<body data-request-id="1">', { rules });
    const b = normaliseHtml('<body data-request-id="2">', { rules });
    expect(a).toBe(b);
    expect(a).toContain('data-request-id="ID"');
  });
});

describe("htmlEqual", () => {
  it("ignores nonce-only differences", () => {
    const ports = { "localhost:8002": "HOST", "localhost:8003": "HOST" };
    const base = '<script nonce="AAAA1111AAAA1111AAAA11" src="http://localhost:8002/a.js"></script>';
    const head = '<script nonce="BBBB2222BBBB2222BBBB22" src="http://localhost:8003/a.js"></script>';
    expect(htmlEqual(base, head, { ports })).toBe(true);
  });

  it("reports real differences", () => {
    expect(htmlEqual("<p>One</p>", "<p>Two</p>")).toBe(false);
  });
});
