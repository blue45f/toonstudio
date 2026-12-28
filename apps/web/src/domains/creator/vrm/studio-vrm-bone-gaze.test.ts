import { VRMLookAtBoneApplier, VRMUtils } from "@pixiv/three-vrm";
import { MathUtils } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { applyStudioBg3dLinkedCharacterState } from "../bg3d/studio-bg3d-shared-vrm-runtime";
import { EXPRESSION_PRESETS } from "../studio-pose-presets";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";

import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { prepareStudioVrmBoneGaze } from "./studio-vrm-expression-contours";
import { areStudioVrmLinkedExpressionsApplied } from "./studio-vrm-linked-appearance-check";
import { applyExpressionWeightsToVrm } from "./studio-vrm-poser-utils";
import { createStudioVrmSceneDocument, normalizeStudioVrmSceneDocument } from "./studio-vrm-scene-document";

import type { VRM } from "@pixiv/three-vrm";

async function subject() {
  const vrm = await loadBundledCharacter("sample.vrm");
  const manager = vrm.expressionManager;
  const look = vrm.lookAt;
  if (!manager || !look || !(look.applier instanceof VRMLookAtBoneApplier)) throw Error("루미의 시선 설정이 없습니다.");
  const left = vrm.humanoid.getRawBoneNode("leftEye");
  const right = vrm.humanoid.getRawBoneNode("rightEye");
  if (!left || !right) throw Error("루미의 양쪽 눈뼈가 필요합니다.");
  look.yaw = 4;
  look.pitch = 3;
  vrm.update(0);
  const eyes = [left, right];
  const before = eyes.map(eye => eye.quaternion.clone().normalize());
  const motion = () => eyes.map((eye, i) => {
    const base = before[i];
    if (!base) throw Error("시작 시선을 확인할 수 없습니다.");
    return MathUtils.radToDeg(eye.quaternion.clone().normalize().angleTo(base));
  });
  return { vrm, manager, look, motion, applier: look.applier };
}

function stage(vrm: VRM, expressions: Record<string, number>) {
  const scene = normalizeStudioVrmSceneDocument({ ...createStudioVrmSceneDocument(), expressions });
  const [source] = createStudioShared3dSceneSession([{ elementId: "actor", scene }]).characters;
  if (!source) throw Error("배경에 놓을 인물이 없습니다.");
  return applyStudioBg3dLinkedCharacterState(vrm, source);
}

describe("빈 시선 표정을 양쪽 눈뼈로 표현하는 인물", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("루미의 순수 표정을 무대에 놓고 체형을 재적용해도 시선이 누적되지 않는다", async () => {
    const { vrm, motion, look } = await subject();
    const preset = EXPRESSION_PRESETS.find(row => row.id === "xf_innocent");
    if (!preset) throw Error("순수 표정이 없습니다.");
    const weights = { ...preset.weights };
    try {
      expect(stage(vrm, weights)).toBe(false);
      expect(prepareStudioVrmBoneGaze(vrm)).toBe(true);
      expect(prepareStudioVrmBoneGaze(vrm)).toBe(false);
      for (let repeat = 0; repeat < 3; repeat += 1) {
        expect(stage(vrm, weights)).toBe(true);
        expect(areStudioVrmLinkedExpressionsApplied(vrm, weights)).toBe(true);
        for (const moved of motion()) expect(moved).toBeCloseTo(3.5, 4);
      }
      expect([look.yaw, look.pitch]).toEqual([4, 3]);
      expect(stage(vrm, {})).toBe(true);
      for (const moved of motion()) expect(moved).toBeCloseTo(0, 4);
    } finally {
      VRMUtils.deepDispose(vrm.scene);
    }
  });

  it("표정 목록 전체를 루미에 적용해 배경에서 다시 읽을 수 있다", async () => {
    const { vrm } = await subject();
    try {
      expect(prepareStudioVrmBoneGaze(vrm)).toBe(true);
      for (const preset of EXPRESSION_PRESETS) {
        expect(stage(vrm, { ...preset.weights }), preset.id).toBe(true);
      }
    } finally {
      VRMUtils.deepDispose(vrm.scene);
    }
  });

  it("모델별 눈 회전 한계를 지키고 네 방향의 합과 카메라를 같이 반영한다", async () => {
    const { vrm, look, motion, applier } = await subject();
    try {
      applier.rangeMapVerticalUp.inputMaxValue = 40;
      applier.rangeMapVerticalDown.inputMaxValue = 35;
      applier.rangeMapHorizontalInner.inputMaxValue = 70;
      applier.rangeMapHorizontalOuter.inputMaxValue = 50;
      expect(prepareStudioVrmBoneGaze(vrm)).toBe(true);
      const apply = vi.spyOn(applier, "applyYawPitch");
      for (const [name, yaw, pitch] of [
        ["lookLeft", 39, 3], ["lookRight", -31, 3], ["lookUp", 4, -14.5], ["lookDown", 4, 23],
      ] as const) {
        applyExpressionWeightsToVrm(vrm, { [name]: 0.5 });
        expect(apply).toHaveBeenLastCalledWith(yaw, pitch);
        for (const moved of motion()) expect(moved).toBeGreaterThan(1);
        expect(areStudioVrmLinkedExpressionsApplied(vrm, { [name]: 0.5 })).toBe(true);
      }
      look.yaw = 9;
      look.pitch = 4;
      applyExpressionWeightsToVrm(vrm, { lookLeft: 0.25, lookRight: 0.75, lookDown: 0.5 });
      expect(apply).toHaveBeenLastCalledWith(-26, 24);
      applyExpressionWeightsToVrm(vrm, {});
      expect(apply).toHaveBeenLastCalledWith(9, 4);
    } finally {
      VRMUtils.deepDispose(vrm.scene);
    }
  });

  it("회전이 불가능하거나 원래 표정 연결이 있는 모델에 빈 바인딩을 추가하지 않는다", async () => {
    const { vrm, manager, applier } = await subject();
    try {
      const raw = vi.spyOn(vrm.humanoid, "getRawBoneNode").mockReturnValueOnce(null);
      expect(prepareStudioVrmBoneGaze(vrm)).toBe(false);
      raw.mockRestore();
      const scale = applier.rangeMapVerticalUp.outputScale;
      applier.rangeMapVerticalUp.outputScale = 0;
      expect(prepareStudioVrmBoneGaze(vrm)).toBe(false);
      applier.rangeMapVerticalUp.outputScale = scale;
      const native = { applyWeight: vi.fn(), clearAppliedWeight: vi.fn() };
      manager.getExpression("lookRight")?.addBind(native);
      expect(prepareStudioVrmBoneGaze(vrm)).toBe(false);
      expect(manager.getExpression("lookRight")?.binds).toEqual([native]);
      expect(manager.getExpression("lookUp")?.binds).toHaveLength(0);
      applyExpressionWeightsToVrm(vrm, { lookUp: 0.3 });
      expect(areStudioVrmLinkedExpressionsApplied(vrm, { lookUp: 0.3 })).toBe(false);
    } finally {
      VRMUtils.deepDispose(vrm.scene);
    }
  });
});
