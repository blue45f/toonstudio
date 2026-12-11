/**
 * 손으로 그린 듯한 획을 path 문자열로 만드는 작은 기하 도구. 원고 그림 생성기
 * (scripts/lib/manuscript-cards/geometry.mjs)의 문법을 옮겨 적었다 — 같은 점이면 같은 획이 나온다.
 */
import type { PrintPoint } from "./print-types";

/** 소수 한 자리 숫자 문자열(-0 은 0). path 를 짧고 결정론적으로 만든다. */
export function num(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

/** Catmull-Rom 으로 점 사이를 부드럽게 잇는다. 점이 셋 미만이면 그대로. */
export function smoothPoints(points: readonly PrintPoint[], samples = 8): PrintPoint[] {
  if (points.length < 3) return points.map(([x, y]) => [x, y] as const);
  const out: PrintPoint[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(points.length - 1, i + 2)]!;
    for (let s = 0; s < samples; s += 1) {
      const t = s / samples;
      const t2 = t * t;
      const t3 = t2 * t;
      const axis = (k: 0 | 1) => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t
        + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
      out.push([axis(0), axis(1)]);
    }
  }
  out.push(points[points.length - 1]!);
  return out;
}

export interface TaperOptions {
  /** 가장 굵은 곳의 폭. */
  readonly width?: number;
  /** 앞쪽에서 가늘어지는 비율(0~1). */
  readonly start?: number;
  /** 뒤쪽에서 가늘어지는 비율(0~1). */
  readonly end?: number;
  /** 끝의 최소 굵기 비율. */
  readonly tip?: number;
  readonly samples?: number;
}

/** 붓·펜 획 — 양 끝이 가늘고 가운데가 굵은 채운 다각형 path. */
export function taperPath(points: readonly PrintPoint[], options: TaperOptions = {}): string {
  const { width = 10, start = 0.2, end = 0.3, tip = 0.08, samples = 8 } = options;
  const path = smoothPoints(points, samples);
  const lengths = [0];
  for (let i = 1; i < path.length; i += 1) {
    lengths.push(lengths[i - 1]! + Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]));
  }
  const total = lengths[lengths.length - 1] || 1;
  const ease = (v: number) => Math.sin(Math.min(1, Math.max(0, v)) * Math.PI / 2);
  const left: PrintPoint[] = [];
  const right: PrintPoint[] = [];
  for (let i = 0; i < path.length; i += 1) {
    const a = path[Math.max(0, i - 1)]!;
    const b = path[Math.min(path.length - 1, i + 1)]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    const t = lengths[i]! / total;
    let p = 1;
    if (start > 0 && t < start) p = tip + (1 - tip) * ease(t / start);
    if (end > 0 && t > 1 - end) p = Math.min(p, tip + (1 - tip) * ease((1 - t) / end));
    const h = (width * p) / 2;
    left.push([path[i]![0] - (dy / l) * h, path[i]![1] + (dx / l) * h]);
    right.push([path[i]![0] + (dy / l) * h, path[i]![1] - (dx / l) * h]);
  }
  return `M${[...left, ...right.reverse()].map(([x, y]) => `${num(x)} ${num(y)}`).join("L")}Z`;
}

/** 부드럽게 이은 중심선(그어지는 움직임의 가면·밑그림 선). */
export function centerlinePath(points: readonly PrintPoint[], samples = 8): string {
  return `M${smoothPoints(points, samples).map(([x, y]) => `${num(x)} ${num(y)}`).join("L")}`;
}

/** 꺾은선(닫힘). */
export function polygonPath(points: readonly PrintPoint[]): string {
  return `M${points.map(([x, y]) => `${num(x)} ${num(y)}`).join("L")}Z`;
}

/** 점을 중심 기준으로 돌린다. */
export function rotatePoint([x, y]: PrintPoint, degrees: number, [cx, cy]: PrintPoint = [0, 0]): PrintPoint {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
}

/** 베지어 네 조각 타원 path. */
export function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  const k = 0.5523;
  return `M${num(cx - rx)} ${num(cy)}C${num(cx - rx)} ${num(cy - ry * k)} ${num(cx - rx * k)} ${num(cy - ry)} ${num(cx)} ${num(cy - ry)}`
    + `C${num(cx + rx * k)} ${num(cy - ry)} ${num(cx + rx)} ${num(cy - ry * k)} ${num(cx + rx)} ${num(cy)}`
    + `C${num(cx + rx)} ${num(cy + ry * k)} ${num(cx + rx * k)} ${num(cy + ry)} ${num(cx)} ${num(cy + ry)}`
    + `C${num(cx - rx * k)} ${num(cy + ry)} ${num(cx - rx)} ${num(cy + ry * k)} ${num(cx - rx)} ${num(cy)}Z`;
}

/** 타원 둘레의 점들(글자 ㅇ·숫자 0 같은 고리 획). */
export function ringPoints(cx: number, cy: number, rx: number, ry: number, from = -100, to = 275, steps = 14): PrintPoint[] {
  const points: PrintPoint[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    points.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return points;
}
