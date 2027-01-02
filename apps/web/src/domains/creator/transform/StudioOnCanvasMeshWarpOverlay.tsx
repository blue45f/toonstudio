/** 그림 위에서 격자와 네 모서리를 포인터·방향키로 조절한다. */
import { Check, Grid3X3, Layers, MoveDiagonal2, RotateCcw, X } from "lucide-react";
import { useCallback, useId, useMemo, useRef, useState } from "react";

import {
  constrainIsopodTrapezoidQuad,
  constrainTrapezoidQuad,
  validateCornerPinQuad,
  type CornerPinDistortMode,
  type CornerPinKey,
  type CornerPinQuad,
  type TrapezoidAxis,
} from "./studio-corner-pin-transform";
import {
  applyRasterMeshPreset,
  moveRasterMeshNode,
  RASTER_MESH_PRESET_IDS,
  RASTER_MESH_PRESET_LABELS,
  resetRasterMeshLattice,
  type RasterMeshLattice,
  type RasterMeshNodeLink,
  type RasterMeshPresetId,
} from "./studio-raster-mesh-transform";
import { STUDIO_MESH_LINK_I18N_KO } from "./studio-mesh-link-i18n";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import type { KeyboardEvent, PointerEvent, ReactElement } from "react";

export type OnCanvasWarpOverlayMode = "mesh" | "corner-pin";

export interface OnCanvasWarpViewportFrame {
  readonly leftPx: number;
  readonly topPx: number;
  readonly widthPx: number;
  readonly heightPx: number;
  /** 문서(자연 픽셀) → 화면(px) 배율. */
  readonly zoomScale: number;
}

export interface StudioOnCanvasMeshWarpOverlayProps {
  readonly mode: OnCanvasWarpOverlayMode;
  readonly frame: OnCanvasWarpViewportFrame;
  /** 동시에 변형할 대상 레이어 개수(1 이상). */
  readonly targetLayerCount?: number;
  readonly lattice?: RasterMeshLattice;
  readonly onLatticeChange?: (nextLattice: RasterMeshLattice) => void;
  readonly cornerQuad?: CornerPinQuad;
  readonly cornerDistortMode?: CornerPinDistortMode;
  readonly trapezoidAxis?: TrapezoidAxis;
  readonly onCornerQuadChange?: (nextQuad: CornerPinQuad) => void;
  readonly onReset?: () => void;
  readonly onApply?: () => void;
  readonly onCancel?: () => void;
  readonly busy?: boolean;
  readonly className?: string;
  readonly preview?: ReactElement;
  readonly applyDisabled?: boolean;
  readonly showOriginal?: boolean;
  readonly message?: ReactElement;
}

type ActiveHandle =
  | { readonly kind: "mesh"; readonly row: number; readonly col: number }
  | { readonly kind: "corner"; readonly key: CornerPinKey };

const CORNER_KEYS: readonly { readonly key: CornerPinKey; readonly label: string }[] = [
  { key: "topLeft", label: "좌상단 모서리" },
  { key: "topRight", label: "우상단 모서리" },
  { key: "bottomRight", label: "우하단 모서리" },
  { key: "bottomLeft", label: "좌하단 모서리" },
];

const TRANSITION_CLASS =
  "transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none";

const TOOLBAR_BUTTON_CLASS = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:border-dashed disabled:border-line-strong disabled:bg-raised disabled:text-fg-2",
  TRANSITION_CLASS,
);

function clampViewportScale(scale: number): number {
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

export function StudioOnCanvasMeshWarpOverlay({
  mode,
  frame,
  targetLayerCount = 1,
  lattice,
  onLatticeChange,
  cornerQuad,
  cornerDistortMode = "free",
  trapezoidAxis = "horizontal",
  onCornerQuadChange,
  onReset,
  onApply,
  onCancel,
  busy = false,
  className,
  preview,
  message,
  showOriginal = false,
  applyDisabled = false,
}: StudioOnCanvasMeshWarpOverlayProps): ReactElement {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const [activeHandle, setActiveHandle] = useState<ActiveHandle | null>(null);
  const drag = useRef<{ id: number; handle: ActiveHandle; dx: number; dy: number } | null>(null);
  const bt = useBilingual("StudioOnCanvasMeshWarpOverlay");
  const t = useT();
  // MediBang 메시 변형의 Vertical Link·Horizontal Link — 켜면 잡은 점의 세로줄·가로줄이 함께 움직인다.
  const [linkVertical, setLinkVertical] = useState(false);
  const [linkHorizontal, setLinkHorizontal] = useState(false);
  const meshLink = useMemo<RasterMeshNodeLink>(
    () => ({ vertical: linkVertical, horizontal: linkHorizontal }),
    [linkHorizontal, linkVertical],
  );

  const scale = clampViewportScale(frame.zoomScale);
  const quadValidation = useMemo(
    () => (cornerQuad ? validateCornerPinQuad(cornerQuad) : null),
    [cornerQuad],
  );
  const canApply = !busy && !applyDisabled && !showOriginal && Boolean(onApply) && (mode !== "corner-pin" || (quadValidation?.valid ?? true));

  const updateCornerPoint = useCallback(
    (key: CornerPinKey, nextX: number, nextY: number) => {
      if (!cornerQuad || !onCornerQuadChange) return;
      const point = { x: Math.round(nextX * 10) / 10, y: Math.round(nextY * 10) / 10 };
      if (cornerDistortMode === "trapezoid") {
        onCornerQuadChange(constrainTrapezoidQuad(cornerQuad, key, point, trapezoidAxis));
        return;
      }
      if (cornerDistortMode === "isopod-trapezoid") {
        onCornerQuadChange(constrainIsopodTrapezoidQuad(cornerQuad, key, point, trapezoidAxis));
        return;
      }
      onCornerQuadChange({ ...cornerQuad, [key]: point });
    },
    [cornerDistortMode, cornerQuad, onCornerQuadChange, trapezoidAxis],
  );

  const clientToDocPoint = useCallback(
    (clientX: number, clientY: number): { readonly x: number; readonly y: number } => {
      const rect = overlayRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      return {
        x: (preview ? Math.min(frame.widthPx + 10, Math.max(-10, x)) : x) / scale,
        y: (preview ? Math.min(frame.heightPx + 10, Math.max(-10, y)) : y) / scale,
      };
    },
    [frame.heightPx, frame.widthPx, preview, scale],
  );

  const handlePointerDown = useCallback(
    (handle: ActiveHandle, event: PointerEvent<HTMLButtonElement>) => {
      if (busy || drag.current || event.button !== 0) return;
      event.stopPropagation();
      const rect = event.currentTarget.getBoundingClientRect();
      drag.current = { id: event.pointerId, handle,
        dx: event.clientX - rect.left - rect.width / 2,
        dy: event.clientY - rect.top - rect.height / 2 };
      setActiveHandle(handle);
      if (typeof event.currentTarget.setPointerCapture === "function") {
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // 합성 이벤트 환경에서는 포인터 캡처를 생략한다.
        }
      }
    },
    [busy],
  );

  const handlePointerMove = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      const current = drag.current;
      if (!current || current.id !== event.pointerId || busy) return;
      const { dx, dy, handle } = current;
      const pt = clientToDocPoint(event.clientX - dx, event.clientY - dy);
      if (handle.kind === "mesh" && lattice && onLatticeChange) {
        onLatticeChange(moveRasterMeshNode(lattice, handle.row, handle.col, pt.x, pt.y, meshLink));
      } else if (handle.kind === "corner") {
        updateCornerPoint(handle.key, pt.x, pt.y);
      }
    },
    [busy, clientToDocPoint, lattice, meshLink, onLatticeChange, updateCornerPoint],
  );

  const handlePointerUp = useCallback((event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.id === event.pointerId) drag.current = null;
  }, []);

  const handleHandleKeyDown = useCallback(
    (handle: ActiveHandle, event: KeyboardEvent<HTMLButtonElement>) => {
      if (busy) return;
      const step = event.shiftKey ? 10 : 1;
      let dx = 0;
      let dy = 0;
      if (event.key === "ArrowLeft") dx = -step;
      else if (event.key === "ArrowRight") dx = step;
      else if (event.key === "ArrowUp") dy = -step;
      else if (event.key === "ArrowDown") dy = step;
      else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCancel?.();
        return;
      } else {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setActiveHandle(handle);
      if (handle.kind === "mesh" && lattice && onLatticeChange) {
        const node = lattice.nodes[handle.row * lattice.cols + handle.col];
        if (!node) return;
        onLatticeChange(
          moveRasterMeshNode(lattice, handle.row, handle.col, node.x + dx, node.y + dy, meshLink),
        );
      } else if (handle.kind === "corner" && cornerQuad) {
        const pt = cornerQuad[handle.key];
        updateCornerPoint(handle.key, pt.x + dx, pt.y + dy);
      }
    },
    [busy, cornerQuad, lattice, meshLink, onCancel, onLatticeChange, updateCornerPoint],
  );

  const [lastPreset, setLastPreset] = useState<{ id: RasterMeshPresetId; result: RasterMeshLattice } | null>(null);
  const handlePresetClick = useCallback(
    (preset: RasterMeshPresetId) => {
      if (!lattice || !onLatticeChange || busy) return;
      const result = applyRasterMeshPreset(lattice, preset);
      setActiveHandle(null);
      setLastPreset({ id: preset, result });
      onLatticeChange(result);
    },
    [busy, lattice, onLatticeChange],
  );

  const handleResetClick = useCallback(() => {
    if (busy) return;
    setActiveHandle(null);
    setLastPreset(null);
    if (mode === "mesh" && lattice && onLatticeChange) {
      onLatticeChange(resetRasterMeshLattice(lattice));
    }
    onReset?.();
  }, [busy, lattice, mode, onLatticeChange, onReset]);

  const selected = activeHandle?.kind === "mesh" && mode === "mesh" ? activeHandle : null;
  const linkedRow = linkHorizontal ? selected?.row : undefined;
  const linkedColumn = linkVertical ? selected?.col : undefined;
  const linkDescriptionId = useId();
  const linkDescription = linkHorizontal && linkVertical
    ? bt("같은 가로줄과 세로줄의 점을 함께 움직여요.", "Moves the whole row and column.")
    : linkVertical
      ? bt("같은 세로줄의 점을 함께 움직여요.", "Moves the whole column.")
      : linkHorizontal
        ? bt("같은 가로줄의 점을 함께 움직여요.", "Moves the whole row.")
        : undefined;

  const meshLines = useMemo(() => {
    if (mode !== "mesh" || !lattice) return [];
    const lines: { id: string; d: string; linked: boolean }[] = [];
    for (let r = 0; r < lattice.rows; r += 1) {
      const segs: string[] = [];
      for (let c = 0; c < lattice.cols; c += 1) {
        const node = lattice.nodes[r * lattice.cols + c];
        if (!node) continue;
        segs.push(`${c === 0 ? "M" : "L"} ${(node.x * scale).toFixed(1)} ${(node.y * scale).toFixed(1)}`);
      }
      lines.push({ id: `row-${r}`, d: segs.join(" "), linked: linkedRow === r });
    }
    for (let c = 0; c < lattice.cols; c += 1) {
      const segs: string[] = [];
      for (let r = 0; r < lattice.rows; r += 1) {
        const node = lattice.nodes[r * lattice.cols + c];
        if (!node) continue;
        segs.push(`${r === 0 ? "M" : "L"} ${(node.x * scale).toFixed(1)} ${(node.y * scale).toFixed(1)}`);
      }
      lines.push({ id: `col-${c}`, d: segs.join(" "), linked: linkedColumn === c });
    }
    return lines;
  }, [lattice, mode, scale, linkedRow, linkedColumn]);

  const quadPolygonPoints = useMemo(() => {
    if (mode !== "corner-pin" || !cornerQuad) return "";
    return CORNER_KEYS.map(({ key }) => {
      const pt = cornerQuad[key];
      return `${(pt.x * scale).toFixed(1)},${(pt.y * scale).toFixed(1)}`;
    }).join(" ");
  }, [cornerQuad, mode, scale]);

  const presetNames = { arc: "Arch", bulge: "Bulge", flag: "Wave", "perspective-arch": "Perspective" };
  const cornerNames = { topLeft: "Top left", topRight: "Top right", bottomLeft: "Bottom left", bottomRight: "Bottom right" };
  const safeLayerCount = Math.max(1, Math.trunc(targetLayerCount));

  return (
    <div
      data-testid="studio-on-canvas-mesh-warp-overlay"
      role="region"
      aria-label={mode === "mesh" ? bt("캔버스 메쉬 변형 오버레이", "Mesh controls") : bt("캔버스 원근 변형 오버레이", "Perspective controls")}
      className={cn(
        "select-none [word-break:keep-all]",
        preview ? "min-w-0 space-y-2" : "pointer-events-none fixed inset-0 z-30",
        className,
      )}
    >
      <div
        className={preview ? "relative isolate overflow-hidden rounded-xl border border-line bg-panel" : "contents"}
        style={preview ? { height: frame.heightPx + frame.topPx * 2 + 2 } : undefined}
      >
      <div
        ref={overlayRef}
        style={{
          left: `${frame.leftPx}px`,
          top: `${frame.topPx}px`,
          width: `${Math.max(1, frame.widthPx)}px`,
          height: `${Math.max(1, frame.heightPx)}px`,
        }}
        className="pointer-events-none absolute"
      >
        {preview}
        <div hidden={showOriginal}>
        {mode === "mesh" && linkDescription && <span id={linkDescriptionId} hidden>{linkDescription}</span>}
        <svg
          width={Math.max(1, frame.widthPx)}
          height={Math.max(1, frame.heightPx)}
          className="relative overflow-visible"
          aria-hidden="true"
        >
          {mode === "mesh"
            ? meshLines.map((line) => (
                <path
                  key={line.id}
                  d={line.d}
                  className={line.linked ? "fill-none stroke-cool" : "fill-none stroke-accent/80"}
                  strokeDasharray={line.linked ? "5 3" : undefined}
                  strokeWidth={line.linked ? 2 : 1.5}
                />
              ))
            : null}

          {mode === "corner-pin" && quadPolygonPoints ? (
            <polygon
              points={quadPolygonPoints}
              className={cn(
                "fill-accent-soft/15",
                quadValidation?.valid === false ? "stroke-bad" : "stroke-accent",
              )}
              strokeWidth={1.75}
            />
          ) : null}
        </svg>

        {mode === "mesh" && lattice
          ? lattice.nodes.map((node) => {
              const isSelected = selected?.row === node.row && selected.col === node.col;
              const linked = !isSelected && (node.row === linkedRow || node.col === linkedColumn);
              const moved =
                Math.abs(node.x - node.restX) > 0.05 || Math.abs(node.y - node.restY) > 0.05;
              return (
                <button
                  key={`mesh-${node.row}-${node.col}`}
                  type="button"
                  disabled={busy}
                  aria-label={bt(`메쉬 제어점 ${node.row + 1}행 ${node.col + 1}열 (${Math.round(node.x)}, ${Math.round(node.y)})`,
                    `Mesh point row ${node.row + 1} column ${node.col + 1} (${Math.round(node.x)}, ${Math.round(node.y)})`)}
                  aria-describedby={linkDescription ? linkDescriptionId : undefined}
                  data-linked={linked || undefined}
                  onFocus={() => setActiveHandle({ kind: "mesh", row: node.row, col: node.col })}
                  data-mesh-handle={`${node.row}-${node.col}`}
                  data-moved={moved ? "true" : "false"}
                  style={{
                    left: `${node.x * scale}px`,
                    top: `${node.y * scale}px`,
                  }}
                  onPointerDown={(e) =>
                    handlePointerDown({ kind: "mesh", row: node.row, col: node.col }, e)
                  }
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onLostPointerCapture={handlePointerUp}
                  onKeyDown={(e) =>
                    handleHandleKeyDown({ kind: "mesh", row: node.row, col: node.col }, e)
                  }
                  className={cn(
                    "pointer-events-auto absolute flex min-h-11 min-w-11 -translate-x-1/2 -translate-y-1/2 touch-none cursor-grab items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-accent active:cursor-grabbing",
                    TRANSITION_CLASS,
                  )}
                >
                  <span
                    className={cn(
                      "block size-3.5 rounded-full border-2 shadow-xs", TRANSITION_CLASS,
                      isSelected && "scale-110 border-on-accent bg-accent",
                      linked && "border-card bg-cool ring-1 ring-cool",
                      !isSelected && !linked && (moved ? "border-card bg-warn" : "border-accent bg-card"),
                    )}
                  />
                </button>
              );
            })
          : null}

        {mode === "corner-pin" && cornerQuad
          ? CORNER_KEYS.map(({ key, label }) => {
              const pt = cornerQuad[key];
              const isSelected = activeHandle?.kind === "corner" && activeHandle.key === key;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={busy}
                  aria-label={bt(`${label} 핸들 (${Math.round(pt.x)}, ${Math.round(pt.y)})`, `${cornerNames[key]} handle (${Math.round(pt.x)}, ${Math.round(pt.y)})`)}
                  onFocus={() => setActiveHandle({ kind: "corner", key })}
                  data-corner-handle={key}
                  style={{
                    left: `${pt.x * scale}px`,
                    top: `${pt.y * scale}px`,
                  }}
                  onPointerDown={(e) => handlePointerDown({ kind: "corner", key }, e)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onLostPointerCapture={handlePointerUp}
                  onKeyDown={(e) => handleHandleKeyDown({ kind: "corner", key }, e)}
                  className={cn(
                    "pointer-events-auto absolute flex min-h-11 min-w-11 -translate-x-1/2 -translate-y-1/2 touch-none cursor-grab items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-accent active:cursor-grabbing",
                    TRANSITION_CLASS,
                  )}
                >
                  <span
                    className={cn(
                      "block h-4 w-4 rounded-sm border-2 shadow-xs",
                      isSelected
                        ? "border-on-accent bg-accent"
                        : quadValidation?.valid === false
                          ? "border-card bg-bad"
                          : "border-accent bg-card",
                    )}
                  />
                </button>
              );
            })
          : null}
      </div>
        </div>
      </div>
      {message}
      <div className={preview ? "space-y-2" : "pointer-events-auto mx-auto mt-3 flex w-fit flex-wrap items-center gap-2 rounded-2xl border border-line bg-panel/95 p-2 shadow-sm"}>
        {!preview ? <>
        <span className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg">
          {mode === "mesh" ? (
            <Grid3X3 size={15} className="text-accent" aria-hidden />
          ) : (
            <MoveDiagonal2 size={15} className="text-accent" aria-hidden />
          )}
          <span>{mode === "mesh" ? bt("캔버스 메쉬 변형", "Mesh warp") : bt("캔버스 원근 변형", "Perspective warp")}</span>
        </span>

        <span
          data-testid="warp-target-layer-badge"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-raised px-2.5 text-xs font-medium text-fg-2 tabular-nums"
        >
          <Layers size={14} aria-hidden />
          <span>{safeLayerCount > 1 ? bt(`레이어 ${safeLayerCount}개 동시 변형`, `Warp ${safeLayerCount} layers`) : bt("단일 레이어 변형", "Warp one layer")}</span>
        </span>
        </> : null}

        {mode === "mesh" && lattice ? (
          <div className="grid grid-cols-4 gap-1" role="group" aria-label={bt("메쉬 프리셋 빠른 적용", "Mesh presets")}>
            {RASTER_MESH_PRESET_IDS.map((presetId) => (
              <button
                key={presetId}
                type="button"
                disabled={busy}
                aria-pressed={lastPreset?.id === presetId && lastPreset.result === lattice}
                onClick={() => handlePresetClick(presetId)}
                className={cn(
                  TOOLBAR_BUTTON_CLASS,
                  "group/preset relative min-w-0 flex-col gap-1 border-line bg-card px-1 py-1.5 text-fg-2 enabled:hover:bg-raised enabled:hover:text-fg",
                  "aria-pressed:border-accent aria-pressed:bg-accent/10 aria-pressed:text-fg aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-accent",
                )}
              >
                <WarpPresetGlyph preset={presetId} />
                <Check size={13} aria-hidden className="absolute right-1 top-1 hidden text-accent group-aria-pressed/preset:block" />
                {bt(RASTER_MESH_PRESET_LABELS[presetId], presetNames[presetId])}
              </button>
            ))}
          </div>
        ) : null}

        {mode === "mesh" && lattice ? (
          <div
            className="flex items-center gap-1"
            role="group"
            aria-label={t("studio.meshWarp.linkGroup", STUDIO_MESH_LINK_I18N_KO["studio.meshWarp.linkGroup"])}
            title={t("studio.meshWarp.linkHint", STUDIO_MESH_LINK_I18N_KO["studio.meshWarp.linkHint"])}
          >
            {(
              [
                ["studio.meshWarp.linkVertical", linkVertical, setLinkVertical],
                ["studio.meshWarp.linkHorizontal", linkHorizontal, setLinkHorizontal],
              ] as const
            ).map(([key, pressed, setPressed]) => (
              <button
                key={key}
                type="button"
                aria-pressed={pressed}
                disabled={busy}
                onClick={() => setPressed((value) => !value)}
                className={cn(
                  TOOLBAR_BUTTON_CLASS, "flex-1 gap-1 px-1.5",
                  pressed
                    ? "border-accent bg-accent/10 text-fg ring-1 ring-inset ring-accent"
                    : "border-line bg-card text-fg-2 enabled:hover:bg-raised enabled:hover:text-fg",
                )}
              >
                <MeshLinkGlyph vertical={key === "studio.meshWarp.linkVertical"} />
                {t(key, STUDIO_MESH_LINK_I18N_KO[key])}
                {pressed && <Check size={14} className="text-accent" aria-hidden />}
              </button>
            ))}
          </div>
        ) : null}

        {!preview && mode === "corner-pin" && quadValidation && !quadValidation.valid ? (
          <span
            role="status"
            aria-live="polite"
            className="inline-flex min-h-11 items-center rounded-lg border border-bad/40 bg-bad/10 px-2.5 text-xs font-semibold text-bad"
          >
            {bt("교차 또는 오목 사각형 경고", "Corners overlap or turn inward")}
          </span>
        ) : null}

        <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={handleResetClick}
          className={cn(TOOLBAR_BUTTON_CLASS, "border-line bg-card text-fg-2 enabled:hover:bg-raised")}
        >
          <RotateCcw size={14} aria-hidden />
          <span>{bt("초기화", "Reset")}</span>
        </button>

        <button
          type="button"
          onClick={onCancel}
          className={cn(TOOLBAR_BUTTON_CLASS, "border-line bg-card text-fg-2 enabled:hover:bg-raised")}
        >
          <X size={14} aria-hidden />
          <span>{bt("취소", "Cancel")}</span>
        </button>

        <button
          type="button"
          disabled={!canApply}
          onClick={onApply}
          className={cn(
            TOOLBAR_BUTTON_CLASS,
            "flex-1 enabled:border-accent enabled:bg-accent enabled:text-on-accent enabled:hover:opacity-95",
          )}
        >
          <Check size={14} aria-hidden />
          <span>{busy ? bt("적용 중…", "Applying…") : bt("변형 적용", "Apply")}</span>
        </button>
        </div>
      </div>
    </div>
  );
}

function MeshLinkGlyph({ vertical }: { vertical: boolean }) {
  return (
    <svg width={22} height={22} viewBox="0 0 24 24" className="shrink-0" aria-hidden="true">
      <g transform={vertical ? undefined : "rotate(90 12 12)"}>
        <path d="M4 4v.1M4 12v.1M4 20v.1M20 4v.1M20 12v.1M20 20v.1"
          strokeWidth={2.5} strokeLinecap="round" className="stroke-fg-2" />
        <path d="M12 4V20" className="stroke-cool" strokeWidth={2} />
        <circle cx={12} cy={4} r={2.5} className="fill-cool" />
        <circle cx={12} cy={20} r={2.5} className="fill-cool" />
        <circle cx={12} cy={12} r={3.5} className="fill-accent stroke-card" />
      </g>
    </svg>
  );
}

const PRESET_GLYPHS = {
  arc: {
    outline: "M3 9Q16 -3 29 9V20Q16 8 3 20Z",
    grid: "M3 14.5Q16 2.5 29 14.5M16 3V14",
    pins: "M16 3v.1",
  },
  bulge: {
    outline: "M5 5Q16 0 27 5Q33 11 27 17Q16 22 5 17Q-1 11 5 5Z",
    grid: "M11 3Q7 11 11 19M21 3Q25 11 21 19M2 11H30",
    pins: "M2.5 11v.1M29.5 11v.1",
  },
  flag: {
    outline: "M3 6Q9 0 16 6T29 6V16Q23 22 16 16T3 16Z",
    grid: "M3 11Q9 5 16 11T29 11M9.5 3V13M22.5 9V19",
    pins: "M9.5 3v.1M22.5 19v.1",
  },
  "perspective-arch": {
    outline: "M9 5Q16 1 23 5L30 19Q16 15 2 19Z",
    grid: "M5.5 12Q16 8 26.5 12M16 3V17",
    pins: "M9 5v.1M23 5v.1",
  },
} as const;

function WarpPresetGlyph({ preset }: { preset: RasterMeshPresetId }) {
  const { outline, grid, pins } = PRESET_GLYPHS[preset];
  return (
    <svg width="32" height="22" viewBox="0 0 32 22" aria-hidden="true" fill="none" strokeLinejoin="round">
      <path d={outline} className="fill-cool/10 stroke-cool" strokeWidth={1.6} />
      <path d={grid} className="stroke-cool/80" strokeWidth={1.2} />
      <path d={pins} strokeLinecap="round" className="stroke-accent" strokeWidth={4.5} />
    </svg>
  );
}

export default StudioOnCanvasMeshWarpOverlay;
