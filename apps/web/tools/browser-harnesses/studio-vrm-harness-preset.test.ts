import { VRMUtils } from "@pixiv/three-vrm";
import { describe, expect, it } from "vitest";

import { EXTRA_POSE_PRESETS } from "../../src/domains/creator/studio-pose-presets";
import { STUDIO_VRM_BASE_ROTATION_Y_KEY } from "../../src/domains/creator/vrm/studio-vrm-asset-runtime";
import { findStudioVrmBodySpotInPose } from "../../src/domains/creator/vrm/studio-vrm-body-spots";
import { loadBundledCharacter, lowestShownHeight } from "../../src/domains/creator/vrm/studio-vrm-bundled-character.test-fixture";
import { createStudioVrmHandPose } from "../../src/domains/creator/vrm/studio-vrm-hand-poses";
import { fitStudioVrmHandPresetEdits } from "../../src/domains/creator/vrm/studio-vrm-hand-preset-contact";
import { applyPoserVisualState, POSE_PRESETS } from "../../src/domains/creator/vrm/studio-vrm-poser-utils";
import { handSkinDistance } from "../../src/domains/creator/vrm/studio-vrm-skin-distance.test-fixture";

import { prepareStudioVrmHarnessPreset } from "./studio-vrm-harness-preset";

describe.each(["sample.vrm", "AliciaSolid.vrm"])("검수용 %s 모델의 프리셋", (file) => {
  it("일반·점프·무릎 꿇기 자세를 실제 모델 바닥 높이에 맞춘다", async () => {
    const vrm = await loadBundledCharacter(file);
    try {
      for (const id of ["default", "jump", "xp_kneel"]) {
        const preset = [...POSE_PRESETS, ...EXTRA_POSE_PRESETS].find((pose) => pose.id === id)!;
        expect(preset).toBeDefined();
        const prepared = prepareStudioVrmHarnessPreset(vrm, preset);
        expect(Number.isFinite(prepared.yOffset)).toBe(true);
        applyPoserVisualState(vrm, prepared);
        expect(lowestShownHeight(vrm), id).toBeCloseTo(preset.clearanceM ?? 0, 3);
      }
    } finally {
      VRMUtils.deepDispose(vrm.scene);
    }
  });

  it("카드의 손하트만 체형에 맞추고 검수자가 지정한 손가락은 그대로 촬영한다", async () => {
    const vrm = await loadBundledCharacter(file);
    try {
      const preset = EXTRA_POSE_PRESETS.find(({ id }) => id === "xp_finger_heart")!;
      const prepared = prepareStudioVrmHarnessPreset(vrm, preset);
      const heart = fitStudioVrmHandPresetEdits(vrm, "right", "fingerHeart", createStudioVrmHandPose("right", "fingerHeart"));
      expect(prepared.bones.rightThumbMetacarpal?.rotation).toEqual(heart.rightThumbMetacarpal);
      expect(prepared.bones.rightIndexProximal?.rotation).toEqual(heart.rightIndexProximal);
      const adjusted = { ...preset.bones, rightIndexProximal: { rotation: [0, 0.08, 0.3] as const } };
      expect(prepareStudioVrmHarnessPreset(vrm, preset, adjusted).bones.rightIndexProximal).toEqual(adjusted.rightIndexProximal);
    } finally {
      VRMUtils.deepDispose(vrm.scene);
    }
  });

  it("손을 몸에 대는 자세는 편집기에서 고를 때처럼 손을 그 자리에 댄다", async () => {
    const vrm = await loadBundledCharacter(file);
    // 도구는 앱과 달리 정면을 적어 두지 않고 캐릭터를 불러온다.
    delete vrm.scene.userData[STUDIO_VRM_BASE_ROTATION_Y_KEY];
    try {
      applyPoserVisualState(vrm, prepareStudioVrmHarnessPreset(vrm, EXTRA_POSE_PRESETS.find(({ id }) => id === "xp_hold_heart")!));
      vrm.scene.updateMatrixWorld(true);
      expect(handSkinDistance(vrm, "leftHand", findStudioVrmBodySpotInPose(vrm, vrm, "chest", "leftHand")!)).toBeLessThan(3);
    } finally {
      VRMUtils.deepDispose(vrm.scene);
    }
  });
});
