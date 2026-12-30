/**
 * 생성 휴머노이드의 **하의 셸** — 허리에서 엉덩이 아래까지 몸에 붙는 기본 하의.
 *
 * 몸통 로프트보다 옷 두께만큼 바깥에 놓고 몸통과 같은 hips→spine 가중치를 준다. 치마도 이 셸의 위 링
 * (허리·엉덩이·엉덩이 아래)을 그대로 이어 받아 허리~엉덩이 실루엣이 기본 하의와 같다.
 */

import {
  STUDIO_VRM_TORSO_SEGMENTS,
  studioVrmBodyUnit,
  studioVrmLegStops,
  studioVrmTorsoAnchors,
  studioVrmTorsoSkin,
  type StudioVrmTorsoProfile,
} from "./studio-vrm-humanoid-body-frame";
import { addLoft, SurfaceBuilder, verticalRing } from "./studio-vrm-humanoid-mesh-geometry";

import type { StudioVrmRig } from "./studio-vrm-humanoid-rig";

/** 하의 셸의 옷 두께(몸 단위 비율). */
export const STUDIO_VRM_BOTTOMS_THICKNESS = 0.008;

/** 하의 셸의 단면 — 허리 → 엉덩이 → 엉덩이 아래 → 밑단. 높이는 이 체형의 몸통 앵커에서 정한다. */
export function studioVrmBottomsShellProfiles(rig: StudioVrmRig): readonly StudioVrmTorsoProfile[] {
  const { h, hipsY, waistY } = studioVrmTorsoAnchors(rig);
  return [
    [waistY + 0.012 * h, 0.082, 0.07, 2.35],
    [hipsY + 0.025 * h, 0.101, 0.082, 2.24],
    [hipsY - 0.045 * h, 0.116, 0.096, 2.12],
    [hipsY - 0.118 * h, 0.128, 0.108, 2.04],
  ];
}

export function buildStudioVrmBottomsShell(rig: StudioVrmRig, closed = false): SurfaceBuilder {
  const builder = new SurfaceBuilder(closed);
  const { h } = studioVrmTorsoAnchors(rig);
  const unit = studioVrmBodyUnit(rig);
  const thickness = STUDIO_VRM_BOTTOMS_THICKNESS * unit;
  const profiles = studioVrmBottomsShellProfiles(rig);
  addLoft(builder, profiles.map(([y, rx, rz, exponent], index) => {
    const base = verticalRing([0, y, 0], rx * unit + thickness, rz * unit + thickness, studioVrmTorsoSkin(rig, y, h), index / (profiles.length - 1), exponent);
    return base;
  }), { segments: STUDIO_VRM_TORSO_SEGMENTS });
  return builder;
}

/** The default action outfit bends at the same knees as the body. Keep the skirt rig independent. */
export function buildWebtoonTrousers(rig: StudioVrmRig): SurfaceBuilder {
  const builder = new SurfaceBuilder(true);
  const { hipsY, h } = studioVrmTorsoAnchors(rig);
  const unit = studioVrmBodyUnit(rig);
  const rise = studioVrmBottomsShellProfiles(rig).slice(0, 3);
  const waist = rise.map(([y, rx, rz, exponent], index) =>
    verticalRing([0, y, 0], (rx + 0.007) * unit, (rz + 0.007) * unit,
      studioVrmTorsoSkin(rig, y, h), index / 3, exponent));
  waist.push(verticalRing([0, hipsY - 0.084 * h, 0], 0.096 * unit, 0.078 * unit,
    studioVrmTorsoSkin(rig, hipsY - 0.084 * h, h), 1, 2.1));
  addLoft(builder, waist, { segments: STUDIO_VRM_TORSO_SEGMENTS, uvRect: [0, 0.7, 1, 1] });
  for (const side of [1, -1] as const) {
    const x = rig.worldRest[side > 0 ? "leftUpperLeg" : "rightUpperLeg"][0];
    const stops = studioVrmLegStops(rig, side);
    const leg = stops.map(([y, rx, rz, skin], index) => {
      const progress = index / (stops.length - 1);
      const ease = 0.005 + 0.005 * progress;
      return verticalRing([x, y, 0], (rx + ease) * unit, (rz + ease) * unit, skin, progress, 2.25);
    });
    addLoft(builder, leg, { segments: 16, uvRect: side > 0 ? [0, 0, 0.49, 0.68] : [0.51, 0, 1, 0.68] });
  }
  return builder;
}
