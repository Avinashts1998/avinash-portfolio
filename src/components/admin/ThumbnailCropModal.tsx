import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  X,
  ZoomIn,
  ZoomOut,
  RotateCw,
  RotateCcw,
  Grid,
  Check,
  Maximize2,
  Minimize2,
  Loader2,
  Crop,
  Move,
} from "lucide-react";

export interface CropPreset {
  id: string;
  label: string;
  ratio: number;
  width: number;
  height: number;
}

export const THUMBNAIL_CROP_PRESETS: CropPreset[] = [
  { id: "3:2", label: "3:2 Card", ratio: 3 / 2, width: 1500, height: 1000 },
  { id: "16:10", label: "16:10 Wide", ratio: 16 / 10, width: 1600, height: 1000 },
  { id: "4:3", label: "4:3 Classic", ratio: 4 / 3, width: 1600, height: 1200 },
  { id: "1:1", label: "1:1 Square", ratio: 1, width: 1200, height: 1200 },
];

interface ThumbnailCropModalProps {
  isOpen: boolean;
  imageSrc: string;
  fileName?: string;
  fileType?: string;
  queueIndex?: number;
  queueTotal?: number;
  tileColor?: string;
  defaultPresetId?: string;
  canSkip?: boolean;
  onCancel: () => void;
  onSkip?: () => void;
  onConfirm: (croppedFile: File) => void | Promise<void>;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

export default function ThumbnailCropModal({
  isOpen,
  imageSrc,
  fileName = "thumbnail.jpg",
  fileType = "image/jpeg",
  queueIndex = 0,
  queueTotal = 1,
  tileColor,
  defaultPresetId,
  canSkip = true,
  onCancel,
  onSkip,
  onConfirm,
}: ThumbnailCropModalProps) {
  const [preset, setPreset] = useState<CropPreset>(
    () => THUMBNAIL_CROP_PRESETS.find((p) => p.id === defaultPresetId) || THUMBNAIL_CROP_PRESETS[0]
  );
  const [fitMode, setFitMode] = useState<"cover" | "contain">("cover");
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [cropBoxSize, setCropBoxSize] = useState<{ w: number; h: number }>({ w: 540, h: 360 });
  const [resolvedSrc, setResolvedSrc] = useState<string>("");
  const [isLoadingImg, setIsLoadingImg] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const stageWrapRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{ pointerX: number; pointerY: number; startX: number; startY: number } | null>(null);

  // Reset crop transform whenever the active image changes
  useEffect(() => {
    if (!isOpen || !imageSrc) return;
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
    setNaturalSize(null);
    setLoadError(null);
    setIsLoadingImg(true);

    let revokedUrl: string | null = null;
    let cancelled = false;

    const loadSafeSource = async () => {
      // Local blob/data URLs can be loaded directly with zero CORS risk
      if (imageSrc.startsWith("blob:") || imageSrc.startsWith("data:")) {
        setResolvedSrc(imageSrc);
        return;
      }

      // For remote URLs (e.g. ImageKit), fetch as blob so canvas export is never tainted
      try {
        const res = await fetch(imageSrc, { mode: "cors" });
        if (!res.ok) throw new Error("Failed to fetch image");
        const blob = await res.blob();
        if (cancelled) return;
        revokedUrl = URL.createObjectURL(blob);
        setResolvedSrc(revokedUrl);
      } catch {
        if (!cancelled) {
          setResolvedSrc(imageSrc);
        }
      }
    };

    void loadSafeSource();

    return () => {
      cancelled = true;
      if (revokedUrl) {
        URL.revokeObjectURL(revokedUrl);
      }
    };
  }, [isOpen, imageSrc]);

  // Compute responsive crop aperture dimensions inside stage wrapper
  const updateCropBoxDimensions = useCallback(() => {
    const wrap = stageWrapRef.current;
    if (!wrap) return;
    const padX = 48;
    const padY = 40;
    const availW = Math.max(220, wrap.clientWidth - padX);
    const availH = Math.max(180, wrap.clientHeight - padY);

    let w = availW;
    let h = w / preset.ratio;
    if (h > availH) {
      h = availH;
      w = h * preset.ratio;
    }
    setCropBoxSize({ w: Math.round(w), h: Math.round(h) });
  }, [preset.ratio]);

  useEffect(() => {
    if (!isOpen) return;
    updateCropBoxDimensions();
    const wrap = stageWrapRef.current;
    if (!wrap || typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateCropBoxDimensions);
      return () => window.removeEventListener("resize", updateCropBoxDimensions);
    }
    const ro = new ResizeObserver(() => updateCropBoxDimensions());
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [isOpen, updateCropBoxDimensions]);

  // Compute effective rotated dimensions & base scale
  const effW = naturalSize ? (rotation % 180 === 0 ? naturalSize.w : naturalSize.h) : 1;
  const effH = naturalSize ? (rotation % 180 === 0 ? naturalSize.h : naturalSize.w) : 1;

  const baseScale = naturalSize
    ? fitMode === "cover"
      ? Math.max(cropBoxSize.w / effW, cropBoxSize.h / effH)
      : Math.min(cropBoxSize.w / effW, cropBoxSize.h / effH)
    : 1;

  const currentScale = baseScale * zoom;

  // Clamp pan offset so cover mode never shows unintended gaps
  const clampOffset = useCallback(
    (nextX: number, nextY: number, targetZoom = zoom, targetFit = fitMode, targetRot = rotation) => {
      if (!naturalSize) return { x: 0, y: 0 };
      const eW = targetRot % 180 === 0 ? naturalSize.w : naturalSize.h;
      const eH = targetRot % 180 === 0 ? naturalSize.h : naturalSize.w;
      const bScale =
        targetFit === "cover"
          ? Math.max(cropBoxSize.w / eW, cropBoxSize.h / eH)
          : Math.min(cropBoxSize.w / eW, cropBoxSize.h / eH);
      const dW = eW * bScale * targetZoom;
      const dH = eH * bScale * targetZoom;

      const maxX =
        targetFit === "cover"
          ? Math.max(0, (dW - cropBoxSize.w) / 2)
          : Math.max(cropBoxSize.w * 0.45, (dW - cropBoxSize.w) / 2);
      const maxY =
        targetFit === "cover"
          ? Math.max(0, (dH - cropBoxSize.h) / 2)
          : Math.max(cropBoxSize.h * 0.45, (dH - cropBoxSize.h) / 2);

      return {
        x: Math.max(-maxX, Math.min(maxX, nextX)),
        y: Math.max(-maxY, Math.min(maxY, nextY)),
      };
    },
    [naturalSize, cropBoxSize.w, cropBoxSize.h, zoom, fitMode, rotation]
  );

  // Re-clamp offset whenever zoom, preset, rotation, or fitMode changes
  useEffect(() => {
    setOffset((prev) => clampOffset(prev.x, prev.y));
  }, [clampOffset]);

  // Pointer drag handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!naturalSize || isExporting) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragStartRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      startX: offset.x,
      startY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.pointerX;
    const dy = e.clientY - dragStartRef.current.pointerY;
    setOffset(clampOffset(dragStartRef.current.startX + dx, dragStartRef.current.startY + dy));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartRef.current) {
      dragStartRef.current = null;
      setIsDragging(false);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!naturalSize) return;
    e.preventDefault();
    const delta = -e.deltaY * 0.0018;
    setZoom((prev) => {
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((prev + delta).toFixed(3))));
      return next;
    });
  };

  const handleReset = () => {
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
  };

  const handleRotate = () => {
    setRotation((prev) => (prev + 90) % 360);
  };

  // Export exact cropped image via offscreen HTML5 Canvas
  const handleApplyCrop = useCallback(async () => {
    const img = imgRef.current;
    if (!img || !naturalSize || isExporting) return;

    setIsExporting(true);
    try {
      const outW = preset.width;
      const outH = preset.height;
      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas context unavailable");

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      const isPng = fileType === "image/png" || fileName.toLowerCase().endsWith(".png");
      const outputMime = isPng ? "image/png" : "image/jpeg";

      // Fill backdrop when exporting JPEG or using Contain/Fit mode with a tile color
      if (!isPng || fitMode === "contain") {
        ctx.fillStyle = tileColor || (isPng ? "rgba(0,0,0,0)" : "#ebebeb");
        if (ctx.fillStyle !== "rgba(0,0,0,0)") {
          ctx.fillRect(0, 0, outW, outH);
        }
      }

      const exportRatio = outW / cropBoxSize.w;
      const drawW = naturalSize.w * currentScale * exportRatio;
      const drawH = naturalSize.h * currentScale * exportRatio;

      ctx.save();
      ctx.translate(outW / 2 + offset.x * exportRatio, outH / 2 + offset.y * exportRatio);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();

      const blob: Blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Could not encode cropped thumbnail"))),
          outputMime,
          outputMime === "image/jpeg" ? 0.92 : undefined
        );
      });

      const baseName = fileName.replace(/\.[^/.]+$/, "") || "thumbnail";
      const ext = isPng ? "png" : "jpg";
      const croppedFile = new File([blob], `${baseName}-cropped-${preset.id.replace(":", "x")}.${ext}`, {
        type: outputMime,
        lastModified: Date.now(),
      });

      await onConfirm(croppedFile);
    } catch (err: any) {
      setLoadError(err?.message || "Failed to crop image. You can skip crop to use the original.");
    } finally {
      setIsExporting(false);
    }
  }, [
    naturalSize,
    isExporting,
    preset.width,
    preset.height,
    preset.id,
    fileType,
    fileName,
    fitMode,
    tileColor,
    cropBoxSize.w,
    currentScale,
    offset.x,
    offset.y,
    rotation,
    onConfirm,
  ]);

  // Keyboard shortcuts: Escape cancels, Enter confirms
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      } else if (e.key === "Enter" && !isExporting && naturalSize) {
        e.preventDefault();
        void handleApplyCrop();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onCancel, isExporting, naturalSize, handleApplyCrop]);

  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Crop thumbnail photo"
      data-lenis-prevent="true"
      className="fixed inset-0 z-[100050] flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isExporting) onCancel();
      }}
    >
      <div className="w-full max-w-[820px] max-h-[92vh] flex flex-col rounded-2xl bg-white dark:bg-[#111114] border border-neutral-200 dark:border-zinc-800 shadow-2xl overflow-hidden">
        {/* Top Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-neutral-200/80 dark:border-zinc-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <Crop size={17} className="text-[var(--blue)] shrink-0" />
              <h3 className="text-base font-hero font-semibold text-neutral-900 dark:text-white tracking-tight truncate">
                Crop Thumbnail Photo
              </h3>
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-neutral-500 dark:text-zinc-400 font-sans">
              <span className="font-mono tabular-nums">
                {preset.width} × {preset.height} px
              </span>
              <span aria-hidden="true">·</span>
              <span>{preset.label}</span>
              {queueTotal > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-neutral-800 dark:text-zinc-200 font-medium">
                    Photo {queueIndex + 1} of {queueTotal}
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={isExporting}
            aria-label="Close cropper"
            className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-500 hover:text-neutral-900 dark:text-zinc-400 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-40 shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Preset & Fit Mode Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-neutral-50/90 dark:bg-zinc-900/70 border-b border-neutral-200/70 dark:border-zinc-800">
          {/* Aspect Ratio Presets */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-neutral-200/70 dark:bg-zinc-800/80">
            {THUMBNAIL_CROP_PRESETS.map((p) => {
              const active = preset.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setPreset(p);
                    setOffset({ x: 0, y: 0 });
                  }}
                  className={`px-2.5 py-1 text-xs font-sans font-medium rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? "bg-white dark:bg-zinc-950 text-neutral-900 dark:text-white shadow-xs"
                      : "text-neutral-600 dark:text-zinc-400 hover:text-neutral-900 dark:hover:text-white"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {/* Fit Mode + Quick Transform Actions */}
          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-neutral-200/70 dark:bg-zinc-800/80">
              <button
                type="button"
                onClick={() => {
                  setFitMode("cover");
                  setZoom(1);
                  setOffset({ x: 0, y: 0 });
                }}
                className={`px-2.5 py-1 text-xs font-sans font-medium rounded-md transition-all flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                  fitMode === "cover"
                    ? "bg-white dark:bg-zinc-950 text-neutral-900 dark:text-white shadow-xs"
                    : "text-neutral-600 dark:text-zinc-400 hover:text-neutral-900 dark:hover:text-white"
                }`}
                title="Fill the entire thumbnail frame edge-to-edge"
              >
                <Maximize2 size={12} />
                <span>Fill</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFitMode("contain");
                  setZoom(1);
                  setOffset({ x: 0, y: 0 });
                }}
                className={`px-2.5 py-1 text-xs font-sans font-medium rounded-md transition-all flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                  fitMode === "contain"
                    ? "bg-white dark:bg-zinc-950 text-neutral-900 dark:text-white shadow-xs"
                    : "text-neutral-600 dark:text-zinc-400 hover:text-neutral-900 dark:hover:text-white"
                }`}
                title="Fit entire photo inside frame with background color"
              >
                <Minimize2 size={12} />
                <span>Fit</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleRotate}
              title="Rotate 90° clockwise"
              className="h-8 px-2.5 rounded-lg border border-neutral-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1 text-xs font-medium cursor-pointer"
            >
              <RotateCw size={13} />
              <span className="hidden sm:inline">Rotate</span>
            </button>

            <button
              type="button"
              onClick={() => setShowGrid((g) => !g)}
              title="Toggle rule-of-thirds grid"
              className={`h-8 w-8 rounded-lg border transition-colors flex items-center justify-center cursor-pointer ${
                showGrid
                  ? "border-[var(--blue)]/40 bg-[var(--blue)]/10 text-[var(--blue)]"
                  : "border-neutral-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-neutral-500 dark:text-zinc-400"
              }`}
            >
              <Grid size={14} />
            </button>

            <button
              type="button"
              onClick={handleReset}
              title="Reset zoom and position"
              className="h-8 w-8 rounded-lg border border-neutral-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-neutral-600 dark:text-zinc-300 hover:bg-neutral-100 dark:hover:bg-zinc-800 transition-colors flex items-center justify-center cursor-pointer"
            >
              <RotateCcw size={13} />
            </button>
          </div>
        </div>

        {/* Interactive Crop Stage */}
        <div
          ref={stageWrapRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          className={`relative w-full h-[340px] sm:h-[420px] bg-[#0c0c0f] overflow-hidden select-none touch-none flex items-center justify-center ${
            isDragging ? "cursor-grabbing" : "cursor-grab"
          }`}
        >
          {/* Loading indicator */}
          {isLoadingImg && !loadError && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 text-zinc-400">
              <Loader2 size={22} className="animate-spin text-white" />
              <span className="text-xs font-sans">Loading photo…</span>
            </div>
          )}

          {/* Error fallback */}
          {loadError && (
            <div className="relative z-30 max-w-sm mx-auto p-4 rounded-xl bg-red-500/15 border border-red-500/30 text-red-200 text-xs text-center font-sans">
              {loadError}
            </div>
          )}

          {/* Background Layer (shows dimmed overflow outside crop aperture) */}
          {resolvedSrc && (
            <div
              className="absolute inset-0 flex items-center justify-center pointer-events-none"
              style={{ opacity: isLoadingImg ? 0 : 0.34 }}
            >
              <img
                src={resolvedSrc}
                alt=""
                aria-hidden="true"
                crossOrigin="anonymous"
                draggable={false}
                style={{
                  width: naturalSize ? `${naturalSize.w * currentScale}px` : "auto",
                  height: naturalSize ? `${naturalSize.h * currentScale}px` : "auto",
                  maxWidth: "none",
                  maxHeight: "none",
                  transform: `translate3d(${offset.x}px, ${offset.y}px, 0) rotate(${rotation}deg)`,
                }}
              />
            </div>
          )}

          {/* Illuminated Exact-Ratio Crop Aperture */}
          <div
            style={{
              width: `${cropBoxSize.w}px`,
              height: `${cropBoxSize.h}px`,
              backgroundColor: fitMode === "contain" ? tileColor || "#18181b" : "#111114",
              boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.56)",
            }}
            className="relative z-10 overflow-hidden rounded-xl ring-2 ring-white/95 pointer-events-none"
          >
            {resolvedSrc && (
              <img
                ref={imgRef}
                src={resolvedSrc}
                alt="Thumbnail crop preview"
                crossOrigin="anonymous"
                draggable={false}
                onLoad={(e) => {
                  const target = e.currentTarget;
                  setNaturalSize({
                    w: target.naturalWidth || 1,
                    h: target.naturalHeight || 1,
                  });
                  setIsLoadingImg(false);
                }}
                onError={() => {
                  setIsLoadingImg(false);
                  setLoadError("Unable to load this photo for cropping. Click Use Original to keep the original.");
                }}
                style={{
                  position: "absolute",
                  left: "50%",
                  top: "50%",
                  width: naturalSize ? `${naturalSize.w * currentScale}px` : "auto",
                  height: naturalSize ? `${naturalSize.h * currentScale}px` : "auto",
                  maxWidth: "none",
                  maxHeight: "none",
                  opacity: isLoadingImg ? 0 : 1,
                  transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px)) rotate(${rotation}deg)`,
                }}
              />
            )}

            {/* Rule-of-Thirds Composition Grid */}
            {showGrid && !isLoadingImg && (
              <div className="absolute inset-0 pointer-events-none z-20">
                <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/30" />
                <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/30" />
                <div className="absolute top-1/3 left-0 right-0 h-px bg-white/30" />
                <div className="absolute top-2/3 left-0 right-0 h-px bg-white/30" />
              </div>
            )}

            {/* Precision Corner Brackets */}
            <span className="absolute top-2 left-2 w-4 h-4 border-t-2 border-l-2 border-white rounded-tl-[3px] z-20" />
            <span className="absolute top-2 right-2 w-4 h-4 border-t-2 border-r-2 border-white rounded-tr-[3px] z-20" />
            <span className="absolute bottom-2 left-2 w-4 h-4 border-b-2 border-l-2 border-white rounded-bl-[3px] z-20" />
            <span className="absolute bottom-2 right-2 w-4 h-4 border-b-2 border-r-2 border-white rounded-br-[3px] z-20" />
          </div>

          {/* Subtle Drag Instruction */}
          {!isLoadingImg && !loadError && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 text-[11px] font-sans text-white/80 bg-black/55 backdrop-blur-md px-3 py-1 rounded-full pointer-events-none">
              <Move size={11} />
              <span>Drag to position · Scroll to zoom</span>
            </div>
          )}
        </div>

        {/* Zoom Slider & Action Footer */}
        <div className="px-5 py-4 bg-white dark:bg-[#111114] border-t border-neutral-200/80 dark:border-zinc-800 space-y-4">
          {/* Zoom Slider Row */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Number((z - 0.15).toFixed(2))))}
              aria-label="Zoom out"
              className="w-8 h-8 rounded-lg border border-neutral-200 dark:border-zinc-700 flex items-center justify-center text-neutral-600 dark:text-zinc-300 hover:bg-neutral-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            >
              <ZoomOut size={14} />
            </button>

            <input
              type="range"
              aria-label="Zoom level"
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={0.01}
              value={zoom}
              onChange={(e) => setZoom(parseFloat(e.target.value))}
              className="flex-1 h-1.5 accent-[var(--blue)] cursor-pointer"
            />

            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Number((z + 0.15).toFixed(2))))}
              aria-label="Zoom in"
              className="w-8 h-8 rounded-lg border border-neutral-200 dark:border-zinc-700 flex items-center justify-center text-neutral-600 dark:text-zinc-300 hover:bg-neutral-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            >
              <ZoomIn size={14} />
            </button>

            <span className="w-12 text-right text-xs font-mono tabular-nums text-neutral-600 dark:text-zinc-300 shrink-0">
              {zoom.toFixed(2)}×
            </span>
          </div>

          {/* Bottom Buttons */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="text-xs text-neutral-500 dark:text-zinc-400 font-sans hidden sm:block">
              Consistent <span className="font-mono text-neutral-800 dark:text-zinc-200">{preset.id}</span> crop across portfolio cards
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onCancel}
                disabled={isExporting}
                className="px-4 py-2 rounded-lg text-xs font-sans font-medium text-neutral-600 dark:text-zinc-300 hover:bg-neutral-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                Cancel
              </button>

              {canSkip && onSkip && (
                <button
                  type="button"
                  onClick={onSkip}
                  disabled={isExporting}
                  className="px-4 py-2 rounded-lg text-xs font-sans font-medium border border-neutral-200 dark:border-zinc-700 text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  Use Original
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleApplyCrop()}
                disabled={isExporting || isLoadingImg || Boolean(loadError)}
                className="px-4 py-2 rounded-lg text-xs font-sans font-semibold bg-[var(--blue)] hover:bg-[var(--blue-hover)] text-white transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 shadow-xs"
              >
                {isExporting ? (
                  <>
                    <Loader2 size={13} className="animate-spin" />
                    <span>Cropping…</span>
                  </>
                ) : (
                  <>
                    <Check size={14} strokeWidth={2.5} />
                    <span>{queueTotal > 1 && queueIndex < queueTotal - 1 ? "Crop & Next" : "Crop & Apply"}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
