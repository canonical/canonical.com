"use strict";

/**
 * Screenshot capture.
 *
 * Drives the runner's installed Google Chrome through playwright-core. Each
 * capture:
 *
 *  - fixes the clock, seeds Math.random and sets the cookie-consent cookie,
 *    so pages render the same on both sides;
 *  - makes lazy images load, scrolls the page to trigger scroll effects and
 *    waits for fonts, images and the network to settle;
 *  - takes full-page screenshots until two consecutive ones match, so
 *    animations settle or the snapshot is marked unstable;
 *  - records the signals the checks compare: HTTP status, console errors,
 *    uncaught exceptions, failed requests, horizontal overflow and whether
 *    the cookie banner is still visible.
 *
 * See .github/VISUAL-REGRESSION.md.
 */

const path = require("path");

/** Deterministic PRNG seeded into every page (mirrors Math.random). */
function randomSeedScript(seed) {
  return `(() => {
    let t = ${seed | 0};
    Math.random = function () {
      t += 0x6D2B79F5;
      let r = Math.imul(t ^ (t >>> 15), t | 1);
      r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  })();`;
}

async function launchBrowser(config) {
  const { chromium } = require("playwright-core");
  const options = { args: config.browser.args || [] };
  const executablePath = process.env.VISUAL_CHROME_PATH || config.browser.executablePath;
  if (executablePath) {
    options.executablePath = executablePath;
  } else {
    options.channel = config.browser.channel;
  }
  return chromium.launch(options);
}

/** Lazily serialised page preparation: eager images + full scroll. */
function prepare(page, stepPx) {
  return page.evaluate(async (step) => {
    for (const image of document.querySelectorAll("img[loading=lazy]")) {
      image.loading = "eager";
    }
    const height = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
    for (let y = 0; y < height; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    window.scrollTo(0, 0);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }, stepPx);
}

/** Wait (bounded) for every image to decode and for fonts to load. */
function settleAssets(page, timeoutMs) {
  return page.evaluate(async (timeout) => {
    const race = (promise) =>
      Promise.race([promise, new Promise((resolve) => setTimeout(resolve, timeout))]);
    await race(
      Promise.all(
        [...document.images].map((image) =>
          image.complete ? image.decode().catch(() => {}) : undefined,
        ),
      ).catch(() => {}),
    );
    if (document.fonts && document.fonts.ready) {
      await race(document.fonts.ready.catch(() => {}));
    }
  }, timeoutMs);
}

function collectMetrics(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const overflowX = {
      value: doc.scrollWidth > window.innerWidth + 1,
      elements: [],
    };
    if (overflowX.value) {
      overflowX.elements = [...document.querySelectorAll("body *")]
        .filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1)
        .slice(0, 5)
        .map((element) => {
          const classes = typeof element.className === "string" && element.className.trim()
            ? `.${element.className.trim().split(/\s+/).slice(0, 2).join(".")}`
            : "";
          return `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""}${classes}`;
        });
    }
    const banner = document.querySelector(".cookie-policy");
    const bannerVisible = Boolean(
      banner
      && banner.getBoundingClientRect().height > 0
      && getComputedStyle(banner).display !== "none"
      && getComputedStyle(banner).visibility !== "hidden",
    );
    return {
      overflowX,
      height: Math.max(doc.scrollHeight, document.body ? document.body.scrollHeight : 0),
      cookieBannerVisible: bannerVisible,
    };
  });
}

function isSelfOrigin(url, origin) {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

/**
 * Capture one page from one server.
 *
 * @returns {object} side record: { png, httpStatus, ...signals }.
 */
async function captureSide({ browser, url, width, config, network, sink, masks }) {
  const origin = new URL(url).origin;
  const record = {
    httpStatus: 0,
    png: null,
    stable: true,
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
    httpErrors: [],
    blockedHosts: [],
    overflowX: { value: false, elements: [] },
    height: 0,
    cookieBannerVisible: false,
    ariaSnapshot: "",
    blank: null,
  };

  const context = await browser.newContext({
    viewport: { width, height: config.viewport_height },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    colorScheme: "light",
    locale: "en-GB",
    timezoneId: "UTC",
    serviceWorkers: "block",
  });

  try {
    await context.addCookies([{
      name: config.stabilise.cookie_name,
      value: config.stabilise.cookie_value,
      url: `${origin}/`,
      path: "/",
    }]).catch(() => {});

    await context.addInitScript({ content: randomSeedScript(config.stabilise.random_seed) });
    await context.route("**/*", network.handlerFor(sink));

    const page = await context.newPage();
    await page.clock.setFixedTime(new Date(config.stabilise.fixed_time));

    page.on("console", (message) => {
      if (message.type() === "error") record.consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => record.pageErrors.push(error.message || String(error)));
    page.on("requestfailed", (request) => {
      if (request.resourceType() === "document") return;
      if (isSelfOrigin(request.url(), origin)) {
        const failure = request.failure();
        record.failedRequests.push({ url: request.url(), error: (failure && failure.errorText) || "failed" });
      }
    });
    page.on("response", (response) => {
      if (response.request().resourceType() === "document") return;
      if (isSelfOrigin(response.url(), origin) && response.status() >= 400) {
        record.httpErrors.push({ url: response.url(), status: response.status() });
      }
    });

    const response = await page.goto(url, { waitUntil: "load", timeout: 60000 });
    record.httpStatus = response ? response.status() : 0;

    await prepare(page, config.stabilise.scroll_step_px);
    await settleAssets(page, config.stabilise.fonts_timeout_ms);
    await network.waitForQuiet({
      quietMs: config.stabilise.network_quiet_ms,
      timeoutMs: config.stabilise.network_timeout_ms,
    });

    const metrics = await collectMetrics(page);
    record.overflowX = metrics.overflowX;
    record.height = metrics.height;
    record.cookieBannerVisible = metrics.cookieBannerVisible;

    // Text description of the page structure; diffed to tell the reviewer
    // (and later the judging agent) what changed, not just where.
    try {
      record.ariaSnapshot = await page.locator("body").ariaSnapshot({ timeout: 5000 });
    } catch {
      record.ariaSnapshot = "";
    }

    const screenshotOptions = {
      fullPage: true,
      animations: "disabled",
      caret: "hide",
      mask: (masks || []).map((selector) => page.locator(selector)),
      maskColor: "#FF00FF",
      stylePath: path.join(__dirname, "freeze.css"),
      timeout: 60000,
    };

    let previous = null;
    let stable = false;
    for (let attempt = 0; attempt < config.stabilise.max_attempts; attempt += 1) {
      const shot = await page.screenshot(screenshotOptions);
      if (previous && Buffer.compare(previous, shot) === 0) {
        record.png = shot;
        stable = true;
        break;
      }
      previous = shot;
      if (attempt < config.stabilise.max_attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, config.stabilise.settle_ms));
      }
    }
    if (!record.png) record.png = previous;
    record.stable = stable;

    if (sink && sink.blocked) record.blockedHosts = [...sink.blocked];
    return record;
  } finally {
    await context.close();
  }
}

/** Capture the same route from the base and the PR, back to back. */
async function capturePair({ browser, baseUrl, headUrl, routePath, width, config, network, masks }) {
  const baseSink = { blocked: new Set() };
  const headSink = { blocked: new Set() };
  const base = await captureSide({
    browser,
    url: `${baseUrl}${routePath}`,
    width,
    config,
    network,
    sink: baseSink,
    masks,
  });
  const head = await captureSide({
    browser,
    url: `${headUrl}${routePath}`,
    width,
    config,
    network,
    sink: headSink,
    masks,
  });
  return { base, head };
}

module.exports = { launchBrowser, capturePair, captureSide, randomSeedScript };
