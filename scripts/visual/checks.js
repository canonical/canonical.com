"use strict";

/**
 * Hard checks. These compare the PR against its base, so only regressions are
 * reported: an error page that already exists on main is not blamed on the PR.
 *
 * Blocking checks (an error status, but never a required check):
 *   http_error     the route errors on the PR but not on the base
 *   failed_asset   a CSS/JS/image/font from the site fails to load (new)
 *   uncaught_error a new uncaught JavaScript exception
 *   blank          the page is nearly uniform on the PR but not on the base
 *   route_removed  a fixed route answers on the base but not on the PR
 *
 * Warnings and information are listed in the report but never fail the run.
 *
 * See .github/VISUAL-REGRESSION.md.
 */

/** Strip URLs, positions and numbers so reworded errors still match. */
function normaliseMessage(message) {
  return String(message)
    .replace(/https?:\/\/[^\s"')]+/g, "URL")
    .replace(/:\d+:\d+/g, ":L:C")
    .replace(/\b\d+\b/g, "N")
    .trim();
}

function newEntries(baseList, headList, identity) {
  const seen = new Set((baseList || []).map(identity));
  return (headList || []).filter((entry) => !seen.has(identity(entry)));
}

function runChecks(snapshots, config) {
  const checks = [];
  const add = (snapshot, type, severity, detail) =>
    checks.push({ snapshot: snapshot || "", type, severity, detail: String(detail).slice(0, 400) });

  for (const snapshot of snapshots) {
    const { base, head } = snapshot;
    const id = snapshot.id;

    if (head && base) {
      const headBad = head.httpStatus === 0 || head.httpStatus >= 400;
      const baseOk = base.httpStatus >= 200 && base.httpStatus < 400;
      if (headBad && baseOk) {
        add(id, "http_error", "blocking", `HTTP ${head.httpStatus || "connection error"} on the PR, ${base.httpStatus} on the base`);
      } else if (headBad && !baseOk) {
        add(id, "http_error", "info", `HTTP ${head.httpStatus || "connection error"} on both sides (pre-existing)`);
      }
    }

    if (snapshot.state === "removed") {
      add(
        id,
        "route_removed",
        snapshot.source === "fixed" ? "blocking" : "info",
        `${snapshot.route} responds on the base but not on the PR`,
      );
    }

    const headBlank = head && head.blank && head.blank.share >= 0.98;
    const baseBlank = base && base.blank && base.blank.share >= 0.98;
    if (headBlank && !baseBlank) {
      add(id, "blank", "blocking", `Nearly uniform page: ${Math.round(head.blank.share * 100)}% of pixels are ${head.blank.colour}`);
    }

    if (head) {
      const baseFailures = new Set([
        ...((base && base.failedRequests) || []).map((entry) => entry.url),
        ...((base && base.httpErrors) || []).map((entry) => entry.url),
      ]);
      const failures = [
        ...head.failedRequests.map((entry) => entry.url),
        ...head.httpErrors.map((entry) => entry.url),
      ];
      for (const url of [...new Set(failures)].filter((url) => !baseFailures.has(url)).slice(0, 10)) {
        add(id, "failed_asset", "blocking", `Failed to load ${url}`);
      }

      const baseConsole = new Set(((base && base.consoleErrors) || []).map(normaliseMessage));
      for (const message of head.consoleErrors) {
        if (!baseConsole.has(normaliseMessage(message))) {
          add(id, "new_console_error", "warning", message);
        }
      }

      const basePageErrors = new Set(((base && base.pageErrors) || []).map(normaliseMessage));
      for (const message of head.pageErrors) {
        if (!basePageErrors.has(normaliseMessage(message))) {
          add(id, "uncaught_error", "blocking", message);
        }
      }

      if (head.overflowX.value && !(base && base.overflowX.value)) {
        const elements = head.overflowX.elements.length ? `: ${head.overflowX.elements.join(", ")}` : "";
        add(id, "overflow_x", "warning", `Horizontal overflow at ${snapshot.width}px${elements}`);
      }

      if (head.height > config.checks.max_page_height) {
        add(id, "page_height_high", "warning", `Page is ${head.height}px tall`);
      }
      if (!head.stable) {
        add(id, "unstable", "warning", "The page did not settle between screenshots; changes here may be animation");
      }
      if (head.cookieBannerVisible) {
        add(id, "cookie_banner", "warning", "The cookie banner was visible during the capture");
      }

      const baseBlocked = new Set((base && base.blockedHosts) || []);
      for (const host of head.blockedHosts) {
        if (!baseBlocked.has(host)) {
          add(id, "blocked_host", "info", `Third-party host blocked from the capture: ${host}`);
        }
      }
    }

    if (snapshot.state === "flaky") {
      add(id, "flaky_diff", "info", "A difference appeared in the first pass but not when re-captured; not reported");
    }
    if (snapshot.diff && snapshot.diff.truncatedRegions > 0) {
      add(id, "regions_truncated", "info", `${snapshot.diff.truncatedRegions} small region(s) beyond max_regions_per_snapshot were not reported`);
    }
  }

  return checks;
}

module.exports = { runChecks, normaliseMessage };
