/**
 * PrintDefs 가 만든 무늬를 가리키는 이름. 그림은 `fill={printTone(id, "plate", 3)}` 처럼 쓴다.
 */

/** 선 굵기 네 단계(그림 좌표): 머리카락 · 선 · 굵은 선 · 붓. */
export const INK_WEIGHTS = { hair: 0.9, line: 1.6, bold: 2.6, brush: 4.4 } as const;
export type InkWeight = keyof typeof INK_WEIGHTS;

/** 망점 덮음률 다섯 단(%). */
export const PRINT_COVERAGE_STEPS = [10, 30, 50, 70, 90] as const;
export type PrintToneStep = 1 | 2 | 3 | 4 | 5;

/** 판 망점(15°)·먹 망점(45°). 망점 면에는 먹 가는 선 윤곽을 함께 둘러 가장자리를 세운다. */
export function printTone(id: string, ink: "plate" | "ink", step: PrintToneStep): string {
  return `url(#${id}-${ink === "plate" ? "p" : "k"}${step})`;
}

/** 밑그림 청색 연필 빗금 면(장식 — 상태를 혼자 말하지 않는다). */
export function printSketchHatch(id: string): string {
  return `url(#${id}-hs)`;
}

/** 밑그림 선의 칠감. 선은 이 무늬 칠감으로만 그린다(판·밑그림 색을 선 속성에 직접 쓰지 않는다). */
export function printSketchPaint(id: string): string {
  return `url(#${id}-sk)`;
}

/** 종이 결(먹 11% 티끌). */
export function printGrain(id: string): string {
  return `url(#${id}-gr)`;
}

/** 먹 화살촉 marker. */
export function printArrow(id: string): string {
  return `url(#${id}-arrow)`;
}

/** 망점 덮음률 → 점 반지름. 칸 넓이 c², 원 넓이 πr². */
export function coverageRadius(cell: number, percent: number): number {
  return cell * Math.sqrt(percent / 100 / Math.PI);
}
