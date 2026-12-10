/**
 * 단계 글리프(160×120)를 그리는 재료. 선은 먹 세 굵기, 판은 망점 면에만.
 * 64px(폰)로 줄어도 굵은 먹이 1.4px 남도록 그림 좌표 굵기를 정했다.
 */
import { printTone } from "../core/print-tone";
import type { PrintToneStep } from "../core/print-tone";

export const INK = "var(--print-ink)";
export const PAPER = "var(--print-paper)";

/** 가는 선 · 선 · 굵은 먹. */
export const GW = { hair: 1.4, line: 2.2, bold: 3.6 } as const;

export function plateTone(defsId: string, step: PrintToneStep = 4): string {
  return printTone(defsId, "plate", step);
}

export function inkTone(defsId: string, step: PrintToneStep = 2): string {
  return printTone(defsId, "ink", step);
}

export function line(width: number) {
  return { fill: "none", stroke: INK, strokeWidth: width, strokeLinecap: "round", strokeLinejoin: "round" } as const;
}

/** 붓 획 — 양 끝이 빠지고 가운데가 굵은 채움 도형. bend 는 획이 휘는 쪽(+/−). */
export function taper(x1: number, y1: number, x2: number, y2: number, width: number, bend = 0): string {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const length = Math.hypot(x2 - x1, y2 - y1) || 1;
  const nx = -(y2 - y1) / length;
  const ny = (x2 - x1) / length;
  const cx = mx + nx * bend;
  const cy = my + ny * bend;
  const f = (value: number) => Math.round(value * 10) / 10;
  return `M${f(x1)} ${f(y1)}Q${f(cx + nx * width)} ${f(cy + ny * width)} ${f(x2)} ${f(y2)}Q${f(cx - nx * width)} ${f(cy - ny * width)} ${f(x1)} ${f(y1)}Z`;
}
