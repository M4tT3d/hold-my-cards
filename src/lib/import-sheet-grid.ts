export type FlipMode = "horizontal" | "vertical" | "none";

export interface GridCalibration {
  marginTop: number;
  marginBottom: number;
  marginLeft: number;
  marginRight: number;
  gutterX: number;
  gutterY: number;
  padding: number;
  flipMode: FlipMode;
}

export const DEFAULT_GRID_CALIBRATION: GridCalibration = {
  marginTop: 2,
  marginBottom: 2,
  marginLeft: 2,
  marginRight: 2,
  gutterX: 1.5,
  gutterY: 1.5,
  padding: 0.5,
  flipMode: "horizontal",
};

export interface SlotRect {
  slotIndex: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SlotPctRect {
  slotIndex: number;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

export function computeSlotPctRects(cal: GridCalibration): SlotPctRect[] {
  const usableW = Math.max(
    10,
    100 - cal.marginLeft - cal.marginRight - cal.gutterX * 2,
  );
  const usableH = Math.max(
    10,
    100 - cal.marginTop - cal.marginBottom - cal.gutterY * 2,
  );
  const cellW = usableW / 3;
  const cellH = usableH / 3;

  const rects: SlotPctRect[] = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const rawLeft =
        cal.marginLeft + col * (cellW + cal.gutterX) - cal.padding;
      const rawTop = cal.marginTop + row * (cellH + cal.gutterY) - cal.padding;
      const rawRight =
        cal.marginLeft + col * (cellW + cal.gutterX) + cellW + cal.padding;
      const rawBottom =
        cal.marginTop + row * (cellH + cal.gutterY) + cellH + cal.padding;

      const leftPct = Math.max(0, rawLeft);
      const topPct = Math.max(0, rawTop);
      const rightPct = Math.min(100, rawRight);
      const bottomPct = Math.min(100, rawBottom);

      rects.push({
        slotIndex: row * 3 + col,
        leftPct,
        topPct,
        widthPct: Math.max(1, rightPct - leftPct),
        heightPct: Math.max(1, bottomPct - topPct),
      });
    }
  }
  return rects;
}

export function computeSlotRects(
  imgWidth: number,
  imgHeight: number,
  cal: GridCalibration,
): SlotRect[] {
  return computeSlotPctRects(cal).map((r) => {
    const left = Math.max(0, Math.floor((r.leftPct / 100) * imgWidth));
    const top = Math.max(0, Math.floor((r.topPct / 100) * imgHeight));
    const right = Math.min(
      imgWidth,
      Math.ceil(((r.leftPct + r.widthPct) / 100) * imgWidth),
    );
    const bottom = Math.min(
      imgHeight,
      Math.ceil(((r.topPct + r.heightPct) / 100) * imgHeight),
    );
    return {
      slotIndex: r.slotIndex,
      left,
      top,
      width: Math.max(1, right - left),
      height: Math.max(1, bottom - top),
    };
  });
}

export function mapBackSlotIndex(
  frontIndex: number,
  flipMode: FlipMode,
): number {
  const row = Math.floor(frontIndex / 3);
  const col = frontIndex % 3;
  if (flipMode === "horizontal") {
    return row * 3 + (2 - col);
  }
  if (flipMode === "vertical") {
    return (2 - row) * 3 + col;
  }
  return frontIndex;
}

export interface PairedImportSheet {
  filename: string;
  front: File;
  back: File | null;
}

export interface ImportSheetFolderSummary {
  pages: PairedImportSheet[];
  pairedCount: number;
  frontOnlyFilenames: string[];
  orphanBackFilenames: string[];
}

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|tiff?|bmp)$/i;

export function pairImportSheetFiles(
  fileList: Iterable<File>,
): ImportSheetFolderSummary {
  const fronts = new Map<string, File>();
  const backs = new Map<string, File>();

  for (const file of fileList) {
    const rel = (file.webkitRelativePath || file.name).replace(/\\/g, "/");
    const parts = rel.split("/").filter(Boolean);
    if (parts.length < 2) continue;

    const filename = parts[parts.length - 1];
    if (!IMAGE_EXT_RE.test(filename)) continue;

    const folder = parts[parts.length - 2].toLowerCase();
    if (folder === "front") {
      fronts.set(filename, file);
    } else if (folder === "back") {
      backs.set(filename, file);
    }
  }

  const sortedFrontNames = Array.from(fronts.keys()).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );

  const pages: PairedImportSheet[] = [];
  const frontOnlyFilenames: string[] = [];
  let pairedCount = 0;

  for (const filename of sortedFrontNames) {
    const front = fronts.get(filename)!;
    const back = backs.get(filename) ?? null;
    if (back) {
      pairedCount++;
      backs.delete(filename);
    } else {
      frontOnlyFilenames.push(filename);
    }
    pages.push({ filename, front, back });
  }

  const orphanBackFilenames = Array.from(backs.keys()).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );

  return {
    pages,
    pairedCount,
    frontOnlyFilenames,
    orphanBackFilenames,
  };
}
