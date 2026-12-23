import { VRMUtils } from "@pixiv/three-vrm";
import { describe, expect, it } from "vitest";

import { EXTRA_POSE_PRESETS } from "../../src/domains/creator/studio-pose-presets";
import { loadBundledCharacter, lowestShownHeight } from "../../src/domains/creator/vrm/studio-vrm-bundled-character.test-fixture";
import { applyPoserVisualState, POSE_PRESETS } from "../../src/domains/creator/vrm/studio-vrm-poser-utils";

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
});
