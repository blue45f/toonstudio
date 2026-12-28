import { sampleBodySilhouette } from "./studio-vrm-body-silhouette";
import { measuredTorsoPanel } from "./studio-vrm-garment-detail-cut";
import { taperedLimbClearance, type LimbSegmentId } from "./studio-vrm-limb-profile";
import {
  buildGarmentParts, sanitizeWardrobeMetrics, wardrobeTorsoHeightRatio, type WardrobeBone, type WardrobeMetrics,
} from "./studio-vrm-wardrobe";

/** 실제 재단한 단면을 같은 높이의 몸통 단면과 비교한다. 측정하지 못하면 null을 반환한다. */
export function measuredTorsoClearanceM(
  itemId: string,
  metricsRaw: WardrobeMetrics,
  fit = 1,
  adjacentItemId?: string,
): number | null {
  const m = sanitizeWardrobeMetrics(metricsRaw);
  const silhouette = m.torso;
  if (!silhouette) return null;
  // 함께 입는 옷에 맞춰 진동을 재단한다. 안옷 품 제한은 겉옷의 보정값이 정해진 뒤에만 건다.
  const adjacent = adjacentItemId ? { itemId: adjacentItemId, effectiveFit: fit } : undefined;
  const parts = buildGarmentParts(itemId, m, fit, adjacent);
  let narrowest = Infinity;

  for (const part of parts) {
    const shell = measuredTorsoPanel(part);
    if (!shell) continue;
    const measuredShell = part.bone === "spine";

    // 파츠는 로컬 centerY를 중심으로 놓이므로, 링의 로컬 y를 그 오프셋만큼 되돌려야 실루엣과
    // 같은 높이를 가리킨다. 오프셋은 항상 up 축 위에 있다(torsoShell·skirtCone이 그렇게 만든다).
    const centerY = part.offset[0] * m.up[0] + part.offset[1] * m.up[1] + part.offset[2] * m.up[2];
    for (const ring of shell.profile) {
      if (shell.bodyTopY !== undefined && ring.y > shell.bodyTopY) continue;
      // 골반 부착 파츠의 로컬 높이는 hips 관절 기준이라 t로 옮기기 전에 spine 기준으로 맞춘다.
      const spineLocalY = ring.y + (part.torsoCenterY ?? (centerY - (measuredShell ? 0 : m.hipsToSpine)));
      // 목뼈를 지난 옷깃은 실측한 몸통의 범위를 벗어난다.
      if (measuredShell && spineLocalY > m.spineToNeck + 1e-6) continue;
      const body = sampleBodySilhouette(silhouette, wardrobeTorsoHeightRatio(m, spineLocalY));
      narrowest = Math.min(narrowest, ring.radius - Math.abs(body.centerX - (ring.centerX ?? 0)) - (measuredShell ? body.outerEllipse?.[0] ?? body.halfWidth : body.halfWidth));
    }
  }
  return Number.isFinite(narrowest) ? narrowest : null;
}

/** 팔다리 본 → 실측 세그먼트·쪽 매핑. 소매·바짓단 클리어런스 측정의 기준표다. */
const LIMB_BONE_SEGMENTS: Partial<Record<WardrobeBone, { segment: LimbSegmentId; side: "left" | "right" }>> = {
  leftUpperArm: { segment: "upperArm", side: "left" },
  rightUpperArm: { segment: "upperArm", side: "right" },
  leftLowerArm: { segment: "lowerArm", side: "left" },
  rightLowerArm: { segment: "lowerArm", side: "right" },
  leftUpperLeg: { segment: "upperLeg", side: "left" },
  rightUpperLeg: { segment: "upperLeg", side: "right" },
  leftLowerLeg: { segment: "lowerLeg", side: "left" },
  rightLowerLeg: { segment: "lowerLeg", side: "right" },
};

/** 소매와 바짓단의 안쪽 반경에서 같은 구간의 실제 팔다리 반경을 뺀 최솟값을 구한다. */
export function measuredLimbClearanceM(
  itemId: string,
  metricsRaw: WardrobeMetrics,
  fit = 1,
): number | null {
  const m = sanitizeWardrobeMetrics(metricsRaw);
  if (!m.limbs) return null;
  const parts = buildGarmentParts(itemId, m, fit);
  let narrowest = Infinity;

  for (const part of parts) {
    if (part.shape.kind !== "cylinder") continue;
    const mapping = LIMB_BONE_SEGMENTS[part.bone];
    if (!mapping) continue;
    const profile = m.limbs[mapping.side][mapping.segment];
    if (!profile) continue;
    const limb = m[mapping.segment][mapping.side];
    if (limb.len <= 0) continue;
    // 파츠 중심의 축 방향 좌표 ± 높이 절반이 덮는 구간이다. align이 축과 다르면(토러스 등)
    // 실린더가 아니므로 여기 오지 않는다.
    const axis = part.align ?? limb.axis;
    const along = part.offset[0] * axis[0] + part.offset[1] * axis[1] + part.offset[2] * axis[2];
    const fromS = Math.min(1, Math.max(0, (along - part.shape.h / 2) / limb.len));
    const toS = Math.min(1, Math.max(0, (along + part.shape.h / 2) / limb.len));
    narrowest = Math.min(narrowest, taperedLimbClearance(profile, fromS, toS, part.shape.rBottom, part.shape.rTop));
  }
  return Number.isFinite(narrowest) ? narrowest : null;
}
