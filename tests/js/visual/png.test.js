/** @jest-environment node */

const { PNG } = require("pngjs");
const png = require("../../../scripts/visual/png.js");

function makeImage(width, height, paint) {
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
  return image;
}

function buffer(width, height, paint) {
  return PNG.sync.write(makeImage(width, height, paint));
}

const solid = (colour) => () => colour;
const WHITE = [255, 255, 255, 255];
const BLUE = [51, 102, 153, 255];

describe("encode/decode", () => {
  it("round-trips an image", () => {
    const decoded = png.decode(buffer(8, 4, solid(BLUE)));
    expect(decoded.width).toBe(8);
    expect(decoded.height).toBe(4);
    expect([...decoded.data.slice(0, 4)]).toEqual(BLUE);
    const reencoded = png.decode(png.encode(decoded));
    expect(reencoded.data.equals(decoded.data)).toBe(true);
  });
});

describe("crop", () => {
  it("copies a rectangle and clamps to the edges", () => {
    const image = png.decode(buffer(10, 10, solid(BLUE)));
    const cropped = png.crop(image, { x: 2, y: 3, w: 4, h: 5 });
    expect(cropped.width).toBe(4);
    expect(cropped.height).toBe(5);
    expect([...cropped.data.slice(0, 4)]).toEqual(BLUE);

    const clamped = png.crop(image, { x: 8, y: 8, w: 10, h: 10 });
    expect(clamped.width).toBe(2);
    expect(clamped.height).toBe(2);

    expect(png.crop(image, { x: 50, y: 50, w: 5, h: 5 }).height).toBe(0);
  });
});

describe("capHeight", () => {
  it("trims tall images and reports it", () => {
    const image = png.decode(buffer(4, 40, solid(BLUE)));
    const capped = png.capHeight(image, 20);
    expect(capped.truncated).toBe(true);
    expect(capped.image.height).toBe(20);
    const untouched = png.capHeight(image, 100);
    expect(untouched.truncated).toBe(false);
    expect(untouched.image.height).toBe(40);
  });
});

describe("dominantColourShare", () => {
  it("detects uniform images", () => {
    const image = png.decode(buffer(10, 10, solid(WHITE)));
    expect(png.dominantColourShare(image).share).toBe(1);
  });

  it("measures mixed images", () => {
    const image = png.decode(buffer(10, 10, (y) => (y < 5 ? WHITE : BLUE)));
    const { share } = png.dominantColourShare(image);
    expect(share).toBeGreaterThan(0.49);
    expect(share).toBeLessThan(0.51);
  });
});

describe("hash / highlight / bufferEqual", () => {
  it("hashes buffers deterministically", () => {
    const a = buffer(4, 4, solid(BLUE));
    const b = buffer(4, 4, solid(BLUE));
    const c = buffer(4, 4, solid(WHITE));
    expect(png.hash(a)).toBe(png.hash(b));
    expect(png.hash(a)).not.toBe(png.hash(c));
    expect(png.bufferEqual(a, b)).toBe(true);
    expect(png.bufferEqual(a, c)).toBe(false);
  });

  it("highlights masked pixels only", () => {
    const image = png.decode(buffer(2, 2, solid(WHITE)));
    const mask = png.decode(buffer(2, 2, solid([0, 0, 0, 0])));
    mask.data[7] = 255; // second pixel flagged
    const out = png.highlight(image, mask);
    expect(out.data[0]).toBe(255); // first pixel untouched
    expect(out.data[4]).toBe(255);
    expect(out.data[5]).toBe(102); // second pixel blended 60% towards magenta
  });
});
