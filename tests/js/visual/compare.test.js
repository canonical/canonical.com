/** @jest-environment node */

const { PNG } = require("pngjs");
const { DEFAULTS, deepMerge } = require("../../../scripts/visual/config.js");
const { diffImages } = require("../../../scripts/visual/compare.js");
const png = require("../../../scripts/visual/png.js");

const config = () => deepMerge(DEFAULTS, {});
const GREY = [204, 204, 204, 255];
const ORANGE = [255, 136, 0, 255];
const RED = [204, 0, 0, 255];
const GREEN = [0, 153, 0, 255];

/** Screenshot buffer where paint(y) describes row y. */
function buffer(width, height, paint) {
  const image = new PNG({ width, height });
  for (let y = 0; y < height; y += 1) {
    const [r, g, b, a] = paint(y);
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      image.data[index] = r;
      image.data[index + 1] = g;
      image.data[index + 2] = b;
      image.data[index + 3] = a;
    }
  }
  return PNG.sync.write(image);
}

describe("diffImages", () => {
  it("reports identical buffers as unchanged", () => {
    const shot = buffer(64, 200, () => GREY);
    const diff = diffImages(shot, Buffer.from(shot), config());
    expect(diff.identical).toBe(true);
    expect(diff.regions).toEqual([]);
    expect(diff.changedPixels).toBe(0);
  });

  it("finds an inserted block at the right position", () => {
    const base = buffer(64, 300, () => GREY);
    const head = buffer(64, 340, (y) => (y >= 200 && y < 240 ? ORANGE : GREY));
    const diff = diffImages(base, head, config());
    expect(diff.identical).toBe(false);
    expect(diff.heightDelta).toBe(40);
    expect(diff.alignment).toBe("exact");
    expect(diff.regions).toHaveLength(1);
    const region = diff.regions[0];
    expect(region.kind).toBe("inserted");
    // y=200 with 24px padding, clamped at the top of the block.
    expect(region.headBox.y).toBeGreaterThanOrEqual(176);
    expect(region.headBox.y).toBeLessThanOrEqual(200);
    expect(region.headBox.h).toBeGreaterThanOrEqual(40);
  });

  it("pairs a replaced block into one modified region", () => {
    const base = buffer(64, 100, (y) => (y < 50 ? RED : GREY));
    const head = buffer(64, 100, (y) => (y < 50 ? GREEN : GREY));
    const diff = diffImages(base, head, config());
    expect(diff.regions).toHaveLength(1);
    expect(diff.regions[0].kind).toBe("modified");
    expect(diff.changedPixels).toBeGreaterThan(50 * 64 * 0.9);
  });

  it("drops changes smaller than min_region_pixels", () => {
    // Rows differ from each other (like text), so the change is a modified
    // block rather than a synthetic full-row insertion.
    const base = buffer(64, 100, (y) => (y % 2 ? GREY : RED));
    const headPng = PNG.sync.read(Buffer.from(base));
    for (let dy = 0; dy < 3; dy += 1) {
      for (let dx = 0; dx < 3; dx += 1) {
        const index = ((10 + dy) * 64 + (10 + dx)) * 4;
        headPng.data[index] = 0;
        headPng.data[index + 1] = 0;
        headPng.data[index + 2] = 0;
      }
    }
    const diff = diffImages(base, PNG.sync.write(headPng), config());
    expect(diff.regions).toEqual([]);
    expect(diff.droppedSmall).toBeGreaterThanOrEqual(1);
  });

  it("falls back to a top-aligned comparison when too much changed", () => {
    const base = buffer(64, 300, (y) => [y % 256, (y * 3) % 256, (y * 7) % 256, 255]);
    const head = buffer(64, 300, (y) => [(y * 11) % 256, (y * 13) % 256, (y * 17) % 256, 255]);
    const diff = diffImages(base, head, config());
    expect(diff.alignment).toBe("fallback");
    expect(diff.regions.length).toBeGreaterThanOrEqual(1);
  });

  it("reports a changed document width as one region", () => {
    const base = buffer(64, 200, () => GREY);
    const head = buffer(128, 200, () => GREY);
    const diff = diffImages(base, head, config());
    expect(diff.alignment).toBe("width-changed");
    expect(diff.regions).toHaveLength(1);
    expect(diff.regions[0].headBox.w).toBe(128);
    expect(diff.regions[0].baseBox.w).toBe(64);
  });

  it("drops phantom background bands but keeps the real shift", () => {
    // Identical content, shifted down by 50px of blank space: the change is
    // the 50px insertion at the top, not the blank band at the bottom.
    const BLACK = [0, 0, 0, 255];
    const base = buffer(64, 1024, (y) => (y < 10 ? BLACK : y < 200 ? GREY : [255, 255, 255, 255]));
    const head = buffer(64, 1024, (y) => (y < 50 ? [255, 255, 255, 255] : y < 60 ? BLACK : y < 250 ? GREY : [255, 255, 255, 255]));
    const diff = diffImages(base, head, config());
    const kinds = diff.regions.map((region) => region.kind);
    expect(kinds).toContain("inserted");
    expect(kinds).not.toContain("removed");
  });
});
