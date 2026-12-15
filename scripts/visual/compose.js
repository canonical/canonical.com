"use strict";

/**
 * Image composition for the report and the future judging step.
 *
 * Crops are laid out and labelled by Chrome itself, so no image-resizing
 * library is needed: the images are embedded as data URIs in a small HTML
 * document and screenshotted element-wise. Side-by-side layout is used when
 * both panels fit within report.side_by_side_max_width; otherwise the panels
 * stack. Tall crops are trimmed to report.region_max_height.
 *
 * See .github/VISUAL-REGRESSION.md.
 */

const png = require("./png.js");

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[character]));
}

function dataUri(image) {
  return `data:image/png;base64,${png.encode(image).toString("base64")}`;
}

/** Side-by-side when every panel fits the configured width. */
function chooseLayout(widths, config) {
  const max = config.report.side_by_side_max_width;
  return widths.length > 1 && widths.every((width) => width > 0 && width <= max)
    ? "side-by-side"
    : "stacked";
}

async function renderElement(browser, { html, width, type = "png", quality }) {
  const page = await browser.newPage({
    viewport: { width: Math.max(200, Math.ceil(width)), height: 600 },
    deviceScaleFactor: 1,
  });
  try {
    await page.setContent(
      `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0">${html}</body></html>`,
      { waitUntil: "load" },
    );
    const element = await page.$("#composite");
    if (!element) throw new Error("compose: the #composite element is missing");
    return await element.screenshot({ type, quality, animations: "disabled", caret: "hide" });
  } finally {
    await page.close();
  }
}

function panel(label, image, note) {
  return `<figure style="margin:0;display:flex;flex-direction:column;gap:4px">
    <figcaption style="font:600 12px/1.3 system-ui,sans-serif;color:#333">${escapeHtml(label)}${note ? ` <span style="font-weight:400;color:#777">${escapeHtml(note)}</span>` : ""}</figcaption>
    <img src="${dataUri(image)}" style="display:block;border:1px solid #ddd;background:#fff">
  </figure>`;
}

/**
 * Side-by-side (or stacked) comparison of one changed region.
 *
 * @param {object} options
 * @param {object} [options.baseImage] Base crop.
 * @param {object} [options.headImage] PR crop.
 * @param {object} [options.diffImage] PR crop with changes highlighted.
 * @param {string} [options.caption]
 * @returns {{buffer: Buffer, layout: string}}
 */
async function composeRegionImage(browser, { baseImage, headImage, diffImage, caption, config }) {
  const maxHeight = config.report.region_max_height;
  const panels = [];
  const add = (label, image) => {
    if (!image || image.height === 0) return;
    const capped = png.capHeight(image, maxHeight);
    panels.push({ label, image: capped.image, note: capped.truncated ? "(trimmed)" : "" });
  };
  add("Base", baseImage);
  add("PR", headImage);
  add("PR, changes highlighted", diffImage);

  const layout = chooseLayout(panels.map((entry) => entry.image.width), config);
  const html = `<div id="composite" style="display:inline-block;padding:12px;background:#f7f7f7">
    ${caption ? `<div style="font:600 13px/1.5 system-ui,sans-serif;color:#111;margin-bottom:8px">${escapeHtml(caption)}</div>` : ""}
    <div style="display:flex;flex-direction:${layout === "side-by-side" ? "row" : "column"};gap:12px;align-items:flex-start">
      ${panels.map((entry) => panel(entry.label, entry.image, entry.note)).join("")}
    </div>
  </div>`;

  const inner = layout === "side-by-side"
    ? panels.reduce((sum, entry) => sum + entry.image.width, 0) + 12 * Math.max(0, panels.length - 1)
    : Math.max(...panels.map((entry) => entry.image.width));
  const width = inner + 24 + 2;

  return { buffer: await renderElement(browser, { html, width }), layout };
}

/**
 * Full-page thumbnails of the base and PR, scaled down for the report.
 * JPEG keeps the report small.
 */
async function composeThumbnail(browser, { baseImage, headImage, caption, config }) {
  const width = config.report.thumbnail_width;
  const scaled = (image) => `<img src="${dataUri(image)}" style="display:block;width:${width}px;height:auto;border:1px solid #ddd;background:#fff">`;
  const html = `<div id="composite" style="display:inline-block;padding:10px;background:#fff;font:12px/1.5 system-ui,sans-serif;color:#333">
    ${caption ? `<div style="font-weight:600;margin-bottom:8px">${escapeHtml(caption)}</div>` : ""}
    <div style="display:flex;flex-direction:column;gap:6px">
      <div style="font-weight:600">Base</div>${scaled(baseImage)}
      <div style="font-weight:600">PR</div>${scaled(headImage)}
    </div>
  </div>`;
  return renderElement(browser, { html, width: width + 22, type: "jpeg", quality: 78 });
}

module.exports = { composeRegionImage, composeThumbnail, chooseLayout, dataUri };
