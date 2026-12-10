"use strict";

/**
 * Integration test for the visual regression pipeline.
 *
 * Serves two tiny static sites (tests/visual/site-base and site-pr) with
 * known differences, runs scripts/visual/run.js against them with the
 * installed Chrome, and asserts on the resulting manifest:
 *
 *   /        an inserted section in the PR, plus a broken image
 *   /page    a colour change (modified region)
 *   /mobile  horizontal overflow on the PR at 375px
 *   /stable  identical on both sides, so it must be skipped by the HTML check
 *
 * Run with: yarn test-visual-integration
 *
 * See .github/VISUAL-REGRESSION.md.
 */

const assert = require("assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const repoRoot = process.cwd();

function runNode(args, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: repoRoot, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      stderr += "\n[integration] timed out\n";
    }, timeoutMs);
    child.on("close", (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}

function serve(root) {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
    // The real app maps extension-less routes to templates; mirror that.
    const file = path.extname(pathname) ? pathname : `${pathname}.html`;
    const resolved = path.resolve(root, `.${file}`);
    if (!resolved.startsWith(path.resolve(root))) {
      response.writeHead(403);
      response.end("forbidden");
      return;
    }
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(fs.readFileSync(resolved));
    } else {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("not found");
    }
  });
  return server;
}

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

async function main() {
  const baseServer = serve(path.join(repoRoot, "tests/visual/site-base"));
  const headServer = serve(path.join(repoRoot, "tests/visual/site-pr"));
  const basePort = await listen(baseServer);
  const headPort = await listen(headServer);

  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "visual-integration-"));
  const changedFiles = path.join(outDir, "changed-files.txt");
  fs.writeFileSync(changedFiles, "");

  console.log(`Serving base on :${basePort} and PR on :${headPort}; output in ${outDir}`);

  const result = await runNode(
    [
      path.join(repoRoot, "scripts/visual/run.js"),
      "--config", path.join(repoRoot, "tests/visual/fixtures/visual-regression.yaml"),
      "--base", `http://127.0.0.1:${basePort}`,
      "--pr", `http://127.0.0.1:${headPort}`,
      "--base-dir", path.join(repoRoot, "tests/visual/site-base"),
      "--head-dir", path.join(repoRoot, "tests/visual/site-pr"),
      "--out", path.join(outDir, "visual-output"),
      "--changed-files", changedFiles,
      "--concurrency", "2",
    ],
    300000,
  );
  await close(baseServer);
  await close(headServer);

  console.log(result.stdout);
  if (result.stderr) console.error(result.stderr);
  assert.strictEqual(result.status, 0, `run.js exited with ${result.status}`);

  const manifest = JSON.parse(fs.readFileSync(path.join(outDir, "visual-output/manifest.json"), "utf8"));
  const snapshot = (id) => manifest.snapshots.find((entry) => entry.id === id);
  const checksOf = (type) => manifest.checks.filter((check) => check.type === type);

  // /stable is byte-identical on both sides, so the HTML pre-check skips it.
  assert.ok(
    manifest.selection.skipped.some((entry) => entry.route === "/stable"),
    "expected /stable to be skipped because its HTML is identical",
  );
  assert.ok(!manifest.selection.captured.some((entry) => entry.startsWith("/stable@")), "stable must not be captured");

  // / has an inserted block; the screenshot heights equal the viewport for
  // both sides, so the check is on region placement, not the height delta.
  const home = snapshot("home-1280");
  assert.ok(home, "expected a home-1280 snapshot");
  assert.strictEqual(home.state, "changed", "home must be changed");
  assert.ok(
    home.regions.some((region) => region.kind === "inserted" && region.headBox.h >= 120),
    "expected an inserted region at least 120px tall",
  );
  assert.ok(
    !home.regions.some((region) => region.kind === "removed"),
    "expected no phantom removed regions at the page bottom",
  );

  // /page has a modified block (a rewrite, paired into one region).
  const page = snapshot("page-1280");
  assert.ok(page && page.state === "changed", "page must be changed");
  assert.ok(page.regions.some((region) => region.kind === "modified"), "page needs a modified region");
  assert.ok(
    page.regions.every((region) => region.kind === "modified"),
    "a replaced block must pair into modified regions only",
  );

  // The broken image is reported as a blocking failed_asset.
  const failedAssets = checksOf("failed_asset");
  assert.ok(failedAssets.length >= 1, "expected a failed_asset check for the missing image");
  assert.strictEqual(failedAssets[0].severity, "blocking");

  // /mobile overflows at 375px only.
  const overflow = checksOf("overflow_x");
  assert.ok(overflow.some((check) => check.snapshot === "mobile-375"), "expected overflow_x on mobile-375");
  assert.ok(!overflow.some((check) => check.snapshot === "mobile-1280"), "no overflow expected at 1280");

  // Report and composites exist.
  const reportPath = path.join(outDir, "visual-output/visual-report.html");
  assert.ok(fs.existsSync(reportPath), "the report must be written");
  const report = fs.readFileSync(reportPath, "utf8");
  assert.ok(report.includes("Visual regression report"), "report header missing");
  for (const region of home.regions) {
    assert.ok(region.composite, "every region needs a composite");
    assert.ok(
      fs.existsSync(path.join(outDir, "visual-output", region.composite)),
      `composite ${region.composite} must exist`,
    );
  }

  console.log("Integration test passed:");
  console.log(`  snapshots: ${manifest.summary.snapshots}, changed: ${manifest.summary.changed}`);
  console.log(`  checks: ${manifest.checks.map((check) => `${check.severity}:${check.type}(${check.snapshot})`).join(", ")}`);
  console.log(`  skipped: ${manifest.selection.skipped.map((entry) => entry.route).join(", ")}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
