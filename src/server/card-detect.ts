import sharp from "sharp";
import type { SlotRect } from "~/lib/import-sheet-grid";

const WORK_MAX_DIM = 900;
const DEFAULT_CARD_ASPECT = 86 / 59; // height / width of a standard Yu-Gi-Oh! card

function medianOfSorted(arr: number[]): number {
  if (arr.length === 0) return 0;
  return arr[Math.floor(arr.length / 2)];
}

/**
 * Estimates the scanner/sleeve background RGB color from the outer 2% border
 * of the page, which is always outside the 9 card pockets.
 */
function estimateBackgroundRgb(
  data: Buffer,
  width: number,
  height: number,
  channels: number,
): [number, number, number] {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const stepX = Math.max(1, Math.floor(width / 80));
  const stepY = Math.max(1, Math.floor(height / 80));
  const borderX = Math.max(2, Math.floor(width * 0.015));
  const borderY = Math.max(2, Math.floor(height * 0.015));

  for (let y = 0; y < height; y += stepY) {
    for (let x = 0; x < width; x += stepX) {
      if (
        x < borderX ||
        x >= width - borderX ||
        y < borderY ||
        y >= height - borderY
      ) {
        const idx = (y * width + x) * channels;
        rs.push(data[idx]);
        gs.push(data[idx + 1]);
        bs.push(data[idx + 2]);
      }
    }
  }

  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  return [medianOfSorted(rs), medianOfSorted(gs), medianOfSorted(bs)];
}

/**
 * Finds the longest contiguous run of `true` values in a 1D boolean mask,
 * bridging small gaps (up to `maxGap` pixels) caused by uniform card borders.
 */
function findLongestSpan(
  mask: boolean[],
  maxGap: number,
): { start: number; end: number } | null {
  let bestStart = -1;
  let bestEnd = -1;
  let curStart = -1;
  let gap = 0;

  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) {
      if (curStart === -1) curStart = i;
      gap = 0;
      const len = i - curStart;
      if (len > bestEnd - bestStart) {
        bestStart = curStart;
        bestEnd = i;
      }
    } else if (curStart !== -1) {
      gap++;
      if (gap > maxGap) {
        curStart = -1;
        gap = 0;
      }
    }
  }

  if (bestStart === -1 || bestEnd <= bestStart) return null;
  return { start: bestStart, end: bestEnd };
}

/**
 * Detects the 9 card bounding boxes on a rotated 3x3 binder page using
 * pixel-level background contrast + edge energy inside each coarse pocket cell.
 * Works symmetrically on both front and back scans (even with asymmetric ring-binder margins).
 */
export async function detectPageSlotsWithSharp(
  rotatedPageBuffer: Buffer,
  imgWidth: number,
  imgHeight: number,
  paddingPct = 1.0,
  cardAspectRatio = DEFAULT_CARD_ASPECT,
): Promise<SlotRect[]> {
  const { data, info } = await sharp(rotatedPageBuffer)
    .resize({
      width: WORK_MAX_DIM,
      height: WORK_MAX_DIM,
      fit: "inside",
      withoutEnlargement: true,
    })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const ch = info.channels;
  const [bgR, bgG, bgB] = estimateBackgroundRgb(data, w, h, ch);

  // Build binary foreground+edge map
  const active = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = (y * w + x) * ch;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      const bgDist =
        Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB);

      const rightIdx = idx + ch;
      const downIdx = idx + w * ch;
      const grad =
        Math.abs(r - data[rightIdx]) +
        Math.abs(g - data[rightIdx + 1]) +
        Math.abs(b - data[rightIdx + 2]) +
        Math.abs(r - data[downIdx]) +
        Math.abs(g - data[downIdx + 1]) +
        Math.abs(b - data[downIdx + 2]);

      if (bgDist > 55 || grad > 45) {
        active[y * w + x] = 1;
      }
    }
  }

  const scaleX = imgWidth / w;
  const scaleY = imgHeight / h;
  const extraPadPct = Math.max(0.5, paddingPct + 0.8);

  // 1. Find the overall 3x3 card area first (handles asymmetric left/right ring-binder margins)
  const globalRowCounts = new Int32Array(h);
  const globalColCounts = new Int32Array(w);
  for (let y = 0; y < h; y++) {
    let rc = 0;
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      if (active[rowOff + x]) {
        rc++;
        globalColCounts[x]++;
      }
    }
    globalRowCounts[y] = rc;
  }

  const globalXSpan = findLongestSpan(
    Array.from(globalColCounts, (c) => c >= Math.max(8, Math.floor(h * 0.12))),
    Math.max(8, Math.floor(w * 0.06)),
  );
  const globalYSpan = findLongestSpan(
    Array.from(globalRowCounts, (r) => r >= Math.max(8, Math.floor(w * 0.12))),
    Math.max(8, Math.floor(h * 0.06)),
  );

  const areaLeft =
    globalXSpan && globalXSpan.end - globalXSpan.start >= w * 0.5
      ? globalXSpan.start
      : 0;
  const areaRight =
    globalXSpan && globalXSpan.end - globalXSpan.start >= w * 0.5
      ? globalXSpan.end
      : w;
  const areaTop =
    globalYSpan && globalYSpan.end - globalYSpan.start >= h * 0.5
      ? globalYSpan.start
      : 0;
  const areaBottom =
    globalYSpan && globalYSpan.end - globalYSpan.start >= h * 0.5
      ? globalYSpan.end
      : h;

  const areaW = areaRight - areaLeft;
  const areaH = areaBottom - areaTop;

  const rects: SlotRect[] = [];

  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const slotIndex = row * 3 + col;

      // Search window within the detected 3x3 card area with 3% overlap
      const winLeft = Math.max(
        0,
        Math.floor(areaLeft + (col / 3 - 0.03) * areaW),
      );
      const winRight = Math.min(
        w,
        Math.ceil(areaLeft + ((col + 1) / 3 + 0.03) * areaW),
      );
      const winTop = Math.max(
        0,
        Math.floor(areaTop + (row / 3 - 0.03) * areaH),
      );
      const winBottom = Math.min(
        h,
        Math.ceil(areaTop + ((row + 1) / 3 + 0.03) * areaH),
      );

      const winW = winRight - winLeft;
      const winH = winBottom - winTop;

      const rowCounts = new Int32Array(winH);
      const colCounts = new Int32Array(winW);

      for (let y = winTop; y < winBottom; y++) {
        let rc = 0;
        const rowOff = y * w;
        for (let x = winLeft; x < winRight; x++) {
          if (active[rowOff + x]) {
            rc++;
            colCounts[x - winLeft]++;
          }
        }
        rowCounts[y - winTop] = rc;
      }

      const minColHits = Math.max(4, Math.floor(winH * 0.14));
      const minRowHits = Math.max(4, Math.floor(winW * 0.14));

      const xMask = Array.from(colCounts, (c) => c >= minColHits);
      const yMask = Array.from(rowCounts, (r) => r >= minRowHits);

      const xSpan = findLongestSpan(xMask, Math.max(3, Math.floor(winW * 0.04)));
      const ySpan = findLongestSpan(yMask, Math.max(3, Math.floor(winH * 0.04)));

      let boxLeft: number;
      let boxTop: number;
      let boxRight: number;
      let boxBottom: number;

      if (
        xSpan &&
        ySpan &&
        xSpan.end - xSpan.start >= winW * 0.35 &&
        ySpan.end - ySpan.start >= winH * 0.35
      ) {
        boxLeft = winLeft + xSpan.start;
        boxRight = winLeft + xSpan.end;
        boxTop = winTop + ySpan.start;
        boxBottom = winTop + ySpan.end;

        // Enforce card aspect ratio centered on detected box if one axis clipped
        const detW = boxRight - boxLeft;
        const detH = boxBottom - boxTop;
        const targetW = detH / cardAspectRatio;
        if (detW < targetW * 0.92) {
          const cx = (boxLeft + boxRight) / 2;
          boxLeft = cx - targetW / 2;
          boxRight = cx + targetW / 2;
        }
      } else {
        // Fallback to clean 1/3 cell
        boxLeft = (col / 3) * w;
        boxRight = ((col + 1) / 3) * w;
        boxTop = (row / 3) * h;
        boxBottom = ((row + 1) / 3) * h;
      }

      const padX = ((boxRight - boxLeft) * extraPadPct) / 100;
      const padY = ((boxBottom - boxTop) * extraPadPct) / 100;

      const fullLeft = Math.max(0, Math.floor((boxLeft - padX) * scaleX));
      const fullTop = Math.max(0, Math.floor((boxTop - padY) * scaleY));
      const fullRight = Math.min(
        imgWidth,
        Math.ceil((boxRight + padX) * scaleX),
      );
      const fullBottom = Math.min(
        imgHeight,
        Math.ceil((boxBottom + padY) * scaleY),
      );

      rects.push({
        slotIndex,
        left: fullLeft,
        top: fullTop,
        width: Math.max(1, fullRight - fullLeft),
        height: Math.max(1, fullBottom - fullTop),
      });
    }
  }

  return rects;
}
