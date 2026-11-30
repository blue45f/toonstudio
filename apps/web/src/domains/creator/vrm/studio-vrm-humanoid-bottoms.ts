/**
 * 생성 휴머노이드의 **하의 셸** — 허리에서 엉덩이 아래까지 몸에 붙는 기본 하의.
 *
 * 몸통 로프트보다 옷 두께만큼 바깥에 놓고 몸통과 같은 hips→spine 가중치를 준다. 치마도 이 셸의 위 링
 * (허리·엉덩이·엉덩이 아래)을 그대로 이어 받아 허리~엉덩이 실루엣이 기본 하의와 같다.
 */

import {
  STUDIO_VRM_TORSO_SEGMENTS,
  studioVrmBodyUnit,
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

export function buildStudioVrmBottomsShell(rig: StudioVrmRig): SurfaceBuilder {
  const builder = new SurfaceBuilder();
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
