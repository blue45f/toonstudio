import type { StageArtworkGripGeometry } from "./studio-stage-artwork-grip-geometry";

/** 원화의 실제 폭·높이·두께와 쥐는 면을 확인한다. 메뉴와 손가락 계산에 같은 기준을 쓴다. */
export function stageVrmArtworkPlate(geometry: StageArtworkGripGeometry, worldScale: number) {
  const { plate } = geometry;
  const scale = geometry.scale * worldScale;
  if (geometry.kind !== "phone" || !plate || !(plate.top > plate.bottom) || plate.rows.length < 2
    || !(scale >= 0.72 && scale <= 1.35) || !(worldScale > 0)
    || !(geometry.height * worldScale >= 0.09 && geometry.height * worldScale <= 0.25)
    || !(geometry.depth > 0 && geometry.depth / geometry.scale <= 0.015)) return null;
  return plate;
}
