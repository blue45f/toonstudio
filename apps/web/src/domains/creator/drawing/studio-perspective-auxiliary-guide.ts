import {
  buildPerspectiveAuxiliarySegments,
  perspectiveVanishingPoints,
  type GuideLine,
  type GuidePoint,
  type PerspectiveGuide,
} from "./studio-perspective-geometry";

/** 보조 원호·방사선의 중심과 지름. 소실점과 같은 좌표를 쓴다. */
export function perspectiveAuxiliaryFrame(guide: PerspectiveGuide, centerOverride?: GuidePoint): {
  readonly center: GuidePoint;
  readonly span: number;
} | null {
  if (guide.auxiliaryKind !== "concentric" && guide.auxiliaryKind !== "radial") return null;
  const points = perspectiveVanishingPoints(guide);
  if (points.length === 0 || points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) return null;
  const center = centerOverride ?? {
    x: points.reduce((sum, point) => sum + point.x / points.length, 0),
    y: points.reduce((sum, point) => sum + point.y / points.length, 0),
  };
  if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) return null;
  let span = 0;
  for (const point of points) {
    span = Math.max(span, Math.hypot(point.x - center.x, point.y - center.y) * 2);
  }
  if (!Number.isFinite(span)) return null;
  if (span < 16) span = 240;
  return { center, span };
}

/** 소실점 격자에 동심원·방사 보조선을 붙인다. 보조가 없으면 그대로 둔다. */
export function appendPerspectiveAuxiliarySegments(
  segments: GuideLine[],
  guide: PerspectiveGuide,
  canvas: { readonly width: number; readonly height: number },
  centerOverride?: GuidePoint,
): void {
  const frame = perspectiveAuxiliaryFrame(guide, centerOverride);
  if (!frame || !guide.auxiliaryKind || guide.auxiliaryKind === "none") return;
  segments.push(...buildPerspectiveAuxiliarySegments({
    canvas,
    kind: guide.auxiliaryKind,
    center: frame.center,
    ringStep: frame.span / 5,
  }));
}
