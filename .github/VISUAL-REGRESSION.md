# Visual regression

Playwright-based visual comparison of pull requests against their base
commit. It replaces the Percy workflow's manual baseline review with a
per-PR comparison: the base and the PR are built and served side by side in
one CI job, screenshotted with the runner's Chrome, and compared pixel by
pixel. Differences are grouped into regions, rendered into a report that
opens in the browser, and summarised in a sticky PR comment and a commit
status.

**Status:** this build is **advisory**. It runs alongside Percy, never blocks
a merge, and Percy is untouched. A judging agent (Copilot) will be connected
later to decide whether each change matches the PR's intent; the current
version reports changes for a human to look at, and the approval label can be
used to accept them. See [Copilot judging](#copilot-judging) for where that
plugs in.

## How it works

```
PR opened/updated (not drafts)
  gate    → should this PR run, and is a full capture needed?
  capture → checkout merge commit; base is HEAD^1 in a git worktree
            install deps (shared when lockfiles match), build both, serve
            base on :8002 and PR on :8003
            select routes → compare rendered HTML → screenshot (Chrome)
            → compare pixels → confirm changes → hard checks
            → visual-report.html + manifest.json + composites + screenshots
  report  → (workflow_run, trusted) validate manifest, decide, sticky
            comment + "visual-regression" commit status
  approve → "visual-changes-approved" label records a manual approval
```

The two sides are captured in the same job with the same browser, so there
is no stored baseline and nothing to refresh. Percy's `pull_request_target`
checkout of untrusted fork code (with a write token) is gone: PR code only
runs in the capture workflow, which has no secrets and a read-only token.

## Workflows

| Workflow | Trigger | Purpose |
|---|---|---|
| `.github/workflows/visual-regression.yaml` | `pull_request` (opened, synchronize, reopened, ready_for_review) and manual dispatch | Build, serve, capture, compare, produce artifacts |
| `.github/workflows/visual-regression-report.yaml` | `workflow_run` on the capture workflow | Publish the comment and the commit status (trusted, never runs PR code) |
| `.github/workflows/visual-regression-approve.yaml` | `pull_request_target` on the `visual-changes-approved` label | Record a manual approval (checks the sender has write access; no checkout of PR code) |

**Draft PRs are skipped** (the gate reports `not-ready`), and the capture runs
again when the PR is marked ready for review.

**Bot PRs** (Dependabot/Renovate) are **skipped for now**. The support for
running on them is implemented: set the repository variable
`RUN_VISUAL_ON_BOTS=true` to enable it. Skipping was chosen for the rollout
because the tool is new, and dependency bumps are exactly the PRs where
percy-style coverage was previously missing — enable it once the tooling has
proven stable.

`run-visual` and `visual-full` labels must be created in the repository
settings before they can be used (the gate only checks for their presence).

**Labels**

- `run-visual` — force a capture for this PR even if no watched path changed.
- `visual-full` — capture every route, skipping the HTML pre-filter.
- `visual-changes-approved` — approve the current commit's visual changes
  (requires write access; ignored otherwise). A new push removes the label.

**Repository variables**

- `VISUAL_REQUIRE_APPROVAL` — `true` makes visual changes fail the
  `visual-regression` status until approved. Default (unset) is advisory.
- `RUN_VISUAL_ON_BOTS` — `true` runs on bot PRs (see above).

## Which routes are captured

1. The fixed routes in `test-links.yaml` (shared with the a11y and
   performance workflows, which ignore the extra `visual` key).
2. Routes derived from changed templates, following the templatefinder
   rules: `templates/a/b.html` and `a/b/index.html` (`.md` too) map to
   `/a/b`, and any path segment starting with `_` is a partial — its
   including pages are captured instead, following include chains.
3. Routes listed in the PR body as `Visual routes: /one, /two` (max 10).

To keep runs fast, each candidate route's **rendered HTML is compared first**
(nonces, CSRF tokens and the server port are normalised away). When the HTML
is identical and every CSS/JS file is loaded through `versioned_static`
(content-hashed URLs), the route cannot render differently and is skipped.
Routes are still captured when:

- the always-captured homepage canary (`always_capture`) is involved;
- a changed `static/` file is referenced without a version hash — its pages
  are captured;
- a changed file matches `force_full_capture_paths` in
  `visual-regression.yaml` (Python views, `requirements.txt`, static JSON,
  lockfiles, the tooling itself…) — every route is captured;
- the PR carries the `visual-full` label, or a manual dispatch asked for it.

## Keeping captures stable

Two captures of the same page must be identical. The capture code:

- drives the runner's Chrome via `playwright-core` (`channel: chrome`),
  with `--force-color-profile=srgb` and `--font-render-hinting=none`;
- fixes the clock (`stabilise.fixed_time`), seeds `Math.random`, sets
  `prefers-reduced-motion`, pins the timezone/locale and sets the
  `_cookies_accepted` cookie instead of clicking the banner;
- makes lazy images load, scrolls the full page, waits for fonts, images and
  network quiet, then screenshots repeatedly until two consecutive shots are
  byte-identical (or marks the snapshot unstable);
- loads every external host through a shared cache so base and PR see
  byte-identical assets, stubs live content (the homepage news feed) from
  `tests/visual/fixtures/`, and serves everything else (tag managers,
  analytics, embeds) as an empty 200;
- masks the areas listed under `pages.*.mask` or a route's `visual.mask`
  (the homepage masks latest news, Lottie icons and canvas animations).

If a page never settles or a difference cannot be reproduced on a second
capture, it is reported as unstable/flaky, not as a change.

## Comparison and checks

Rows of pixels are hashed and aligned like a text diff, so an inserted
section reads as "N px inserted at y" instead of "everything below changed".
Anti-aliasing-only differences are discarded. Changed pixels are grouped
into 16px grid cells, padded and merged into regions, and identical changes
across pages (navigations, footers) are collapsed into one group.

Hard checks compare the PR against the base, so only regressions surface:

- **blocking**: error status on a route that works on the base; a resource
  that fails to load (images, CSS, JS); a new uncaught JavaScript exception;
  a blank page; a fixed route removed.
- **warnings**: new console errors, new horizontal overflow at 375px,
  pages taller than `checks.max_page_height`, unstable captures, a visible
  cookie banner.
- **info**: blocked third-party hosts, truncated region lists, flaky
  differences.

Blocking checks fail the `visual-regression` status (the status is not a
required check, so nothing is blocked).

## Results

Each capture run uploads (retention: 14 days):

- `visual-report.html` — single-file report, opens in the browser
  (uploaded with `archive: false`); stand-in for the Percy dashboard;
- `visual-results` — `manifest.json` plus the region composites
  (`composites/`), used by the reporting workflow and future judging;
- `visual-snapshots` — full-resolution screenshots of changed pages only;
- `visual-gate.json` — the gate decision ("skipped" vs "run"), so the
  reporting workflow can tell them apart.

The trusted reporting workflow then:

- validates the manifest (`scripts/visual/manifest.js`) and treats every
  value as untrusted text;
- updates one sticky PR comment (marked `<!-- visual-regression -->`);
- sets the `visual-regression` commit status on the PR head commit;
- removes the `visual-changes-approved` label when a new push makes the
  recorded approval stale.

## Approving

Add the `visual-changes-approved` label (write access required). The approve
workflow records the approved commit in the sticky comment and sets the
status to success. Approving only counts for that commit: a new push removes
the label and reports "changes (advisory)" again. With
`VISUAL_REQUIRE_APPROVAL=true`, unapproved changes set the status to
failure — the mode intended for production once the judging agent exists.

## Configuration

`visual-regression.yaml` (root) overrides the defaults in
`scripts/visual/config.js`. The ones most likely to need tuning:

| Key | Default | Purpose |
|---|---|---|
| `widths` | `[375, 1280]` | Capture widths |
| `concurrency` | `4` | Parallel captures |
| `always_capture` | `["/"]` | Canary routes captured even when the HTML matches |
| `network.allow_hosts` | ubuntu.com assets, Cloudinary, jsDelivr | Hosts fetched (once) for rendering |
| `network.stubs` | homepage news JSON | Live data replaced by fixtures |
| `stabilise.*` | see config | Clock, seed, settle times, mask defaults |
| `force_full_capture_paths` | views, lockfiles, static JSON… | Any match forces a full capture |
| `diff.*` | see config | Pixel threshold, region size/padding, confirm pass |
| `checks.max_page_height` | 16000 | Warn above this height |
| `pages.<route>.mask` | – | Extra mask selectors for one route |

Per-route options can also live in `test-links.yaml`:

```yaml
links:
  - name: Homepage
    url: https://canonical.com/
    visual:
      mask: ['[data-js="latest-news"]', "canvas"]
```

## Running it locally

Against two local servers (for example `dotrun` on :8002 and a second
checkout on :8003):

```bash
yarn visual --base http://localhost:8002 --pr http://localhost:8003 \
  --base-dir . --head-dir ../canonical.com-base \
  --out visual-output --changed-files changed.txt
```

Useful flags: `--full` (skip the HTML pre-filter), `--strict` (exit 1 when
blocking checks fail), `--concurrency N`, `--pr-body-file`.
`--self-test N` compares a server with itself N times and fails if anything
differs — the check that the stabilisation works (`--base` and `--pr` should
point at the same server).

Tests:

```bash
yarn jest tests/js/visual        # unit tests (alignment, regions, decide…)
yarn test-visual-integration     # end-to-end against fixture sites (uses Chrome)
```

`yarn test-visual-integration` serves `tests/visual/site-base` and
`tests/visual/site-pr` with known differences (an inserted block, a colour
change, a missing image, mobile overflow, an identical page) and asserts the
manifest, checks, report and composites.

## Copilot judging

The discovery, capture and report steps are deliberately separated from
judgement. A judging step slots into
`.github/workflows/visual-regression-report.yaml` between "Decide" and
"Render the PR comment": it gets `manifest.json`, the region composites and
the PR's intent (title, body, commits, changed files from the API), and
writes `judgement.json`; `scripts/visual/decide.js` then downgrades regions
the model judges `expected` (or `noise`) above a confidence threshold so
they no longer need approval. Nothing else changes.

## Differences from Percy

- No external service, no tokens and no dashboard; results are PR comments,
  a commit status and artifacts.
- No baseline to maintain: base and PR are captured together, so renderer
  differences cannot leak into the comparison.
- Fork PRs no longer run untrusted code with a write token.
- The cover set is dynamic: pages from changed templates are captured even
  when they are not in `test-links.yaml`.
- Percy still runs in parallel for as long as it is configured; nothing in
  this tooling reads or writes Percy's configuration.

## Troubleshooting

- **The capture check is missing on a PR.** The gate skipped it (no watched
  path changed, or the PR is a draft). Add `run-visual` to force a run.
- **"rendered HTML is identical" everywhere.** Expected for template-only
  changes outside the captured routes; `visual-full` forces everything.
- **A page is reported unstable.** Something on it animates or loads late.
  Add a `mask` for the region (route config) or settle options.
- **A whole page shows as changed after a dependency bump.** That is the
  point of the tool; check the report.
- **The report is empty.** The comparison found no differences; the
  workflow summary and comment say so.
