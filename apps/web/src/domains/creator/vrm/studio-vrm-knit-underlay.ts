import { buildBodySilhouette, type BodySilhouette, type BodySilhouetteSample } from "./studio-vrm-body-silhouette";

import type { WardrobeMetrics, WardrobeSlot } from "./studio-vrm-wardrobe";

/**
 * 원본 상의가 가슴 피부를 대신하는 리그가 있다. 상의를 숨긴 후 그 품에 새 소매 여유를 또 더하면
 * 겨드랑이 폭이 팔을 덮는다. 가려질 옷의 단면과 위팔 관절 사이 폭을 함께 보고, 남는 표면은 보존한다.
 */
export function measureKnitUnderlay(
  dressed: BodySilhouette, exposed: readonly BodySilhouetteSample[], span: number,
): BodySilhouette | undefined {
  if (!Number.isFinite(span) || span <= 0 || !dressed.rings.length) return;
  // 가슴까지 이어지는 피부가 있거나, 가슴 아래와 목에서 확인할 수 있는 표면이 없으면 기존 실측을 따른다.
  if (exposed.some(s => s.t > 0.5 && s.t < 0.82)
    || !exposed.some(s => s.t <= 0.5) || !exposed.some(s => s.t >= 0.82)) return;
  const visible = buildBodySilhouette(exposed, dressed.rings.length);
  if (!visible || visible.rings.length !== dressed.rings.length) return;

  const ease = (t: number) => {
    const u = Math.max(0, Math.min(1, t));
    return u * u * (3 - 2 * u);
  };
  const rings = dressed.rings.map((ring, index) => {
    const inner = visible.rings[index];
    // 밑단과 목둘레의 실측에 단차 없이 잇는다. 쇄골에서는 어깨와 겹쳐 봉제할 폭을 남긴다.
    const weight = 0.89 * ease(Math.min((ring.t - 0.08) / 0.29, (0.965 - ring.t) / 0.215));
    const upper = ease((ring.t - 0.4) / 0.26);
    if (!weight || !inner) return ring;
    function fitRadius(outside: number, inside: number, shift: number, coverage: number) {
      const floor = Math.max(coverage * span, inside + Math.abs(shift));
      return outside - weight * Math.max(0, outside - floor);
    }
    const [w, d] = ring.outerEllipse ?? [ring.halfWidth, ring.halfDepth];
    const [innerW, innerD] = inner.outerEllipse ?? [inner.halfWidth, inner.halfDepth];
    const x = fitRadius(w, innerW, inner.centerX - ring.centerX, 0.533 + 0.098 * upper);
    const z = fitRadius(d, innerD, inner.centerZ - ring.centerZ, 0.393 + 0.071 * upper);
    if (x === w && z === d) return ring;
    return {
      ...ring, halfWidth: ring.halfWidth * x / w, halfDepth: ring.halfDepth * z / d,
      ...(ring.outerEllipse ? { outerEllipse: [x, z] as const } : {}),
    };
  });
  return rings.every((ring, i) => ring === dressed.rings[i]) ? undefined : { ...dressed, rings };
}

/** 원래 옷을 숨기면서 니트 한 겹만 입힐 때 보조 단면을 쓴다. */
export function usesKnitUnderlay(autoHide: boolean, top: string | undefined, outer: string | undefined): boolean {
  return autoHide && ((top === "sweater" && !outer) || (outer === "cardigan" && !top));
}

export function knitUnderlayMetrics(raw: WardrobeMetrics): WardrobeMetrics {
  if (!raw.knitUnderlay || raw.knitUnderlay === raw.torso) return raw;
  return { ...raw, originalTorso: raw.torso, torso: raw.knitUnderlay };
}

export function selectKnitMetrics(
  raw: WardrobeMetrics, autoHide: boolean, top: string | undefined, outer: string | undefined,
): WardrobeMetrics {
  return usesKnitUnderlay(autoHide, top, outer) ? knitUnderlayMetrics(raw) : raw;
}

/** 니트의 품이 바뀌어도 치마의 물리 계산과 신발 메시가 같은 실측을 계속 참조한다. */
export function wardrobeMetricsBySlot(
  measured: WardrobeMetrics, upper: WardrobeMetrics,
): Readonly<Record<WardrobeSlot, WardrobeMetrics>> {
  return { top: upper, outer: upper, bottom: measured, shoes: measured };
}
