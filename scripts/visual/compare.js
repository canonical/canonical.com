"use strict";

/**
 * Pixel comparison between a base screenshot and a PR screenshot.
 *
 * 1. Identical buffers are unchanged (no decoding needed).
 * 2. Rows of pixels are hashed and aligned with a Myers diff (the `diff`
 *    package), so an inserted section becomes "N px inserted at y=900"
 *    instead of "everything below changed". Matched rows are then compared
 *    byte for byte, and anti-aliasing-only differences are discarded by
 *    pixelmatch (includeAA: false).
 * 3. Changed pixels are grouped into regions of 16px grid cells, padded and
 *    merged, ready for cropping and display.
 *
 * The alignment falls back to a top-aligned comparison when the diff limit is
 * exceeded or when more than fallback_max_changed_ratio of rows changed (for
 * example fractional layout shifts that re-render the whole page).
 *
 * See .github/VISUAL-REGRESSION.md.
 */

const pixelmatch = require("pixelmatch");
const { diffArrays } = require("diff");
const { decode, crop, clampBox, dominantColourShare, bufferEqual } = require("./png.js");

/** Hash every row of pixels, ignoring low colour bits to tolerate rounding. */
function rowSignatures(image) {
  const words = new Uint32Array(
    image.data.buffer,
    image.data.byteOffset,
    Math.floor(image.data.byteLength / 4),
  );
  const signatures = new Array(image.height).fill(0);
  for (let y = 0; y < image.height; y += 1) {
    let hash = 2166136261;
    const rowStart = y * image.width;
    for (let x = 0; x < image.width; x += 2) {
      // Little-endian RGBA word; mask keeps the high nibbles of r/g/b.
      const word = words[rowStart + x] & 0xf0f0f000;
      hash = Math.imul(hash ^ word, 16777619);
    }
    signatures[y] = hash >>> 0;
  }
  return signatures;
}

/** Byte-compare one row from each image (both are full width). */
function rowsEqual(a, yA, b, yB) {
  const strideA = a.width * 4;
  const strideB = b.width * 4;
  return Buffer.compare(
    a.data.subarray(yA * strideA, (yA + 1) * strideA),
    b.data.subarray(yB * strideB, (yB + 1) * strideB),
  ) === 0;
}

/**
 * Align rows of two same-width images.
 *
 * @returns {Array<{type, baseY, headY, height}>|null} null when the diff is
 *   too large for the configured edit limit.
 */
function alignBlocks(base, head, maxEditLength) {
  const baseSigs = rowSignatures(base);
  const headSigs = rowSignatures(head);
  const parts = diffArrays(baseSigs, headSigs, { maxEditLength });
  if (!parts) return null;

  const blocks = [];
  let baseY = 0;
  let headY = 0;

  for (const part of parts) {
    if (part.removed) {
      if (part.count > 0) blocks.push({ type: "removed", baseY, headY, height: part.count });
      baseY += part.count;
    } else if (part.added) {
      if (part.count > 0) blocks.push({ type: "inserted", baseY, headY, height: part.count });
      headY += part.count;
    } else {
      let runStart = 0;
      let runType = null;
      for (let i = 0; i <= part.count; i += 1) {
        const type = i < part.count
          ? (rowsEqual(base, baseY + i, head, headY + i) ? "same" : "modified")
          : null;
        if (type !== runType) {
          if (runType && i > runStart) {
            blocks.push({
              type: runType,
              baseY: baseY + runStart,
              headY: headY + runStart,
              height: i - runStart,
            });
          }
          runStart = i;
          runType = type;
        }
      }
      baseY += part.count;
      headY += part.count;
    }
  }

  // Merge modified blocks separated by at most 2 identical rows, then drop
  // the identical blocks.
  const compacted = [];
  let pendingSame = null;
  for (const block of blocks) {
    if (block.type === "same" && block.height <= 2) {
      pendingSame = pendingSame
        ? { ...pendingSame, height: pendingSame.height + block.height }
        : { ...block };
      continue;
    }
    const last = compacted[compacted.length - 1];
    if (last && last.type === "modified" && block.type === "modified") {
      last.height += (pendingSame ? pendingSame.height : 0) + block.height;
    } else {
      if (pendingSame) compacted.push(pendingSame);
      compacted.push({ ...block });
    }
    pendingSame = null;
  }
  if (pendingSame) compacted.push(pendingSame);

  // A removal directly followed (or preceded) by an insertion is a rewrite:
  // pair the overlapping rows into one "modified" block, so a changed block
  // reads as a colour/content change rather than "removed + added".
  const paired = [];
  for (let i = 0; i < compacted.length; i += 1) {
    const current = compacted[i];
    const next = compacted[i + 1];
    const isRewrite = next
      && ((current.type === "removed" && next.type === "inserted")
        || (current.type === "inserted" && next.type === "removed"));
    if (!isRewrite) {
      paired.push(current);
      continue;
    }
    const removed = current.type === "removed" ? current : next;
    const inserted = current.type === "inserted" ? current : next;
    const overlap = Math.min(removed.height, inserted.height);
    paired.push({ type: "modified", baseY: removed.baseY, headY: inserted.headY, height: overlap });
    if (removed.height > overlap) {
      paired.push({
        type: "removed",
        baseY: removed.baseY + overlap,
        headY: inserted.headY + inserted.height,
        height: removed.height - overlap,
      });
    }
    if (inserted.height > overlap) {
      paired.push({
        type: "inserted",
        baseY: removed.baseY + removed.height,
        headY: inserted.headY + overlap,
        height: inserted.height - overlap,
      });
    }
    i += 1;
  }

  // Pairing can leave contiguous modified blocks (for example three changed
  // rows that the diff described as remove/add/remove/add/...): join them so
  // each change is measured as one block.
  const merged = [];
  for (const block of paired) {
    const last = merged[merged.length - 1];
    if (
      last
      && last.type === "modified"
      && block.type === "modified"
      && last.baseY + last.height === block.baseY
      && last.headY + last.height === block.headY
    ) {
      last.height += block.height;
      continue;
    }
    merged.push(block);
  }

  return merged.filter((block) => block.type !== "same");
}

/** Top-aligned comparison, used when row alignment is not possible. */
function fallbackBlocks(base, head) {
  const common = Math.min(base.height, head.height);
  const blocks = [];
  if (common > 0) blocks.push({ type: "modified", baseY: 0, headY: 0, height: common });
  if (head.height > common) {
    blocks.push({ type: "inserted", baseY: common, headY: common, height: head.height - common });
  }
  if (base.height > common) {
    blocks.push({ type: "removed", baseY: common, headY: common, height: base.height - common });
  }
  return blocks;
}

/** Run pixelmatch with a mask-only output (transparent except differences). */
function maskBetween(baseImage, headImage, config) {
  // Sizes only differ when the document width changed (horizontal overflow);
  // callers handle that case themselves before getting here.
  if (baseImage.width !== headImage.width || baseImage.height !== headImage.height) {
    return {
      count: 0,
      mask: { width: headImage.width, height: headImage.height, data: Buffer.alloc(headImage.width * headImage.height * 4) },
    };
  }
  const mask = {
    width: baseImage.width,
    height: baseImage.height,
    data: Buffer.alloc(baseImage.width * baseImage.height * 4),
  };
  const count = pixelmatch(baseImage.data, headImage.data, mask.data, baseImage.width, baseImage.height, {
    threshold: config.diff.pixel_threshold,
    includeAA: false,
    diffMask: true,
  });
  return { count, mask };
}

/** Counted differences are drawn in the diff colour; AA pixels in yellow. */
function isChangedPixel(mask, index) {
  return mask.data[index] === 255 && mask.data[index + 1] === 0 && mask.data[index + 2] === 0 && mask.data[index + 3] > 0;
}

function countChanged(mask) {
  let total = 0;
  for (let i = 0; i < mask.data.length; i += 4) {
    if (isChangedPixel(mask, i)) total += 1;
  }
  return total;
}

/**
 * True when a row-alignment region is an artefact: both sides show the same
 * uniform colour (typically blank background above or below content). The
 * row diff sees a height change, but there is nothing to see.
 */
function isPhantomRegion(baseImage, headImage, baseBox, headBox) {
  const baseCrop = crop(baseImage, baseBox);
  const headCrop = crop(headImage, headBox);
  // Only the bottom edge produces these: a screenshot is never shorter than
  // the viewport, so content that shrinks below the viewport height leaves a
  // bottom band that differs in height but not in colour.
  const atBottom = baseBox.y + baseBox.h >= baseImage.height - 2
    || headBox.y + headBox.h >= headImage.height - 2;
  if (!atBottom) return false;
  if (baseCrop.height === 0 || headCrop.height === 0) {
    const present = baseCrop.height > 0 ? baseCrop : headCrop;
    return dominantColourShare(present).share >= 0.98;
  }
  const baseColour = dominantColourShare(baseCrop);
  const headColour = dominantColourShare(headCrop);
  return baseColour.share >= 0.98
    && headColour.share >= 0.98
    && baseColour.colour === headColour.colour;
}

/**
 * Group changed pixels into regions.
 *
 * @returns {{regions: Array<{box, pixels}>, dropped: number}}
 */
function regionsFromMask(mask, config) {
  const cellSize = config.diff.cell_size;
  const cellsX = Math.max(1, Math.ceil(mask.width / cellSize));
  const cellsY = Math.max(1, Math.ceil(mask.height / cellSize));
  const counts = new Int32Array(cellsX * cellsY);

  for (let y = 0; y < mask.height; y += 1) {
    const cellY = Math.floor(y / cellSize);
    for (let x = 0; x < mask.width; x += 1) {
      if (isChangedPixel(mask, (y * mask.width + x) * 4)) {
        counts[cellY * cellsX + Math.floor(x / cellSize)] += 1;
      }
    }
  }

  const isMarked = (cx, cy) => {
    if (cx < 0 || cy < 0 || cx >= cellsX || cy >= cellsY) return false;
    return counts[cy * cellsX + cx] >= config.diff.min_cell_pixels;
  };

  // Dilate by one cell so nearby clusters join before labelling.
  const active = new Uint8Array(cellsX * cellsY);
  for (let cy = 0; cy < cellsY; cy += 1) {
    for (let cx = 0; cx < cellsX; cx += 1) {
      if (isMarked(cx, cy)) {
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx >= 0 && ny >= 0 && nx < cellsX && ny < cellsY) active[ny * cellsX + nx] = 1;
          }
        }
      }
    }
  }

  // Flood-fill components over active cells.
  const visited = new Uint8Array(cellsX * cellsY);
  const regions = [];
  let dropped = 0;
  for (let start = 0; start < active.length; start += 1) {
    if (!active[start] || visited[start]) continue;
    const queue = [start];
    visited[start] = 1;
    let minX = cellsX;
    let minY = cellsY;
    let maxX = 0;
    let maxY = 0;
    let pixels = 0;
    while (queue.length) {
      const cell = queue.pop();
      const cx = cell % cellsX;
      const cy = Math.floor(cell / cellsX);
      minX = Math.min(minX, cx);
      minY = Math.min(minY, cy);
      maxX = Math.max(maxX, cx);
      maxY = Math.max(maxY, cy);
      pixels += counts[cell];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= cellsX || ny >= cellsY) continue;
        const next = ny * cellsX + nx;
        if (active[next] && !visited[next]) {
          visited[next] = 1;
          queue.push(next);
        }
      }
    }
    if (pixels < config.diff.min_region_pixels) {
      dropped += 1;
      continue;
    }
    const pad = config.diff.region_padding;
    const x = Math.max(0, minX * cellSize - pad);
    const y = Math.max(0, minY * cellSize - pad);
    const right = Math.min(mask.width, (maxX + 1) * cellSize + pad);
    const bottom = Math.min(mask.height, (maxY + 1) * cellSize + pad);
    regions.push({ box: { x, y, w: right - x, h: bottom - y }, pixels });
  }

  // Merge regions closer than merge_region_gap, then sort for reading order.
  regions.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  const merged = [];
  for (const region of regions) {
    const last = merged[merged.length - 1];
    if (
      last
      && region.box.y <= last.box.y + last.box.h + config.diff.merge_region_gap
      && region.box.x < last.box.x + last.box.w + config.diff.merge_region_gap
      && last.box.x < region.box.x + region.box.w + config.diff.merge_region_gap
    ) {
      const right = Math.max(last.box.x + last.box.w, region.box.x + region.box.w);
      const bottom = Math.max(last.box.y + last.box.h, region.box.y + region.box.h);
      last.box.w = right - last.box.x;
      last.box.h = bottom - last.box.y;
      last.pixels += region.pixels;
      continue;
    }
    merged.push(region);
  }
  return { regions: merged, dropped };
}

/**
 * Compare two full-page screenshots.
 *
 * @param {Buffer} baseBuffer
 * @param {Buffer} headBuffer
 * @param {object} config Parsed config (uses config.diff).
 * @returns {object} {identical, changedPixels, heightDelta, alignment,
 *   regions, truncatedRegions, droppedSmall}
 */
function diffImages(baseBuffer, headBuffer, config) {
  const empty = {
    identical: true,
    changedPixels: 0,
    heightDelta: 0,
    alignment: "exact",
    regions: [],
    truncatedRegions: 0,
    droppedSmall: 0,
  };
  if (bufferEqual(baseBuffer, headBuffer)) return empty;

  const base = decode(baseBuffer);
  const head = decode(headBuffer);
  const heightDelta = head.height - base.height;

  // A changed document width (horizontal overflow appearing or disappearing)
  // cannot be compared row by row; report the whole page as one region.
  if (base.width !== head.width) {
    return {
      identical: false,
      changedPixels: Math.abs(head.width - base.width) * Math.max(base.height, head.height),
      heightDelta,
      alignment: "width-changed",
      regions: [{
        kind: "modified",
        baseBox: { x: 0, y: 0, w: base.width, h: base.height },
        headBox: { x: 0, y: 0, w: head.width, h: head.height },
        pixels: Math.abs(head.width - base.width) * Math.max(base.height, head.height),
      }],
      truncatedRegions: 0,
      droppedSmall: 0,
    };
  }

  let alignment = "exact";
  let blocks = alignBlocks(base, head, config.diff.max_edit_length);

  const changedRows = blocks
    ? blocks.filter((b) => b.type !== "inserted").reduce((sum, b) => sum + b.height, 0)
    : base.height;
  const changedRatio = base.height === 0 ? 0 : changedRows / base.height;

  if (!blocks || changedRatio > (config.diff.fallback_max_changed_ratio ?? 0.4)) {
    alignment = blocks ? "fallback" : "fallback-too-large";
    blocks = fallbackBlocks(base, head);
  }

  const regions = [];
  let changedPixels = 0;
  let droppedSmall = 0;

  for (const block of blocks) {
    if (block.type === "modified") {
      const baseCrop = crop(base, { x: 0, y: block.baseY, w: base.width, h: block.height });
      const headCrop = crop(head, { x: 0, y: block.headY, w: head.width, h: block.height });
      if (baseCrop.height === 0 || headCrop.height === 0) continue;
      const { count, mask } = maskBetween(baseCrop, headCrop, config);
      changedPixels += count;
      if (count === 0) continue;
      const found = regionsFromMask(mask, config);
      droppedSmall += found.dropped;
      for (const region of found.regions) {
        regions.push({
          kind: "modified",
          baseBox: { ...region.box, y: block.baseY + region.box.y },
          headBox: { ...region.box, y: block.headY + region.box.y },
          pixels: region.pixels,
        });
      }
    } else if (block.type === "inserted") {
      // The base panel shows the area around the insertion point for context.
      const headBox = { x: 0, y: block.headY, w: head.width, h: block.height };
      const baseBox = clampBox(base, {
        x: 0,
        y: Math.max(0, Math.min(block.baseY, base.height - 1)),
        w: base.width,
        h: block.height,
      }) || { x: 0, y: 0, w: 0, h: 0 };
      if (isPhantomRegion(base, head, baseBox, headBox)) continue;
      regions.push({
        kind: "inserted",
        baseBox,
        headBox: clampBox(head, headBox) || { x: 0, y: 0, w: 0, h: 0 },
        pixels: block.height * head.width,
      });
      changedPixels += block.height * head.width;
    } else if (block.type === "removed") {
      const baseBox = { x: 0, y: block.baseY, w: base.width, h: block.height };
      const headBox = clampBox(head, {
        x: 0,
        y: Math.max(0, Math.min(block.headY, head.height - 1)),
        w: head.width,
        h: block.height,
      }) || { x: 0, y: 0, w: 0, h: 0 };
      if (isPhantomRegion(base, head, baseBox, headBox)) continue;
      regions.push({
        kind: "removed",
        baseBox: clampBox(base, baseBox) || { x: 0, y: 0, w: 0, h: 0 },
        headBox,
        pixels: block.height * base.width,
      });
      changedPixels += block.height * base.width;
    }
  }

  // Cap the number of regions per snapshot; the largest survive.
  let truncatedRegions = 0;
  if (regions.length > config.diff.max_regions_per_snapshot) {
    const sorted = [...regions].sort((a, b) => b.pixels - a.pixels);
    const kept = new Set(sorted.slice(0, config.diff.max_regions_per_snapshot));
    truncatedRegions = regions.length - kept.size;
    const remaining = regions.filter((region) => kept.has(region));
    regions.length = 0;
    regions.push(...remaining);
  }
  regions.sort((a, b) => a.headBox.y - b.headBox.y || a.headBox.x - b.headBox.x);

  return {
    identical: false,
    changedPixels,
    heightDelta,
    alignment,
    regions,
    truncatedRegions,
    droppedSmall,
  };
}

module.exports = {
  diffImages,
  alignBlocks,
  regionsFromMask,
  rowSignatures,
  maskBetween,
  fallbackBlocks,
};
