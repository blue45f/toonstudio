/** 썸네일에서 보이는 최소 선 두께를 적용한다. 그리지 않는 획은 0으로 둔다. */
export function clampThumbStroke(width: number, minStroke: number): number {
  if (!Number.isFinite(width) || width <= 0) return 0;
  return Math.max(width, minStroke);
}

/** 양 끝점을 보존하며 썸네일에 그릴 좌표 쌍을 균등하게 추린다. */
export function downsamplePoints(points: number[], maxPoints = 24): number[] {
  const n = Math.floor(points.length / 2);
  if (n <= maxPoints) return points.slice(0, n * 2);
  const out: number[] = [];
  const step = (n - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.round(i * step) * 2;
    out.push(points[idx] ?? 0, points[idx + 1] ?? 0);
  }
  return out;
}

/** 여러 선을 묶은 획 하나에서 썸네일에 그릴 좌표 쌍의 수. 선이 많으면 선마다 양 끝만 남는다. */
const LIFTED_STROKE_POINTS = 96;

/**
 * 여러 선을 묶은 획의 SVG 경로. 묶은 획이 아니면 null이다. 캡슐 윤곽의 획은 필압이 0인 두 점 사이를 그리지 않으므로, 그 사이를 이으면 원고에 없는 선이
 * 생긴다.
 */
export function liftedStrokePath(points: readonly number[], pressures: readonly number[] | undefined): string | null {
  if (pressures === undefined) return null;
  const lines: number[][] = [];
  let line: number[] = [];
  for (let index = 0; 2 * index + 1 < points.length; index += 1) {
    if (index > 0 && pressures[index] === 0 && pressures[index - 1] === 0) {
      lines.push(line);
      line = [];
    }
    line.push(points[2 * index]!, points[2 * index + 1]!);
  }
  if (lines.length === 0) return null;
  lines.push(line);
  const share = Math.max(2, Math.floor(LIFTED_STROKE_POINTS / lines.length));
  const round = (value: number): number => Math.round(value * 100) / 100;
  return lines
    .filter(({ length }) => length >= 4)
    .map((own) => downsamplePoints(own, share).reduce((path, value, index) => `${path}${index === 0 ? "M" : index === 2 ? " L" : " "}${round(value)}`, ""))
    .join(" ");
}
