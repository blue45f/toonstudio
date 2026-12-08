import type { GuidePoint, PerspectiveGuide } from "./studio-perspective-guide";

function isFinitePoint(point: GuidePoint | undefined): point is GuidePoint {
  return (
    point !== undefined &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.y)
  );
}

/**
 * kind↔소실점 정합을 강제한다.
 * - one-point: left 만 남긴다. left 가 없고 right 가 있으면 right 를 승격한다.
 * - two-point: vertical 을 버린다. 소실점이 하나뿐이면 one-point 로 내린다.
 * - three-point: vertical 이 없으면 two-point 로 내린다(없는 점을 지어내지 않는다).
 * - 유효한 소실점이 하나도 없으면 null.
 * horizonAngle 이 비유효면 0으로 둔다.
 */
export function normalizePerspectiveGuide(
  guide: PerspectiveGuide,
): PerspectiveGuide | null {
  const left = isFinitePoint(guide.left) ? guide.left : undefined;
  const right = isFinitePoint(guide.right) ? guide.right : undefined;
  const vertical = isFinitePoint(guide.vertical) ? guide.vertical : undefined;
  const horizonAngle = Number.isFinite(guide.horizonAngle) ? guide.horizonAngle : 0;
  const auxiliaryKind = guide.auxiliaryKind;
  const base = auxiliaryKind === "none" || auxiliaryKind === "concentric" || auxiliaryKind === "radial"
    ? { horizonAngle, auxiliaryKind }
    : { horizonAngle };

  if (guide.kind === "one-point") {
    const only = left ?? right ?? vertical;
    if (!only) return null;
    return { ...base, kind: "one-point", left: only };
  }
  if (guide.kind === "two-point") {
    if (left && right) return { ...base, kind: "two-point", left, right };
    const only = left ?? right ?? vertical;
    if (!only) return null;
    return { ...base, kind: "one-point", left: only };
  }
  // three-point
  if (left && right && vertical) {
    return { ...base, kind: "three-point", left, right, vertical };
  }
  if (left && right) return { ...base, kind: "two-point", left, right };
  const only = left ?? right ?? vertical;
  if (!only) return null;
  return { ...base, kind: "one-point", left: only };
}

