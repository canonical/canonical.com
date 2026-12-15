"use strict";

/**
 * Build and validate the visual regression manifest.
 *
 * The manifest is written by scripts/visual/run.js (which runs inside the
 * untrusted capture workflow) and is read by the trusted reporting workflow.
 * Everything in it is treated as data: validation is strict, and any path it
 * references must be a plain file name.
 *
 * The validation here is deliberately dependency-free so the reporting
 * workflow can run it from a sparse checkout without installing anything.
 *
 * See .github/VISUAL-REGRESSION.md.
 */

const SCHEMA_VERSION = 1;

const SNAPSHOT_STATES = ["unchanged", "changed", "new", "removed", "unstable", "flaky", "error"];
const SEVERITIES = ["blocking", "warning", "info"];
const REGION_KINDS = ["modified", "inserted", "removed"];
const FILE_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*\.(png|jpg|jpeg)$/;

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isInt(value) {
  return typeof value === "number" && Number.isInteger(value);
}

/** Validate a file reference: relative, no traversal, safe characters. */
function safeFileName(path) {
  if (typeof path !== "string") return false;
  // Only "composites/<name>" or a bare "<name>" is allowed.
  return /^(composites\/)?[a-z0-9][a-z0-9-]*\.(png|jpg|jpeg)$/.test(path);
}

/**
 * Validate a manifest.
 *
 * @returns {{ok: boolean, errors: string[]}}
 */
function validateManifest(manifest) {
  const errors = [];
  const fail = (message) => errors.push(message);

  if (!isObject(manifest)) {
    return { ok: false, errors: ["manifest is not an object"] };
  }
  if (manifest.schema !== SCHEMA_VERSION) {
    fail(`schema must be ${SCHEMA_VERSION}`);
  }
  if (!isObject(manifest.run)) {
    fail("run must be an object");
  } else {
    for (const key of ["base_sha", "head_sha"]) {
      if (typeof manifest.run[key] !== "string") fail(`run.${key} must be a string`);
    }
  }
  if (!Array.isArray(manifest.snapshots)) {
    fail("snapshots must be a list");
  } else {
    manifest.snapshots.forEach((snapshot, index) => {
      const at = `snapshots[${index}]`;
      if (!isObject(snapshot)) return fail(`${at} must be an object`);
      if (typeof snapshot.id !== "string" || !/^[A-Za-z0-9/_-]+$/.test(snapshot.id)) {
        fail(`${at}.id must be a safe identifier`);
      }
      if (typeof snapshot.route !== "string") fail(`${at}.route must be a string`);
      if (!isInt(snapshot.width)) fail(`${at}.width must be an integer`);
      if (!SNAPSHOT_STATES.includes(snapshot.state)) fail(`${at}.state is not a known state`);
      if (!Array.isArray(snapshot.regions)) {
        fail(`${at}.regions must be a list`);
      } else {
        snapshot.regions.forEach((region, regionIndex) => {
          const regionAt = `${at}.regions[${regionIndex}]`;
          if (!isObject(region)) return fail(`${regionAt} must be an object`);
          if (typeof region.id !== "string") fail(`${regionAt}.id must be a string`);
          if (!REGION_KINDS.includes(region.kind)) fail(`${regionAt}.kind is not known`);
          if (region.composite && !safeFileName(region.composite)) {
            fail(`${regionAt}.composite must be a plain file name`);
          }
        });
      }
    });
  }
  if (!Array.isArray(manifest.checks)) {
    fail("checks must be a list");
  } else {
    manifest.checks.forEach((check, index) => {
      const at = `checks[${index}]`;
      if (!isObject(check)) return fail(`${at} must be an object`);
      if (!SEVERITIES.includes(check.severity)) fail(`${at}.severity is not known`);
      if (typeof check.type !== "string" || !/^[a-z0-9_-]+$/.test(check.type)) {
        fail(`${at}.type must be a safe identifier`);
      }
      if (typeof check.detail !== "string") fail(`${at}.detail must be a string`);
    });
  }
  if (!Array.isArray(manifest.groups)) fail("groups must be a list");
  if (!isObject(manifest.summary)) {
    fail("summary must be an object");
  } else {
    for (const key of ["snapshots", "changed", "new", "removed", "blocking", "warnings"]) {
      if (!isInt(manifest.summary[key])) fail(`summary.${key} must be an integer`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/** Recompute the summary counts from the snapshot and check lists. */
function summarise(manifest) {
  const snapshots = manifest.snapshots || [];
  const checks = manifest.checks || [];
  const count = (predicate) => snapshots.filter(predicate).length;
  return {
    snapshots: snapshots.length,
    changed: count((s) => s.state === "changed"),
    new: count((s) => s.state === "new"),
    removed: count((s) => s.state === "removed"),
    unstable: count((s) => s.state === "unstable" || s.state === "flaky"),
    errors: count((s) => s.state === "error"),
    blocking: checks.filter((c) => c.severity === "blocking").length,
    warnings: checks.filter((c) => c.severity === "warning").length,
  };
}

/** Human-readable one-line summary, used as the commit status description. */
function changeSummary(manifest) {
  const summary = summarise(manifest);
  const changed = summary.changed + summary.new + summary.removed;
  if (summary.blocking > 0) {
    return `${summary.blocking} blocking visual problem(s)`;
  }
  if (changed === 0) {
    return `No visual changes (${summary.snapshots} snapshots)`;
  }
  return `${changed} of ${summary.snapshots} snapshots changed`;
}

module.exports = {
  SCHEMA_VERSION,
  SNAPSHOT_STATES,
  validateManifest,
  summarise,
  changeSummary,
  safeFileName,
};
