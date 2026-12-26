import { clipGuideLineToCanvas, type GuideLine, type GuidePoint, type PerspectiveGuide } from "./studio-perspective-geometry";

export interface CurvilinearCircle {
  readonly center: GuidePoint;
  readonly radius: number;
}

/** 세 점이 한 원 위에 있으면 그 원. 한 직선 위면 null이다. */
export function circleThroughThreePoints(
  a: GuidePoint,
  b: GuidePoint,
  p: GuidePoint,
): CurvilinearCircle | null {
  const midAb = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const midAp = { x: (a.x + p.x) / 2, y: (a.y + p.y) / 2 };
  const ab = { x: b.x - a.x, y: b.y - a.y };
  const ap = { x: p.x - a.x, y: p.y - a.y };
  const dirAb = { x: -ab.y, y: ab.x };
  const dirAp = { x: -ap.y, y: ap.x };
  const det = dirAb.x * dirAp.y - dirAb.y * dirAp.x;
  if (Math.abs(det) < 1e-6) return null;
  const dx = midAp.x - midAb.x;
  const dy = midAp.y - midAb.y;
  const step = (dx * dirAp.y - dy * dirAp.x) / det;
  const center = { x: midAb.x + step * dirAb.x, y: midAb.y + step * dirAb.y };
  const radius = Math.hypot(center.x - a.x, center.y - a.y);
  if (!(radius > 1e-3) || !Number.isFinite(radius)) return null;
  return { center, radius };
}

/** 점을 원 둘레의 가장 가까운 자리로 옮긴다. */
export function projectPointOntoCircle(point: GuidePoint, circle: CurvilinearCircle): GuidePoint {
  const dx = point.x - circle.center.x;
  const dy = point.y - circle.center.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) return { x: circle.center.x + circle.radius, y: circle.center.y };
  return {
    x: circle.center.x + (dx / length) * circle.radius,
    y: circle.center.y + (dy / length) * circle.radius,
  };
}

const ARC_SCALES = [-3, -1.5, -0.75, 0, 0.75, 1.5, 3] as const;
const ARC_STEPS = 24;

/**
 * 두 소실점을 함께 지나는 원호와, 그 둘을 잇는 직선을 보조선으로 만든다.
 * 소실점이 둘보다 적으면 입력을 그대로 돌려준다.
 */
export function appendCurvilinearGuideSegments(
  segments: GuideLine[],
  guide: PerspectiveGuide,
  canvas: { readonly width: number; readonly height: number },
): GuideLine[] {
  if ((guide.curveFamily !== true && guide.auxiliaryKind !== "curvilinear") || !guide.left || !guide.right) return segments;
  const a = guide.left;
  const b = guide.right;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const span = Math.hypot(dx, dy);
  if (!(span > 8) || !(canvas.width > 0) || !(canvas.height > 0)) return segments;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const nx = -dy / span;
  const ny = dx / span;
  const half = span / 2;
  const extra: GuideLine[] = [];
  const push = (line: GuideLine): void => {
    const clipped = clipGuideLineToCanvas(line, canvas);
    if (clipped) extra.push(clipped);
  };
  push({
    from: { x: a.x - dx, y: a.y - dy },
    to: { x: b.x + dx, y: b.y + dy },
    family: "auxiliary",
  });
  for (const scale of ARC_SCALES) {
    const center = { x: mid.x + nx * half * scale, y: mid.y + ny * half * scale };
    const radius = Math.hypot(center.x - a.x, center.y - a.y);
    let prev: GuidePoint = { x: center.x + radius, y: center.y };
    for (let step = 1; step <= ARC_STEPS; step += 1) {
      const angle = (step / ARC_STEPS) * Math.PI * 2;
      const next = {
        x: center.x + radius * Math.cos(angle),
        y: center.y + radius * Math.sin(angle),
      };
      push({ from: prev, to: next, family: "auxiliary" });
      prev = next;
    }
  }
  return extra.length > 0 ? [...segments, ...extra] : segments;
}
