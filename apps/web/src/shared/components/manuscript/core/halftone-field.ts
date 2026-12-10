import { num, rotatePoint } from "./print-geometry";
import { coverageRadius } from "./print-tone";

export interface HalftoneRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface HalftoneFieldOptions {
  readonly rect: HalftoneRect;
  /** 망점 칸(그림 좌표). */
  readonly cell: number;
  /** 망점 줄의 각도(판 15°·먹 45°). */
  readonly angle: number;
  /**
   * 덮음률(%) — 숫자 하나면 고른 면, 함수면 자리(u·v = 0~1)마다 달라지는 망점 번짐.
   * 값은 길이로만 말한다: 점 크기는 질감이지 값이 아니다.
   */
  readonly coverage: number | ((u: number, v: number) => number);
  /** 격자 원점(기본 rect 가운데). 큰 면을 띠로 나눠 찍을 때 띠마다 같은 원점을 주면 줄이 이어진다. */
  readonly origin?: readonly [number, number];
}

/** 한 면에 찍는 점의 상한. 넘으면 칸을 키워 점 수를 줄인다. */
export const HALFTONE_MAX_DOTS = 400;

/**
 * 작은 면을 채우는 망점 path(동그라미 여러 개를 한 path 로). 채움(fill)으로만 그린다 — 판 색을 선 속성에 쓰지 않기 위해서다.
 * 칸이 너무 촘촘해 점이 400개를 넘으면 칸을 키운다. 결과는 결정론적이다.
 */
export function halftoneField({ rect, cell, angle, coverage, origin }: HalftoneFieldOptions): string {
  let size = Math.max(2, cell);
  const estimate = (step: number) => ((rect.w + 2 * step) / step) * ((rect.h + 2 * step) / step);
  while (estimate(size) > HALFTONE_MAX_DOTS * 1.6) size *= 1.15;
  const [cx, cy] = origin ?? [rect.x + rect.w / 2, rect.y + rect.h / 2];
  const reach = Math.max(
    Math.hypot(rect.x - cx, rect.y - cy), Math.hypot(rect.x + rect.w - cx, rect.y - cy),
    Math.hypot(rect.x - cx, rect.y + rect.h - cy), Math.hypot(rect.x + rect.w - cx, rect.y + rect.h - cy),
  );
  const steps = Math.ceil((reach + size) / size);
  const dots: string[] = [];
  for (let i = -steps; i <= steps && dots.length < HALFTONE_MAX_DOTS; i += 1) {
    for (let j = -steps; j <= steps && dots.length < HALFTONE_MAX_DOTS; j += 1) {
      const [x, y] = rotatePoint([cx + i * size, cy + j * size], angle, [cx, cy]);
      if (x < rect.x || x > rect.x + rect.w || y < rect.y || y > rect.y + rect.h) continue;
      const percent = typeof coverage === "number" ? coverage : coverage((x - rect.x) / rect.w, (y - rect.y) / rect.h);
      const r = Math.min(coverageRadius(size, Math.max(0, Math.min(100, percent))), size * 0.6);
      if (r < 0.35) continue;
      dots.push(`M${num(x - r)} ${num(y)}a${num(r)} ${num(r)} 0 1 0 ${num(r * 2)} 0a${num(r)} ${num(r)} 0 1 0 ${num(-r * 2)} 0`);
    }
  }
  return dots.join("");
}
