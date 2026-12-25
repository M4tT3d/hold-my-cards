import { IconCrop, IconRotateClockwise } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";

interface CropBox {
  x: number; // % 0..100
  y: number; // % 0..100
  w: number; // % 10..100
  h: number; // % 10..100
}

type DragMode = "move" | "nw" | "ne" | "sw" | "se";

const DEFAULT_CROP: CropBox = { x: 5, y: 5, w: 90, h: 90 };
const MIN_PCT = 10;

export function ImageCropDialog({
  open,
  imageSrc,
  title,
  fileName = "cropped.webp",
  onClose,
  onCrop,
}: {
  open: boolean;
  imageSrc: string | null;
  title: string;
  fileName?: string;
  onClose: () => void;
  onCrop: (file: File) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [crop, setCrop] = useState<CropBox>(DEFAULT_CROP);
  const [applying, setApplying] = useState(false);

  const dragStateRef = useRef<{
    mode: DragMode;
    startX: number;
    startY: number;
    startBox: CropBox;
  } | null>(null);

  useEffect(() => {
    if (open) setCrop(DEFAULT_CROP);
  }, [open, imageSrc]);

  function startDrag(mode: DragMode, e: React.PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStateRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      startBox: crop,
    };
  }

  function handlePointerMove(e: React.PointerEvent) {
    const drag = dragStateRef.current;
    const el = containerRef.current;
    if (!drag || !el) return;

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dxPct = ((e.clientX - drag.startX) / rect.width) * 100;
    const dyPct = ((e.clientY - drag.startY) / rect.height) * 100;
    const b = drag.startBox;

    if (drag.mode === "move") {
      const nextX = Math.max(0, Math.min(100 - b.w, b.x + dxPct));
      const nextY = Math.max(0, Math.min(100 - b.h, b.y + dyPct));
      setCrop({ ...b, x: nextX, y: nextY });
      return;
    }

    let left = b.x;
    let top = b.y;
    let right = b.x + b.w;
    let bottom = b.y + b.h;

    if (drag.mode === "nw" || drag.mode === "sw") {
      left = Math.max(0, Math.min(right - MIN_PCT, b.x + dxPct));
    }
    if (drag.mode === "ne" || drag.mode === "se") {
      right = Math.min(100, Math.max(left + MIN_PCT, b.x + b.w + dxPct));
    }
    if (drag.mode === "nw" || drag.mode === "ne") {
      top = Math.max(0, Math.min(bottom - MIN_PCT, b.y + dyPct));
    }
    if (drag.mode === "sw" || drag.mode === "se") {
      bottom = Math.min(100, Math.max(top + MIN_PCT, b.y + b.h + dyPct));
    }

    setCrop({
      x: left,
      y: top,
      w: right - left,
      h: bottom - top,
    });
  }

  function stopDrag() {
    dragStateRef.current = null;
  }

  async function applyCrop() {
    const img = imgRef.current;
    if (!img || img.naturalWidth === 0 || img.naturalHeight === 0) return;
    setApplying(true);

    try {
      const sx = Math.round((crop.x / 100) * img.naturalWidth);
      const sy = Math.round((crop.y / 100) * img.naturalHeight);
      const sw = Math.max(1, Math.round((crop.w / 100) * img.naturalWidth));
      const sh = Math.max(1, Math.round((crop.h / 100) * img.naturalHeight));

      const canvas = document.createElement("canvas");
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas 2D context unavailable");

      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/webp", 0.92),
      );
      if (!blob) throw new Error("Failed to encode cropped image");

      onCrop(new File([blob], fileName, { type: "image/webp" }));
      onClose();
    } finally {
      setApplying(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        {imageSrc && (
          <div className="flex justify-center bg-muted/40 border border-border p-2">
            <div
              ref={containerRef}
              onPointerMove={handlePointerMove}
              onPointerUp={stopDrag}
              onPointerCancel={stopDrag}
              className="relative inline-block select-none touch-none"
            >
              <img
                ref={imgRef}
                src={imageSrc}
                alt={title}
                crossOrigin="anonymous"
                draggable={false}
                className="max-h-[65vh] w-auto block"
              />

              <div
                onPointerDown={(e) => startDrag("move", e)}
                style={{
                  left: `${crop.x}%`,
                  top: `${crop.y}%`,
                  width: `${crop.w}%`,
                  height: `${crop.h}%`,
                }}
                className="absolute border-2 border-amber-400 bg-amber-400/10 cursor-move shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
              >
                {(
                  [
                    ["nw", "-left-1.5 -top-1.5 cursor-nwse-resize"],
                    ["ne", "-right-1.5 -top-1.5 cursor-nesw-resize"],
                    ["sw", "-left-1.5 -bottom-1.5 cursor-nesw-resize"],
                    ["se", "-right-1.5 -bottom-1.5 cursor-nwse-resize"],
                  ] as const
                ).map(([handle, posClass]) => (
                  <div
                    key={handle}
                    onPointerDown={(e) => startDrag(handle, e)}
                    className={`absolute size-3 bg-amber-400 border border-black ${posClass}`}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="flex flex-wrap items-center justify-between gap-2 sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setCrop(DEFAULT_CROP)}
          >
            <IconRotateClockwise data-icon="inline-start" />
            Reset
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={applying || !imageSrc}
              onClick={applyCrop}
            >
              <IconCrop data-icon="inline-start" />
              {applying ? "Cropping..." : "Apply Crop"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
