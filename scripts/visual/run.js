"use strict";

/**
 * Visual regression run.
 *
 * Compares a PR with its base commit, both served locally by the capture
 * workflow:
 *
 *   select routes → probe rendered HTML → capture screenshots → compare →
 *   confirm differences → hard checks → report + manifest
 *
 * Exit codes: 0 success (including visual differences), 1 strict failure
 * (--strict with blocking checks), 2 tooling or infrastructure error.
 *
 * Usage:
 *   node scripts/visual/run.js --base http://localhost:8002 \
 *     --pr http://localhost:8003 --base-dir base --head-dir pr \
 *     --out visual-output --changed-files changed.txt [--full] [--strict]
 *
 * See .github/VISUAL-REGRESSION.md.
 */

const fs = require("fs");
const path = require("path");
const { parseArgs } = require("node:util");
const { diffLines } = require("diff");

const { loadConfig, loadRoutes, masksForRoute } = require("./config.js");
const { buildSelection } = require("./select.js");
const { htmlEqual } = require("./html-filter.js");
const { launchBrowser, capturePair, captureSide } = require("./capture.js");
const { createNetwork, loadStubs } = require("./network.js");
const { diffImages, maskBetween } = require("./compare.js");
const { runChecks } = require("./checks.js");
const { renderReport, renderJobSummary } = require("./report.js");
const { composeRegionImage, composeThumbnail } = require("./compose.js");
const png = require("./png.js");
const { SCHEMA_VERSION, summarise } = require("./manifest.js");

const EXIT_OK = 0;
const EXIT_STRICT = 1;
const EXIT_ERROR = 2;

const USAGE = `Usage: node scripts/visual/run.js --base <url> --pr <url> [options]

  --config <file>        Config file (default: visual-regression.yaml)
  --base <url>           Base server (default: http://localhost:8002)
  --pr <url>             PR server (default: same as --base)
  --base-dir <dir>       Base checkout (default: .) — used for the static diff
  --head-dir <dir>       PR checkout (default: .)
  --out <dir>            Output directory (default: visual-output)
  --changed-files <file> Newline-separated changed paths (git diff --name-only)
  --pr-body-file <file>  PR body, for a "Visual routes:" line
  --base-sha <sha>       Base commit SHA (recorded in the manifest)
  --head-sha <sha>       PR commit SHA (recorded in the manifest)
  --full                 Capture every route, skipping the HTML pre-filter
  --strict               Exit 1 when blocking checks fail
  --concurrency <n>      Parallel captures (default from config)
  --self-test <n>        Compare a server with itself n times (spike check)
  --help                 Show this message
`;

function parseCliArgs(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      config: { type: "string", default: "visual-regression.yaml" },
      base: { type: "string", default: "http://localhost:8002" },
      pr: { type: "string" },
      "base-dir": { type: "string", default: "." },
      "head-dir": { type: "string", default: "." },
      out: { type: "string", default: "visual-output" },
      "changed-files": { type: "string" },
      "pr-body-file": { type: "string" },
      "base-sha": { type: "string", default: "" },
      "head-sha": { type: "string", default: "" },
      full: { type: "boolean", default: false },
      strict: { type: "boolean", default: false },
      concurrency: { type: "string" },
      "self-test": { type: "string" },
      help: { type: "boolean", default: false },
    },
  });
  return values;
}

function log(message) {
  process.stdout.write(`${message}\n`);
}

function readLines(file) {
  if (!file || !fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function readText(file) {
  if (!file || !fs.existsSync(file)) return "";
  return fs.readFileSync(file, "utf8");
}

/** Safe snapshot identifier: "/maas" @1280 → "maas-1280". */
function snapshotId(routePath, width) {
  const slug = routePath.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase();
  return `${slug || "home"}-${width}`;
}

async function pool(items, size, worker) {
  const queue = [...items];
  const workers = Array.from(
    { length: Math.max(1, Math.min(size, queue.length || 1)) },
    async () => {
      while (queue.length) {
        const item = queue.shift();
        await worker(item);
      }
    },
  );
  await Promise.all(workers);
}

async function probeRoute(url, timeoutMs = 30000) {
  try {
    const response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });
    const text = response.status >= 200 && response.status < 400 ? await response.text() : "";
    return { status: response.status, text };
  } catch (error) {
    return { status: 0, text: "", error: String(error.message || error) };
  }
}

/** Fraction of `inner` covered by `outer` (both {x,y,w,h}). */
function overlapRatio(outer, inner) {
  if (!outer || !inner) return 0;
  const x = Math.max(outer.x, inner.x);
  const y = Math.max(outer.y, inner.y);
  const right = Math.min(outer.x + outer.w, inner.x + inner.w);
  const bottom = Math.min(outer.y + outer.h, inner.y + inner.h);
  if (right <= x || bottom <= y) return 0;
  const area = (right - x) * (bottom - y);
  return area / Math.max(1, inner.w * inner.h);
}

function regionBox(region) {
  return region.headBox && region.headBox.h > 0 ? region.headBox : region.baseBox;
}

/** Keep regions (from the second capture) that also appeared in the first. */
function confirmRegions(first, second) {
  return second.filter((candidate) =>
    first.some((original) => overlapRatio(regionBox(original), regionBox(candidate)) >= 0.5
      || overlapRatio(regionBox(candidate), regionBox(original)) >= 0.5));
}

function renderAriaDiff(base, head) {
  if (!base || !head || base === head) return "";
  const parts = diffLines(base, head);
  const lines = [];
  for (const part of parts) {
    const prefix = part.added ? "+" : part.removed ? "-" : " ";
    if (prefix === " " && lines.length > 0 && lines.length > 2000) break;
    for (const line of part.value.split("\n")) {
      if (!line) continue;
      lines.push(`${prefix} ${line}`);
      if (lines.length > 2000) break;
    }
    if (lines.length > 2000) break;
  }
  return lines.join("\n").slice(0, 20000);
}

function sideSummary(side) {
  if (!side) return null;
  return {
    http_status: side.httpStatus,
    height: side.height,
    stable: side.stable,
    blank_share: side.blank ? Number(side.blank.share.toFixed(3)) : null,
    console_errors: side.consoleErrors.slice(0, 5),
    page_errors: side.pageErrors.slice(0, 5),
    failed_requests: side.failedRequests.map((entry) => entry.url).slice(0, 5),
    http_errors: side.httpErrors.map((entry) => `${entry.status} ${entry.url}`).slice(0, 5),
    overflow_x: side.overflowX.value,
    cookie_banner_visible: side.cookieBannerVisible,
    blocked_hosts: side.blockedHosts,
  };
}

async function captureSnapshot(job) {
  const {
    route, width, mode, config, browser, network, baseUrl, headUrl, outDir, baseImgCache,
  } = job;
  const id = snapshotId(route.path, width);
  const masks = masksForRoute(config, route);

  let base = null;
  let head = null;
  if (mode !== "head") {
    base = await captureSide({
      browser, url: `${baseUrl}${route.path}`, width, config,
      network, sink: { blocked: new Set() }, masks,
    });
  }
  if (mode !== "base") {
    head = await captureSide({
      browser, url: `${headUrl}${route.path}`, width, config,
      network, sink: { blocked: new Set() }, masks,
    });
  }

  const baseImg = base && base.png ? png.decode(base.png) : null;
  const headImg = head && head.png ? png.decode(head.png) : null;
  if (baseImg) base.blank = png.dominantColourShare(baseImg);
  if (headImg) head.blank = png.dominantColourShare(headImg);

  let state;
  let diff = null;
  if (mode === "head") {
    state = "new";
  } else if (mode === "base") {
    state = "removed";
  } else {
    diff = diffImages(base.png, head.png, config);
    state = diff.identical ? "unchanged" : "changed";

    if (state === "changed" && config.diff.confirm_changes && diff.regions.length > 0) {
      const second = await capturePair({
        browser, baseUrl, headUrl, routePath: route.path, width, config, network, masks,
      });
      const secondDiff = diffImages(second.base.png, second.head.png, config);
      const confirmed = confirmRegions(diff.regions, secondDiff.regions);
      if (confirmed.length === 0) {
        state = "flaky";
        diff = { ...diff, regions: [], changedPixels: 0, suppressedRegions: diff.regions.length };
      } else {
        diff = { ...secondDiff, regions: confirmed };
      }
    }
  }

  const snapshot = {
    id,
    route: route.path,
    source: route.source,
    width,
    state,
    base,
    head,
    diff,
    regions: diff ? diff.regions : [],
    aria_diff: renderAriaDiff(base && base.ariaSnapshot, head && head.ariaSnapshot),
    thumbnail: null,
  };

  // Write full-page screenshots for anything that changed.
  if (["changed", "new", "removed", "flaky"].includes(state)) {
    if (base && base.png) fs.writeFileSync(path.join(outDir, "snapshots", `${id}-base.png`), base.png);
    if (head && head.png) fs.writeFileSync(path.join(outDir, "snapshots", `${id}-head.png`), head.png);
  }

  // Region composites and a full-page thumbnail for the report.
  if (state === "changed" && snapshot.regions.length) {
    for (const [index, region] of snapshot.regions.entries()) {
      const baseCrop = baseImg ? png.crop(baseImg, region.baseBox) : null;
      const headCrop = headImg ? png.crop(headImg, region.headBox) : null;
      let highlight = null;
      if (baseCrop && headCrop
        && baseCrop.width === headCrop.width
        && baseCrop.height === headCrop.height
        && baseCrop.height > 0) {
        const { mask } = maskBetween(baseCrop, headCrop, config);
        highlight = png.highlight(headCrop, mask);
      }
      region.key = png.hash(Buffer.concat([
        baseCrop ? baseCrop.data : Buffer.alloc(0),
        headCrop ? headCrop.data : Buffer.alloc(0),
      ]));
      const { buffer } = await composeRegionImage(browser, {
        baseImage: baseCrop,
        headImage: headCrop,
        diffImage: highlight,
        caption: `${route.path} @ ${width}px — region ${index + 1} of ${snapshot.regions.length}`,
        config,
      });
      const file = `composites/${id}-r${index + 1}.png`;
      fs.writeFileSync(path.join(outDir, file), buffer);
      region.composite = file;
    }
    if (baseImg && headImg) {
      const thumbnail = await composeThumbnail(browser, {
        baseImage: baseImg,
        headImage: headImg,
        caption: `${route.path} @ ${width}px`,
        config,
      });
      const file = `composites/${id}-thumb.jpg`;
      fs.writeFileSync(path.join(outDir, file), thumbnail);
      snapshot.thumbnail = file;
    }
  }

  baseImgCache.set(id, snapshot);
  log(`  ${id}: ${state}${diff && diff.regions.length ? ` (${diff.regions.length} region(s))` : ""}`);
  return snapshot;
}

async function selfTest({ count, config, browser, network, baseUrl, baseDir, changedFiles }) {
  const links = loadRoutes(config);
  const routes = links;
  log(`Self-test: comparing ${baseUrl} with itself ${count} time(s) across ${routes.length} route(s) and ${config.widths.length} width(s)`);
  let differences = 0;
  for (let iteration = 1; iteration <= count; iteration += 1) {
    for (const route of routes) {
      for (const width of config.widths) {
        const { base, head } = await capturePair({
          browser, baseUrl, headUrl: baseUrl, routePath: route.path, width, config, network,
          masks: masksForRoute(config, route),
        });
        const diff = diffImages(base.png, head.png, config);
        if (!diff.identical || diff.regions.length > 0) {
          differences += 1;
          log(`  DIFFERENCE ${route.path} @${width} (iteration ${iteration}): ${diff.changedPixels} pixels, ${diff.regions.length} region(s), alignment ${diff.alignment}`);
        }
      }
    }
    log(`  iteration ${iteration}/${count} done; ${differences} difference(s) so far`);
  }
  if (differences === 0) {
    log("Self-test passed: no differences across all repeats.");
    return EXIT_OK;
  }
  log(`Self-test failed: ${differences} differing capture pair(s).`);
  return EXIT_STRICT;
}

async function run(options) {
  const config = loadConfig(options.config);
  if (options.concurrency) config.concurrency = Number(options.concurrency);
  const baseUrl = String(options.base).replace(/\/$/, "");
  const headUrl = String(options.pr || options.base).replace(/\/$/, "");
  const baseDir = path.resolve(options["base-dir"]);
  const headDir = path.resolve(options["head-dir"]);
  const outDir = path.resolve(options.out);

  fs.mkdirSync(path.join(outDir, "composites"), { recursive: true });
  fs.mkdirSync(path.join(outDir, "snapshots"), { recursive: true });

  const started = Date.now();
  const browser = await launchBrowser(config);
  const stubs = loadStubs(config.network.stubs, config.dir);
  const network = createNetwork({
    selfOrigins: [new URL(baseUrl).origin, new URL(headUrl).origin],
    allowHosts: config.network.allow_hosts,
    stubs,
  });
  const chromeVersion = browser.version();
  log(`Browser: ${chromeVersion}`);

  try {
    if (options["self-test"]) {
      const count = Number(options["self-test"]);
      if (!Number.isInteger(count) || count < 1) throw new Error("--self-test needs a positive integer");
      return await selfTest({
        count, config, browser, network, baseUrl, baseDir,
        changedFiles: readLines(options["changed-files"]),
      });
    }

    const changedFiles = readLines(options["changed-files"]);
    const prBody = readText(options["pr-body-file"]);
    const links = loadRoutes(config);
    const selection = buildSelection({
      config, links, changedFiles, prBody, baseDir, headDir, forceFull: options.full,
    });
    log(`Routes: ${selection.routes.length} candidate(s)${selection.full ? ", full capture" : ""}`);

    // Probe the rendered HTML of every candidate route.
    const htmlOptions = {
      rules: config.html_normalise,
      ports: {
        [new URL(baseUrl).host]: "HOST",
        [new URL(headUrl).host]: "HOST",
      },
    };
    const probes = new Map();
    await pool(selection.routes, config.concurrency, async (route) => {
      const [base, head] = await Promise.all([
        probeRoute(`${baseUrl}${route.path}`),
        probeRoute(`${headUrl}${route.path}`),
      ]);
      probes.set(route.path, { base, head });
    });

    const jobs = [];
    const skipped = [];
    for (const route of selection.routes) {
      const probe = probes.get(route.path);
      const baseOk = probe.base.status >= 200 && probe.base.status < 400;
      const headOk = probe.head.status >= 200 && probe.head.status < 400;
      let mode = "pair";
      if (baseOk && headOk) {
        if (!route.forced && !selection.full && htmlEqual(probe.base.text, probe.head.text, htmlOptions)) {
          skipped.push({ route: route.path, reason: "rendered HTML is identical" });
          continue;
        }
      } else if (!baseOk && headOk) {
        mode = "head";
      } else if (baseOk && !headOk) {
        mode = "base";
      }
      for (const width of config.widths) {
        jobs.push({ route, width, mode });
      }
    }
    log(`Capturing ${jobs.length} snapshot(s); ${skipped.length} skipped (${skipped.slice(0, 5).map((s) => s.route).join(", ")}${skipped.length > 5 ? ", …" : ""})`);

    const snapshots = new Map();
    const captureStart = Date.now();
    await pool(jobs, config.concurrency, async (job) => {
      const snapshot = await captureSnapshot({
        ...job, config, browser, network, baseUrl, headUrl, outDir, baseImgCache: snapshots,
      });
    });
    const allSnapshots = [...snapshots.values()];
    log(`Captured in ${((Date.now() - captureStart) / 1000).toFixed(1)}s`);

    // Group identical changes across snapshots ("the same change on 15 pages").
    const groupMap = new Map();
    let groupSequence = 0;
    for (const snapshot of allSnapshots) {
      for (const region of snapshot.regions) {
        if (!region.key) continue;
        if (!groupMap.has(region.key)) {
          groupSequence += 1;
          groupMap.set(region.key, { id: `g${groupSequence}`, count: 0, snapshots: [] });
        }
        const group = groupMap.get(region.key);
        group.count += 1;
        group.snapshots.push(snapshot.id);
        region.group = group.id;
        region.id = `${snapshot.id}-r${snapshot.regions.indexOf(region) + 1}`;
      }
    }
    const groups = [...groupMap.values()]
      .filter((group) => group.count > 1)
      .map((group) => ({ id: group.id, count: group.count, snapshots: [...new Set(group.snapshots)].slice(0, 20) }));

    const checks = runChecks(allSnapshots, config);

    const manifest = {
      schema: SCHEMA_VERSION,
      run: {
        base_sha: options["base-sha"] || "",
        head_sha: options["head-sha"] || "",
        mode: selection.full ? "full" : "auto",
        chrome: chromeVersion,
        playwright_core: require("playwright-core/package.json").version,
        widths: config.widths,
        concurrency: config.concurrency,
        duration_ms: Date.now() - started,
      },
      selection: {
        full: selection.full,
        captured: allSnapshots.map((snapshot) => `${snapshot.route}@${snapshot.width}`),
        skipped,
        notes: selection.notes,
        static_changes: selection.staticChanges.slice(0, 50),
      },
      snapshots: allSnapshots.map((snapshot) => ({
        id: snapshot.id,
        route: snapshot.route,
        width: snapshot.width,
        source: snapshot.source,
        state: snapshot.state,
        thumbnail: snapshot.thumbnail,
        aria_diff: snapshot.aria_diff,
        diff: snapshot.diff
          ? {
            changedPixels: snapshot.diff.changedPixels,
            heightDelta: snapshot.diff.heightDelta,
            alignment: snapshot.diff.alignment,
            truncatedRegions: snapshot.diff.truncatedRegions,
            suppressedRegions: snapshot.diff.suppressedRegions || 0,
          }
          : null,
        base: sideSummary(snapshot.base),
        head: sideSummary(snapshot.head),
        regions: snapshot.regions.map((region) => ({
          id: region.id,
          kind: region.kind,
          baseBox: region.baseBox,
          headBox: region.headBox,
          pixels: region.pixels,
          group: region.group || null,
          composite: region.composite || null,
        })),
      })),
      groups,
      checks,
      summary: {},
    };
    manifest.summary = summarise(manifest);

    fs.writeFileSync(path.join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    const report = renderReport({ manifest, outDir, config });
    fs.writeFileSync(path.join(outDir, "visual-report.html"), report);
    if (process.env.GITHUB_STEP_SUMMARY) {
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, renderJobSummary(manifest));
    }

    const summary = manifest.summary;
    log(`Done in ${((Date.now() - started) / 1000).toFixed(1)}s: ${summary.snapshots} snapshot(s), ${summary.changed} changed, ${summary.new} new, ${summary.removed} removed, ${summary.unstable} unstable; ${summary.blocking} blocking, ${summary.warnings} warning(s)`);
    log(`Report: ${path.join(outDir, "visual-report.html")}`);

    if (options.strict && summary.blocking > 0) return EXIT_STRICT;
    return EXIT_OK;
  } finally {
    await browser.close();
  }
}

async function main() {
  const options = parseCliArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(USAGE);
    return EXIT_OK;
  }
  try {
    return await run(options);
  } catch (error) {
    process.stderr.write(`Visual regression error: ${error.stack || error.message}\n`);
    return EXIT_ERROR;
  }
}

if (require.main === module) {
  main().then((code) => {
    process.exitCode = code;
  });
}

module.exports = { run, parseCliArgs, snapshotId, confirmRegions, overlapRatio };
