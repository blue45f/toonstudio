import { round2 } from "./studio-thumbnail-transform";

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

/**
 * 둘레의 모양을 지키며 좌표를 `limit`쌍 이하로 추린다. 서로 가까운 점부터 버리므로, 구멍으로 건너뛰는 자리처럼 멀리 떨어진 점은 남는다.
 */
export function sketchOutline(points: number[], limit: number): number[] {
  if (points.length <= limit * 2) return points;
  for (let gap = 2; gap <= 512; gap *= 2) {
    const kept = points.slice(0, 2);
    let [fromX = 0, fromY = 0] = kept;
    // 한도를 넘으면 바로 더 성긴 간격으로 넘어간다.
    for (let index = 2; index + 1 < points.length && kept.length <= limit * 2; index += 2) {
      const x = points[index]!, y = points[index + 1]!;
      if ((x - fromX) ** 2 + (y - fromY) ** 2 >= gap * gap) {
        kept.push(x, y);
        fromX = x;
        fromY = y;
      }
    }
    if (kept.length <= limit * 2) return kept;
  }
  return downsamplePoints(points, limit);
}

/** [x,y,...] → SVG points 속성 문자열("x,y x,y"). */
export function pointsToSvg(points: number[]): string {
  const parts: string[] = [];
  for (let i = 0; i + 1 < points.length; i += 2) {
    parts.push(`${round2(points[i] ?? 0)},${round2(points[i + 1] ?? 0)}`);
  }
  return parts.join(" ");
}

/** [x,y,...] 플랫 배열의 바운딩 박스. */
export function flatPointsBounds(points: number[]): { x: number; y: number; w: number; h: number } {
  if (points.length < 2) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = points[0] ?? 0;
  let minY = points[1] ?? 0;
  let maxX = minX;
  let maxY = minY;
  for (let i = 2; i + 1 < points.length; i += 2) {
    const x = points[i] ?? 0;
    const y = points[i + 1] ?? 0;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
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
  return lines
    .filter(({ length }) => length >= 4)
    .map((own) => downsamplePoints(own, share).reduce((path, value, index) => `${path}${index === 0 ? "M" : index === 2 ? " L" : " "}${round2(value)}`, ""))
    .join(" ");
}
