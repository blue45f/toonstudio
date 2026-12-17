import type { PointerEvent as ReactPointerEvent } from "react";

import type { SketchPigmentId, SketchPoint, SketchStroke } from "./home-demo-persistence";

export const PAD_WIDTH = 320;
export const PAD_HEIGHT = 240;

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
  let context: CanvasRenderingContext2D | null;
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

/** 붓 굵기의 범위(패드 좌표 px). 천천히 그으면 굵고, 빠르게 그으면 가늘다. */
const BASE_WIDTH = 3.4;
const MIN_FACTOR = 0.45;
const MAX_FACTOR = 1.7;
const TAPER_POINTS = 4;

/** 점 사이 거리(빠르기)로 붓 압력을 흉내 낸 굵기. 시작과 끝은 붓끝처럼 가늘어진다. */
export function strokeWidths(points: readonly SketchPoint[]): number[] {
  const widths: number[] = [];
  let smoothed = 1;
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    const previous = points[index - 1];
    if (point && previous) {
      const distance = Math.hypot((point.x - previous.x) * PAD_WIDTH, (point.y - previous.y) * PAD_HEIGHT);
      const target = Math.max(MIN_FACTOR, Math.min(MAX_FACTOR, MAX_FACTOR - distance / 5));
      smoothed += (target - smoothed) * 0.35;
    }
    const fromEdge = Math.min(index, points.length - 1 - index);
    const taper = points.length > TAPER_POINTS * 2 ? Math.min(1, (fromEdge + 1) / (TAPER_POINTS + 1)) : 1;
    widths.push(BASE_WIDTH * smoothed * (0.35 + 0.65 * taper));
  }
  return widths;
}

/** 연습장과 투명 원고가 같은 좌표·곡선·굵기와 현재 잉크 색을 쓴다. */
function drawInk(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  palette: HTMLCanvasElement,
  strokes: readonly SketchStroke[],
  activePoints: readonly SketchPoint[],
  activePigment: SketchPigmentId,
) {
  const scale = canvas.width / PAD_WIDTH;
  context.lineCap = "round";
  context.lineJoin = "round";

  const supportsQuadratic = typeof context.quadraticCurveTo === "function";
  const at = (point: SketchPoint) => [point.x * canvas.width, point.y * canvas.height] as const;

  const colors = new Map<SketchPigmentId, string>();
  const drawPath = (points: readonly SketchPoint[], pigment: SketchPigmentId) => {
    const first = points[0];
    if (!first) return;
    const color = colors.get(pigment) ?? resolvePigmentStroke(palette, context, pigment);
    colors.set(pigment, color);
    context.strokeStyle = color;
    const widths = strokeWidths(points);
    const [fx, fy] = at(first);
    if (points.length === 1) {
      context.lineWidth = BASE_WIDTH * scale;
      context.beginPath();
      context.moveTo(fx, fy);
      context.lineTo(fx + 0.5 * scale, fy + 0.5 * scale);
      context.stroke();
      return;
    }
    // 점마다 굵기가 다르므로 이웃한 두 중점 사이를 한 조각씩 긋는다(둥근 끝이 조각을 이어 붙인다).
    let startX = fx;
    let startY = fy;
    for (let index = 1; index < points.length; index += 1) {
      const current = points[index];
      if (!current) continue;
      const [cx, cy] = at(current);
      const next = points[index + 1];
      const [endX, endY] = next ? [(cx + next.x * canvas.width) * 0.5, (cy + next.y * canvas.height) * 0.5] : [cx, cy];
      context.lineWidth = (widths[index] ?? BASE_WIDTH) * scale;
      context.beginPath();
      context.moveTo(startX, startY);
      if (supportsQuadratic && next) context.quadraticCurveTo(cx, cy, endX, endY);
      else context.lineTo(endX, endY);
      context.stroke();
      startX = endX;
      startY = endY;
    }
  };

  for (const stroke of strokes) {
    drawPath(stroke.points, stroke.pigment ?? "ink");
  }
  if (activePoints.length > 0) {
    drawPath(activePoints, activePigment);
  }
}

/** 종이나 자를 확대하지 않고 저장된 곡선을 투명한 1280 × 960px 위에 다시 긋는다. */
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
