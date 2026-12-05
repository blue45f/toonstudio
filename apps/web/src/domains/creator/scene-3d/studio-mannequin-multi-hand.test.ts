import { describe, expect, it } from "vitest";

import {
  applyStudioMannequinHandPresetToTargets,
  replaceFigureHandsPlan,
  createStudioMannequinMultiHandSelection,
  resolveStudioMannequinMultiHandTargets,
  STUDIO_MANNEQUIN_MULTI_HAND_TARGET_LABELS,
  toggleStudioMannequinMultiHandTarget,
} from "./studio-mannequin-multi-hand";
import { getStudioMannequinHandPreset } from "./studio-mannequin-hand-presets";

describe("studio-mannequin-multi-hand — 다중 손 동시 조절", () => {
  it("기본 선택은 주인공 오른손 하나다", () => {
    expect([...createStudioMannequinMultiHandSelection()]).toEqual(["lead-right"]);
  });

  it("토글로 손 모델을 더하고 빼며, 마지막 1개는 남긴다", () => {
    const base = createStudioMannequinMultiHandSelection(["lead-right"]);
    const added = toggleStudioMannequinMultiHandTarget(base, "partner-left");
    expect([...added].sort()).toEqual(["lead-right", "partner-left"]);
    const removed = toggleStudioMannequinMultiHandTarget(added, "partner-left");
    expect([...removed]).toEqual(["lead-right"]);
    expect(toggleStudioMannequinMultiHandTarget(removed, "lead-right")).toBe(removed);
  });

  it("상대가 없으면 상대 손은 적용 대상에서 빠진다", () => {
    const selection = createStudioMannequinMultiHandSelection([
      "lead-left",
      "lead-right",
      "partner-left",
      "partner-right",
    ]);
    expect(resolveStudioMannequinMultiHandTargets(selection, false)).toEqual([
      "lead-left",
      "lead-right",
    ]);
    expect(resolveStudioMannequinMultiHandTargets(selection, true)).toEqual([
      "lead-left",
      "lead-right",
      "partner-left",
      "partner-right",
    ]);
  });

  it("손 모델마다 한글 이름을 가진다", () => {
    expect(STUDIO_MANNEQUIN_MULTI_HAND_TARGET_LABELS["lead-left"]).toBe("주인공 왼손");
    expect(STUDIO_MANNEQUIN_MULTI_HAND_TARGET_LABELS["partner-right"]).toBe("상대 오른손");
  });

  it("프리셋을 고른 손마다 적용하고, 미러는 오른손 대상에만 반사한다", () => {
    const preset = getStudioMannequinHandPreset("point");
    if (!preset) throw new Error("가리키기 프리셋이 없다");
    const applied = applyStudioMannequinHandPresetToTargets(
      preset,
      ["lead-left", "lead-right", "partner-right"],
      true,
    );
    expect(applied.map((entry) => entry.target)).toEqual([
      "lead-left",
      "lead-right",
      "partner-right",
    ]);
    expect(applied[0].angles.leftHand).toEqual(preset.wrist);
    // 미러: 오른손 대상은 왼손 프리셋을 반사한 손목 각도를 받는다.
    expect(applied[1].angles.rightHand?.[1]).toBeCloseTo(-preset.wrist[1]);
    expect(applied[2].angles.rightHand?.[1]).toBeCloseTo(-preset.wrist[1]);
    for (const entry of applied) {
      expect(entry.curl).toEqual(preset.curl);
      expect(entry.splayDeg).toEqual(preset.splayDeg);
    }
  });

  it("미러를 끄면 모든 손에 원래 손목 각도를 싣는다", () => {
    const preset = getStudioMannequinHandPreset("point");
    if (!preset) throw new Error("가리키기 프리셋이 없다");
    const applied = applyStudioMannequinHandPresetToTargets(
      preset,
      ["lead-right", "partner-right"],
      false,
    );
    expect(applied[0].angles.rightHand).toEqual(preset.wrist);
    expect(applied[1].angles.rightHand).toEqual(preset.wrist);
  });

  it("손 모델을 인형에 놓으면 그 인형의 양손이 바뀐다", () => {
    const preset = getStudioMannequinHandPreset("point");
    if (!preset) throw new Error("가리키기 프리셋이 없다");
    const applied = replaceFigureHandsPlan(preset, "lead", false);
    expect(applied.map((entry) => entry.target)).toEqual(["lead-left", "lead-right"]);
    expect(applied.every((entry) => entry.curl.thumb === preset.curl.thumb)).toBe(true);
  });
});
