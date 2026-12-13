import type { PointerEvent as ReactPointerEvent } from "react";

import type { SketchPigmentId, SketchPoint, SketchStroke } from "./home-demo-persistence";

export const PAD_WIDTH = 320;
export const PAD_HEIGHT = 168;

const SAFE_PAPER_FALLBACK = "ivory";
const SAFE_RULE_FALLBACK = "silver";

const PIGMENT_TOKEN_MAP: Readonly<Record<SketchPigmentId, { readonly token: string; readonly fallback: string }>> = {
  ink: { token: "--hip-ink", fallback: "darkslategray" },
  vermilion: { token: "--hip-pigment-vermilion", fallback: "coral" },
  cobalt: { token: "--hip-pigment-cobalt", fallback: "royalblue" },
  emerald: { token: "--hip-pigment-emerald", fallback: "seagreen" },
};

/**
 * CSS 커스텀 프로퍼티에서 색상을 읽되, 구형 브라우저의 Canvas 2D 컨텍스트가
 * oklch() 할당을 무시하는 경우를 감지해 표준 명명 색상으로 안전하게 폴백한다.
 */
export function resolveCanvasTokenColor(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  tokenName: string,
  safeFallback: string,
): string {
  const computed =
    typeof window !== "undefined" && typeof window.getComputedStyle === "function"
      ? window.getComputedStyle(canvas).getPropertyValue(tokenName).trim()
      : "";
  if (!computed) return safeFallback;

  context.fillStyle = safeFallback;
  const baseline = context.fillStyle;
  context.fillStyle = computed;
  if (context.fillStyle !== baseline || computed === baseline) {
    return computed;
  }
  return safeFallback;
}

function resolvePigmentStroke(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  pigment: SketchPigmentId = "ink",
): string {
  const spec = PIGMENT_TOKEN_MAP[pigment] ?? PIGMENT_TOKEN_MAP.ink;
  return resolveCanvasTokenColor(canvas, context, spec.token, spec.fallback);
}

export function renderStrokesToCanvas(
  canvas: HTMLCanvasElement | null,
  strokes: readonly SketchStroke[],
  activePoints: readonly SketchPoint[],
  activePigment: SketchPigmentId = "vermilion",
): void {
  if (!canvas) return;
  let context: CanvasRenderingContext2D | null = null;
  try {
    context = canvas.getContext("2d");
  } catch {
    return;
  }
  if (!context) return;

  const scale = canvas.width / PAD_WIDTH;
  const paperFill = resolveCanvasTokenColor(canvas, context, "--hip-paper", SAFE_PAPER_FALLBACK);
  const ruleStroke = resolveCanvasTokenColor(canvas, context, "--hip-paper-border", SAFE_RULE_FALLBACK);

  context.fillStyle = paperFill;
  context.fillRect(0, 0, canvas.width, canvas.height);

  context.strokeStyle = ruleStroke;
  context.lineWidth = scale;
  context.strokeRect(10 * scale, 10 * scale, canvas.width - 20 * scale, canvas.height - 20 * scale);
  drawInk(canvas, context, canvas, strokes, activePoints, activePigment);
}

/** 연습장과 투명 원고가 같은 좌표·곡선과 현재 잉크 색을 쓴다. */
function drawInk(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  palette: HTMLCanvasElement,
  strokes: readonly SketchStroke[],
  activePoints: readonly SketchPoint[],
  activePigment: SketchPigmentId,
) {
  const scale = canvas.width / PAD_WIDTH;
  context.lineWidth = 3.2 * scale;
  context.lineCap = "round";
  context.lineJoin = "round";

  const supportsQuadratic = typeof context.quadraticCurveTo === "function";

  const colors = new Map<SketchPigmentId, string>();
  const drawPath = (points: readonly SketchPoint[], pigment: SketchPigmentId) => {
    if (points.length === 0) return;
    const first = points[0];
    if (!first) return;
    const color = colors.get(pigment) ?? resolvePigmentStroke(palette, context, pigment);
    colors.set(pigment, color);
    context.strokeStyle = color;
    context.beginPath();
    context.moveTo(first.x * canvas.width, first.y * canvas.height);
    if (points.length === 1) {
      context.lineTo(first.x * canvas.width + 0.5 * scale, first.y * canvas.height + 0.5 * scale);
    } else if (supportsQuadratic && points.length >= 3) {
      for (let index = 1; index < points.length - 1; index += 1) {
        const current = points[index];
        const next = points[index + 1];
        if (!current || !next) continue;
        const cx = current.x * canvas.width;
        const cy = current.y * canvas.height;
        const midX = (cx + next.x * canvas.width) * 0.5;
        const midY = (cy + next.y * canvas.height) * 0.5;
        context.quadraticCurveTo(cx, cy, midX, midY);
      }
      const last = points[points.length - 1];
      if (last) {
        context.lineTo(last.x * canvas.width, last.y * canvas.height);
      }
    } else {
      for (let index = 1; index < points.length; index += 1) {
        const point = points[index];
        if (!point) continue;
        context.lineTo(point.x * canvas.width, point.y * canvas.height);
      }
    }
    context.stroke();
  };

  for (const stroke of strokes) {
    drawPath(stroke.points, stroke.pigment ?? "ink");
  }
  if (activePoints.length > 0) {
    drawPath(activePoints, activePigment);
  }
}

/** 종이나 자를 확대하지 않고 저장된 곡선을 투명한 1280 × 672px 위에 다시 긋는다. */
export function homeSketchPng(palette: HTMLCanvasElement, strokes: readonly SketchStroke[]): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const copy = document.createElement("canvas");
    copy.width = PAD_WIDTH * 4;
    copy.height = PAD_HEIGHT * 4;
    const context = copy.getContext("2d");
    if (!context || !strokes.length) {
      reject(new Error("Sketch has no ink surface"));
      return;
    }
    drawInk(copy, context, palette, strokes, [], "ink");
    copy.toBlob((blob) => {
      if (blob?.type === "image/png" && blob.size) resolve(blob);
      else reject(new Error("PNG export unavailable"));
    }, "image/png");
  });
}

export function resolveRelativeCanvasPoint(
  event: ReactPointerEvent<HTMLCanvasElement>,
): SketchPoint {
  const rect = event.currentTarget.getBoundingClientRect();
  const width = rect.width > 0 ? rect.width : PAD_WIDTH;
  const height = rect.height > 0 ? rect.height : PAD_HEIGHT;
  const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / width));
  const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / height));
  return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) };
}

export function capturePointerSafely(element: HTMLCanvasElement, pointerId: number): void {
  if (typeof element.setPointerCapture !== "function") return;
  try {
    element.setPointerCapture(pointerId);
  } catch {
    return;
  }
}
