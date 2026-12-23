import { Paintbrush, RotateCcw, Compass, Undo2 } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import type { BrushPreviewData } from "../models/market-preview";

import { buttonClass } from "@/shared/components/ui/button-utils";

interface MarketBrushPreviewProps {
  readonly brush: BrushPreviewData;
  className?: string;
}

const MAX_UNDO_SNAPSHOTS = 20;

function clampUnit(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0.05, Math.min(1, value));
}

function resolveDabAlpha(opacity: number | undefined, flow: number | undefined, pressure: number): number {
  const baseOpacity = clampUnit(opacity ?? 0.9, 0.9);
  const baseFlow = clampUnit(flow ?? 1, 1);
  return Math.max(0.04, Math.min(1, baseOpacity * baseFlow * (0.45 + pressure * 0.55)));
}

function stampDab(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  hardness: number,
  alpha: number,
): void {
  const safeRadius = Math.max(0.75, radius);
  context.save();
  context.globalAlpha = alpha;
  if (hardness < 0.85 && typeof context.createRadialGradient === "function") {
    const innerRadius = safeRadius * Math.max(0, hardness * 0.9);
    const gradient = context.createRadialGradient(x, y, innerRadius, x, y, safeRadius);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
    context.fillStyle = gradient;
  } else {
    context.fillStyle = color;
  }
  context.beginPath();
  context.arc(x, y, safeRadius, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

function paintCanvasGrid(context: CanvasRenderingContext2D, width: number, height: number): void {
  context.save();
  if (typeof context.fillRect === "function") {
    context.fillStyle = "#f7f3eb";
    context.fillRect(0, 0, width, height);
  }
  context.strokeStyle = "rgba(42, 36, 28, 0.08)";
  context.lineWidth = 1;
  const step = 20;
  for (let x = 0; x < width; x += step) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, height);
    context.stroke();
  }
  for (let y = 0; y < height; y += step) {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(width, y);
    context.stroke();
  }
  context.restore();
}

export function MarketBrushPreview({ brush, className }: MarketBrushPreviewProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/gu, "");
  const headingId = `market-brush-heading-${uid}`;
  const instructionsId = `market-brush-instructions-${uid}`;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const keyboardCursorRef = useRef({ x: 320, y: 140 });
  const lastPointRef = useRef<{ x: number; y: number; pressure: number } | null>(null);
  const undoStackRef = useRef<ImageData[]>([]);
  const isDrawingRef = useRef(false);
  const [brushSize, setBrushSize] = useState(() => Math.max(2, Math.min(64, brush.size ?? 12)));
  const [brushColor, setBrushColor] = useState(() => brush.color ?? "#c65a2d");
  const [strokeCount, setStrokeCount] = useState(0);
  const [undoCount, setUndoCount] = useState(0);

  const initialBrushSizeRef = useRef(Math.max(2, Math.min(64, brush.size ?? 12)));
  const initialBrushColorRef = useRef(brush.color ?? "#c65a2d");

  const hardness = Math.max(0, Math.min(1, brush.hardness ?? 0.85));
  const flow = brush.flow ?? 1;
  const spacingRatio = Math.max(0.08, Math.min(0.6, brush.spacing ?? 0.16));

  const pushUndoSnapshot = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context || typeof context.getImageData !== "function") return;
    try {
      const snapshot = context.getImageData(0, 0, canvas.width, canvas.height);
      const next = [...undoStackRef.current.slice(-(MAX_UNDO_SNAPSHOTS - 1)), snapshot];
      undoStackRef.current = next;
      setUndoCount(next.length);
    } catch {
      // Cross-origin or limited canvas mock
    }
  }, []);

  const drawSampleStroke = useCallback(
    (context: CanvasRenderingContext2D, width: number, height: number, size: number, color: string) => {
      const points = [
        { x: width * 0.1, y: height * 0.55, width: size * 0.4, pressure: 0.35 },
        { x: width * 0.25, y: height * 0.3, width: size * 0.8, pressure: 0.65 },
        { x: width * 0.45, y: height * 0.7, width: size * 1.3, pressure: 0.95 },
        { x: width * 0.65, y: height * 0.25, width: size * 1.1, pressure: 0.82 },
        { x: width * 0.85, y: height * 0.6, width: size * 0.6, pressure: 0.5 },
        { x: width * 0.92, y: height * 0.45, width: size * 0.2, pressure: 0.25 },
      ];
      const alpha = resolveDabAlpha(brush.opacity, flow, 0.8);

      for (let i = 0; i < points.length - 1; i++) {
        const p0 = points[i];
        const p1 = points[i + 1];
        const steps = 18;
        for (let t = 0; t <= steps; t++) {
          const ratio = t / steps;
          const x = p0.x + (p1.x - p0.x) * ratio;
          const y = p0.y + (p1.y - p0.y) * ratio + Math.sin(ratio * Math.PI) * (i % 2 === 0 ? -4 : 4);
          const currentWidth = p0.width + (p1.width - p0.width) * ratio;
          const currentPressure = p0.pressure + (p1.pressure - p0.pressure) * ratio;
          stampDab(
            context,
            x,
            y,
            Math.max(1, currentWidth / 2),
            color,
            hardness,
            Math.min(1, alpha * (0.65 + currentPressure * 0.35)),
          );
        }
      }
    },
    [brush.opacity, flow, hardness],
  );

  const resetCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const width = canvas.width;
    const height = canvas.height;
    context.clearRect(0, 0, width, height);
    paintCanvasGrid(context, width, height);
    drawSampleStroke(context, width, height, initialBrushSizeRef.current, initialBrushColorRef.current);
    keyboardCursorRef.current = { x: width / 2, y: height / 2 };
    lastPointRef.current = null;
    undoStackRef.current = [];
    setUndoCount(0);
    setStrokeCount(0);
  }, [drawSampleStroke]);

  const handleUndo = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || undoStackRef.current.length === 0) return;
    const context = canvas.getContext("2d");
    if (!context || typeof context.putImageData !== "function") return;
    const nextStack = [...undoStackRef.current];
    const previous = nextStack.pop();
    if (!previous) return;
    context.putImageData(previous, 0, 0);
    undoStackRef.current = nextStack;
    setUndoCount(nextStack.length);
    setStrokeCount((count) => Math.max(0, count - 1));
  }, []);

  // 브러시 메타데이터 변경 시에만 초기화하고, 크기·색상 조절은 사용자가 그린 획을 보존한다.
  useEffect(() => {
    const nextSize = Math.max(2, Math.min(64, brush.size ?? 12));
    const nextColor = brush.color ?? "#c65a2d";
    initialBrushSizeRef.current = nextSize;
    initialBrushColorRef.current = nextColor;
    setBrushSize(nextSize);
    setBrushColor(nextColor);
    resetCanvas();
  }, [brush.color, brush.name, brush.size, resetCanvas]);

  const pointerCoords = (canvas: HTMLCanvasElement, event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    const pressure =
      event.pointerType === "pen" || event.pointerType === "touch"
        ? Math.max(0.15, Math.min(1, event.pressure > 0 ? event.pressure : 0.6))
        : 0.78;
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
      pressure,
    };
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture?.(event.pointerId);
    pushUndoSnapshot();
    isDrawingRef.current = true;
    const point = pointerCoords(canvas, event);
    lastPointRef.current = point;

    const context = canvas.getContext("2d");
    if (!context) return;
    const minFactor = brush.pressureMinSize ?? 0.2;
    const radius = (brushSize * (minFactor + (1 - minFactor) * point.pressure)) / 2;
    stampDab(
      context,
      point.x,
      point.y,
      radius,
      brushColor,
      hardness,
      resolveDabAlpha(brush.opacity, flow, point.pressure),
    );
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const next = pointerCoords(canvas, event);
    const prev = lastPointRef.current ?? next;
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const distance = Math.hypot(dx, dy);
    const stepPx = Math.max(1.25, brushSize * spacingRatio);
    const steps = Math.max(1, Math.ceil(distance / stepPx));
    const minFactor = brush.pressureMinSize ?? 0.2;

    for (let i = 1; i <= steps; i++) {
      const ratio = i / steps;
      const x = prev.x + dx * ratio;
      const y = prev.y + dy * ratio;
      const pressure = prev.pressure + (next.pressure - prev.pressure) * ratio;
      const radius = (brushSize * (minFactor + (1 - minFactor) * pressure)) / 2;
      stampDab(
        context,
        x,
        y,
        radius,
        brushColor,
        hardness,
        resolveDabAlpha(brush.opacity, flow, pressure),
      );
    }
    lastPointRef.current = next;
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPointRef.current = null;
    const canvas = canvasRef.current;
    if (canvas) {
      try {
        canvas.releasePointerCapture?.(event.pointerId);
      } catch {
        // Safe ignore
      }
      setStrokeCount((count) => count + 1);
    }
  };

  const drawKeyboardMark = useCallback((deltaX: number, deltaY: number, dotOnly = false) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    pushUndoSnapshot();
    const previous = keyboardCursorRef.current;
    const next = {
      x: Math.max(brushSize / 2, Math.min(canvas.width - brushSize / 2, previous.x + deltaX)),
      y: Math.max(brushSize / 2, Math.min(canvas.height - brushSize / 2, previous.y + deltaY)),
    };

    context.save();
    context.lineCap = "round";
    context.lineJoin = "round";
    context.lineWidth = brushSize;
    context.strokeStyle = brushColor;
    context.fillStyle = brushColor;
    context.globalAlpha = resolveDabAlpha(brush.opacity, flow, 0.85);
    context.beginPath();
    if (dotOnly) {
      context.arc(previous.x, previous.y, brushSize / 2, 0, Math.PI * 2);
      context.fill();
    } else {
      context.moveTo(previous.x, previous.y);
      context.lineTo(next.x, next.y);
      context.stroke();
      keyboardCursorRef.current = next;
    }
    context.restore();
    setStrokeCount((count) => count + 1);
  }, [brush.opacity, brushColor, brushSize, flow, pushUndoSnapshot]);

  const handleCanvasKeyDown = (event: React.KeyboardEvent<HTMLCanvasElement>) => {
    const step = event.shiftKey ? 24 : 10;
    if (event.key === "ArrowLeft") drawKeyboardMark(-step, 0);
    else if (event.key === "ArrowRight") drawKeyboardMark(step, 0);
    else if (event.key === "ArrowUp") drawKeyboardMark(0, -step);
    else if (event.key === "ArrowDown") drawKeyboardMark(0, step);
    else if (event.key === "Enter" || event.key === " ") drawKeyboardMark(0, 0, true);
    else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") handleUndo();
    else return;
    event.preventDefault();
  };

  return (
    <div
      role="region"
      aria-labelledby={headingId}
      aria-describedby={instructionsId}
      className={`overflow-hidden rounded-xl border border-line bg-card [word-break:keep-all] ${className ?? ""}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel/50 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Paintbrush className="h-4 w-4 text-accent" aria-hidden="true" />
          <span id={headingId} className="text-xs font-semibold text-fg">{brush.name}</span>
          {brush.family ? (
            <span className="rounded bg-raised px-1.5 py-0.5 text-xs text-fg-3">
              {brush.family}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-h-11 items-center gap-1.5 text-xs text-fg-3 pointer-coarse:min-h-11">
            크기
            <input
              type="range"
              min={2}
              max={64}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
              className="h-11 w-24 cursor-pointer accent-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 pointer-coarse:h-11 pointer-coarse:w-28"
            />
            <span className="numeral tnum tabular-nums w-8 text-right text-fg-2">{brushSize}px</span>
          </label>
          <input
            type="color"
            value={brushColor}
            onChange={(e) => setBrushColor(e.target.value)}
            aria-label="브러시 색상"
            className="size-11 cursor-pointer rounded-lg border border-line bg-raised p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 pointer-coarse:size-11"
          />
          <button
            type="button"
            onClick={handleUndo}
            disabled={undoCount === 0}
            className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 min-w-11 px-2.5 text-xs disabled:opacity-40 pointer-coarse:min-h-11" })}
            title="방금 그린 획 되돌리기"
          >
            <Undo2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            되돌리기
          </button>
          <button
            type="button"
            onClick={resetCanvas}
            className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 min-w-11 px-2.5 text-xs pointer-coarse:min-h-11" })}
            title="캔버스 초기화"
          >
            <RotateCcw className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            초기화
          </button>
        </div>
      </div>

      <div className="relative aspect-[16/7] w-full bg-[#f7f3eb]">
        {/* eslint-disable jsx-a11y/no-interactive-element-to-noninteractive-role -- 키보드 드로잉 명령을 직접 처리하는 복합 캔버스라 application 상호작용 모드가 필요하다. */}
        <canvas
          ref={canvasRef}
          width={640}
          height={280}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleCanvasKeyDown}
          tabIndex={0}
          role="application"
          aria-label={`${brush.name} 브러시 연습 캔버스`}
          className="size-full touch-none cursor-crosshair object-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
        >
          {brush.name} 브러시의 참고 스트로크. 캔버스에 초점을 두고 방향키로 선을 그리거나 Enter 또는 Space로 점을 찍을 수 있어요.
        </canvas>
        {/* eslint-enable jsx-a11y/no-interactive-element-to-noninteractive-role */}
        {strokeCount === 0 ? (
          <span className="pointer-events-none absolute bottom-2.5 right-3 inline-flex min-h-6 items-center gap-1 rounded-full bg-canvas px-2.5 text-xs text-fg-2 shadow-sm">
            <Compass className="h-3 w-3 text-accent" aria-hidden="true" />
            포인터 또는 키보드로 직접 그려보세요
          </span>
        ) : null}
      </div>

      <p id={instructionsId} className="sr-only">
        크기와 색상을 바꿔도 그린 획은 그대로 남아요. 캔버스에 초점을 둔 뒤 방향키로 선을 그리고,
        Shift와 방향키로 더 크게 움직이며, Enter나 Space로 점을 찍고 Ctrl+Z로 되돌려요. 초기화 버튼을 누르면 참고 스트로크로 되돌아가요.
      </p>

      <div className="flex flex-wrap items-center gap-3 border-t border-line bg-panel/30 px-4 py-2 text-xs text-fg-3 tabular-nums">
        <span>불투명도: <strong className="font-semibold text-fg-2">{Math.round((brush.opacity ?? 1) * 100)}%</strong></span>
        {brush.flow !== undefined ? <span>유량: <strong className="font-semibold text-fg-2">{Math.round(brush.flow * 100)}%</strong></span> : null}
        {brush.spacing !== undefined ? <span>간격: <strong className="font-semibold text-fg-2">{brush.spacing}</strong></span> : null}
        {brush.hardness !== undefined ? <span>경도: <strong className="font-semibold text-fg-2">{Math.round(brush.hardness * 100)}%</strong></span> : null}
        {brush.stabilizer !== undefined ? <span>손떨림 보정: <strong className="font-semibold text-fg-2">{brush.stabilizer}</strong></span> : null}
        {brush.blendMode ? <span>혼합: <strong className="font-semibold text-fg-2">{brush.blendMode}</strong></span> : null}
      </div>
    </div>
  );
}
