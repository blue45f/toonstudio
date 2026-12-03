import { describe, expect, it } from "vitest";

import { characterBodyLayer, readCharacterBodyLayer } from "../character-platform/application/character-document-body";
import { createAvatarForgeState, parseAvatarForgeState } from "../vrm/studio-vrm-avatar-forge";
import { STUDIO_VRM_BODY_SHAPE_KEYS } from "../vrm/studio-vrm-body-shape-core";
import { STUDIO_VRM_BODY_MATRIX_JOINT_AXES } from "../vrm/studio-vrm-body-matrix-authoring";
import { STUDIO_VRM_PROPORTION_KEYS } from "../vrm/studio-vrm-proportion-core";
import { deserializeFullVrmState, serializeFullVrmState } from "../vrm/studio-vrm-poser-utils";
import { commitStudioVrmFullStateHistoryTransaction, createStudioVrmFullStateHistory, stepStudioVrmFullStateHistory } from "../vrm/studio-vrm-state-history";
import { applyBodyMatrixEdit, createDefaultBodyAndHairState, currentBodyMatrix } from "./studio-webtoon-21-body-and-3part-hair";

describe("셰이퍼의 체형 매트릭스", () => {
  const initial = createAvatarForgeState();
  const tall = parseAvatarForgeState({ ...initial, legacyHipWidth: 1.08, proportions: { ...initial.proportions, overallHeight: 1.25, armLength: 1.1 } });
  const draft = createDefaultBodyAndHairState();

  it("아무 조절도 하지 않은 원본에서 중립으로 돌아오면 기존 프리셋을 유지한다", () => {
    expect(applyBodyMatrixEdit(initial, draft)).toBe(initial);
  });

  it("지원하는 각 조절점은 기존 체형에서 해당 비율만 바꾼다", () => {
    for (const axis of STUDIO_VRM_BODY_SHAPE_KEYS) {
      const next = applyBodyMatrixEdit(tall, { ...draft, sliderOffsets: { [axis]: 0.5 } });
      expect(next.proportions).toEqual({ ...tall.proportions, bodyShape: { [axis]: 0.5 } });
    }
    for (const axis of STUDIO_VRM_BODY_MATRIX_JOINT_AXES) {
      const next = applyBodyMatrixEdit(tall, { ...draft, sliderOffsets: { [axis]: 0.5 } });
      const expected = {
        height: { overallHeight: 1.34 }, headBodyRatio: { headBodyRatio: 0.875 }, headScale: { headBodyRatio: 1.06 },
        neckLength: { neckLength: 1.12 }, shoulderWidth: { shoulderWidth: 1.11 }, torsoLength: { torsoLength: 1.08 },
        legLength: { legLength: 1.11 }, armLength: { armLength: 1.19 }, handFootScale: { handScale: 1.1, footScale: 1.09 },
      }[axis];
      const target = { ...tall.proportions, ...expected };
      for (const key of STUDIO_VRM_PROPORTION_KEYS) expect(next.proportions[key]).toBeCloseTo(target[key], 9);
      expect(next.legacyHipWidth).toBe(tall.legacyHipWidth);
    }
  });

  it("둘레가 없는 이전 V3 원고의 관절과 호스트 둘레를 보존하고 새 원고의 중립값은 명시적으로 복원한다", () => {
    const current = parseAvatarForgeState({ ...tall, presetId: "academy-6.5", proportions: { ...tall.proportions, bodyShape: { hipDepth: 0.6 } } });
    const neutralLayer = characterBodyLayer(tall);
    const legacy = { ...neutralLayer, measurements: Object.fromEntries(Object.entries(neutralLayer.measurements)
      .filter(([key]) => !key.startsWith("shape."))) };
    expect(readCharacterBodyLayer(legacy, current).proportions.bodyShape).toEqual({ hipDepth: 0.6 });
    expect(readCharacterBodyLayer(neutralLayer, current)).toEqual(tall);
    expect(readCharacterBodyLayer(characterBodyLayer(current), tall)).toEqual(current);
  });

  it("원고 저장과 되돌리기·다시 실행을 거쳐도 수동 키와 매트릭스 편집값이 유지된다", () => {
    const next = applyBodyMatrixEdit(tall, { ...draft, sliderOffsets: { neckLength: 0.05 } });
    const before = serializeFullVrmState({ modelId: "sample-vrm", avatarForge: tall });
    const after = serializeFullVrmState({ modelId: "sample-vrm", avatarForge: next });
    const history = commitStudioVrmFullStateHistoryTransaction(createStudioVrmFullStateHistory(), before, after, "sample-vrm");
    const undo = stepStudioVrmFullStateHistory(history, -1, "sample-vrm");
    expect(parseAvatarForgeState(undo.snapshot?.avatarForge)).toEqual(tall);
    const redo = stepStudioVrmFullStateHistory(undo.history, 1, "sample-vrm");
    const restored = parseAvatarForgeState(deserializeFullVrmState(JSON.parse(JSON.stringify(redo.snapshot)))?.avatarForge);
    expect(restored.proportions).toMatchObject({ overallHeight: 1.25, armLength: 1.1, neckLength: 1.012 });
    expect(currentBodyMatrix(restored)?.sliderOffsets).toEqual({ neckLength: 0.05 });
    const reset = applyBodyMatrixEdit(restored, draft);
    expect(reset.proportions).toEqual(tall.proportions);
  });

  it("다른 도구가 바꾼 비율을 기준으로 다시 시작하고 조절 한계에서도 원래 값으로 돌아온다", () => {
    const neck = applyBodyMatrixEdit(tall, { ...draft, sliderOffsets: { neckLength: 1 } });
    const manual = { ...neck, proportions: { ...neck.proportions, handScale: 1.58 } };
    expect(currentBodyMatrix(manual)).toBeUndefined();
    const capped = applyBodyMatrixEdit(manual, { ...draft, sliderOffsets: { handFootScale: 1 } });
    expect(capped.proportions.handScale).toBe(1.6);
    expect(applyBodyMatrixEdit(capped, draft).proportions).toEqual(manual.proportions);
  });
});
