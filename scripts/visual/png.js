"use strict";

/**
 * Pixel helpers for the visual regression tooling.
 *
 * All images are PNG buffers decoded into { width, height, data } where data
 * is an RGBA Buffer, one byte per channel. Helpers here are deliberately
 * dependency-light (pngjs only) so they can be unit-tested without a browser.
 *
 * See .github/VISUAL-REGRESSION.md.
 */

const crypto = require("crypto");
const { PNG } = require("pngjs");

/** Decode a PNG buffer into { width, height, data }. */
function decode(buffer) {
  const png = PNG.sync.read(Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer));
  return { width: png.width, height: png.height, data: png.data };
}

/** Encode { width, height, data } into a PNG buffer. */
function encode(image) {
  const png = new PNG({ width: image.width, height: image.height });
  png.data = Buffer.from(image.data);
  return PNG.sync.write(png);
}

/** SHA-256 of a buffer, hex encoded. */
function hash(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

/** True when two buffers are byte-identical. */
function bufferEqual(a, b) {
  return Buffer.compare(a, b) === 0;
}

/** Clamp a box to the image bounds, returning null when empty. */
function clampBox(image, box) {
  if (!box) return null;
  const x = Math.max(0, Math.min(box.x | 0, image.width));
  const y = Math.max(0, Math.min(box.y | 0, image.height));
  const w = Math.min(box.w | 0, image.width - x);
  const h = Math.min(box.h | 0, image.height - y);
  if (w <= 0 || h <= 0) return null;
  return { x, y, w, h };
}

/** Copy a rectangle out of an image. Returns an image of exactly that size. */
function crop(image, box) {
  const clamped = clampBox(image, box);
  if (!clamped) return { width: 0, height: 0, data: Buffer.alloc(0) };
  const { x, y, w, h } = clamped;
  const out = Buffer.alloc(w * h * 4);
  for (let row = 0; row < h; row += 1) {
    const from = ((y + row) * image.width + x) * 4;
    const to = row * w * 4;
    image.data.copy(out, to, from, from + w * 4);
  }
  return { width: w, height: h, data: out };
}

/** Keep the first `maxHeight` rows, reporting whether rows were dropped. */
function capHeight(image, maxHeight) {
  if (image.height <= maxHeight) return { image, truncated: false };
  return {
    image: crop(image, { x: 0, y: 0, w: image.width, h: maxHeight }),
    truncated: true,
  };
}

/**
 * Blend a magenta highlight over every pixel flagged in `mask`.
 * The mask has the same dimensions as `image`; any pixel with a non-zero
 * alpha channel is treated as changed.
 */
function highlight(image, mask, colour = [255, 0, 255]) {
  const out = Buffer.from(image.data);
  const [cr, cg, cb] = colour;
  for (let i = 0; i < out.length; i += 4) {
    if (mask.data[i + 3] === 0) continue;
    out[i] = Math.round((out[i] * 0.4 + cr * 0.6));
    out[i + 1] = Math.round((out[i + 1] * 0.4 + cg * 0.6));
    out[i + 2] = Math.round((out[i + 2] * 0.4 + cb * 0.6));
  }
  return { width: image.width, height: image.height, data: out };
}

/**
 * The share of pixels occupied by the most common quantised colour.
 * Used to detect blank pages: a nearly uniform image means the page failed
 * to render.
 *
 * @returns {{share: number, colour: string}}
 */
function dominantColourShare(image) {
  const counts = new Map();
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let best = 0;
  let bestKey = 0;
  for (const [key, count] of counts) {
    if (count > best) {
      best = count;
      bestKey = key;
    }
  }
  const total = image.width * image.height;
  const r = ((bestKey >> 8) & 0xf) << 4;
  const g = ((bestKey >> 4) & 0xf) << 4;
  const b = (bestKey & 0xf) << 4;
  return { share: total === 0 ? 1 : best / total, colour: `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}` };
}

module.exports = {
  decode,
  encode,
  hash,
  bufferEqual,
  clampBox,
  crop,
  capHeight,
  highlight,
  dominantColourShare,
};
