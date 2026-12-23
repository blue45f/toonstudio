// @vitest-environment jsdom
/** 고급 편집의 포즈 카드, 메인 화면의 포즈, 좌우를 뒤집은 카드에서 고른 자세의 손이 실제로 턱 · 이마 · 반대쪽 팔에 닿는지 확인한다. */
import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { applyCharacterPoseRuntimeV3, captureCharacterPoseRuntimeV3 } from "../character-platform/pose-document/character-pose-runtime-adapter";
import { vrmPoserHostFixture } from "../character-platform/runtime/__fixtures__/vrm-poser-host.test-fixture";
import { resolveCharacterPosePresetDocument } from "../character-platform/runtime/character-pose-preset-document";
import { applyMirroredHostPreset } from "../character-platform/sculpt-workspace/character-pose-mirror";
import { findStudioVrmBodySpotInPose, type StudioVrmBodySpot } from "./studio-vrm-body-spots";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { createStudioVrmHandPose } from "./studio-vrm-hand-poses";
import { differences, openStudio } from "./studio-vrm-pose-history.test-fixture";
import { applyPoserVisualState } from "./studio-vrm-poser-utils";
import { handSkinDistance, handToOtherArm } from "./studio-vrm-skin-distance.test-fixture";

import type { FingerRotationMap, PoseBoneMap } from "./studio-vrm-poser-utils";
import type { VRM } from "@pixiv/three-vrm";

/** `spot`에서 그 손의 가장 가까운 살갗까지(cm). */
const gap = (vrm: VRM, spot: StudioVrmBodySpot, hand: "leftHand" | "rightHand") => {
  vrm.scene.updateMatrixWorld(true);
  return handSkinDistance(vrm, hand, findStudioVrmBodySpotInPose(vrm, vrm, spot, hand)!);
};

// 고치기 전에는 턱에서 14~45cm, 이마에서 14~40cm 떨어져 있었다.
describe.each([["머리가 큰", "Jennifer.vrm"], ["목이 짧은", "Jimmy.vrm"], ["VRM 1.0", "Seed_san.vrm"]])("%s 캐릭터", (_kind, model) => {
  it("고급 편집에서 고르면 손이 턱에 닿고, 되돌리고 다시 실행해도 같다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    act(() => { studio.h().handlePoseSelect("think"); });
    await studio.settle();
    const thinking = studio.shown();
    expect(gap(studio.vrm, "chin", "rightHand")).toBeLessThan(3);
    await studio.undo();
    await studio.redo();
    expect(differences(thinking, studio.shown())).toEqual({});
  }, 60_000);

  it("메인 화면에서 고르거나 좌우를 뒤집어 고르면 손이 턱과 이마에 닿는다", async () => {
    const vrm = await loadBundledCharacter(model);
    const start = captureCharacterPoseRuntimeV3({ source: vrm, poseId: "start", generationId: 0 });
    for (const mirror of [false, true]) {
      applyCharacterPoseRuntimeV3(vrm, resolveCharacterPosePresetDocument(vrm, "xp_chin_rest", start, mirror));
      expect(gap(vrm, "chin", mirror ? "leftHand" : "rightHand"), `메인 화면${mirror ? " 반전" : ""}`).toBeLessThan(3);
    }
    // 메인 화면은 자세를 골라도 손 모양을 바꾸지 않는다. 쥔 손이든 편 손이든 지금 손의 살갗이 닿는다.
    for (const hand of ["fist", "open"] as const) {
      const fingerEdits = { ...createStudioVrmHandPose("left", hand), ...createStudioVrmHandPose("right", hand) };
      applyPoserVisualState(vrm, { bones: {}, fingerEdits });
      const holding = captureCharacterPoseRuntimeV3({ source: vrm, poseId: "holding", generationId: 1, includeFingers: true });
      applyCharacterPoseRuntimeV3(vrm, resolveCharacterPosePresetDocument(vrm, "xp_think_chin", holding));
      expect(gap(vrm, "chin", "rightHand"), hand).toBeLessThan(2);
      applyCharacterPoseRuntimeV3(vrm, resolveCharacterPosePresetDocument(vrm, "xp_salutation", holding));
      expect(gap(vrm, "brow", "rightHand"), hand).toBeLessThan(model === "Jennifer.vrm" ? 7 : 3);
    }
    let bones: PoseBoneMap = {};
    let fingerEdits: FingerRotationMap = {};
    const host = vrmPoserHostFixture({
      vrm, setActivePoseId: () => {}, setPoseTranslations: () => {}, setCustomYOffset: () => {},
      setCustomBones: (next: PoseBoneMap) => { bones = next; }, setFingerEdits: (next: FingerRotationMap) => { fingerEdits = next; },
    });
    expect(applyMirroredHostPreset(host, "xp_think_chin", {})).toBeNull();
    applyPoserVisualState(vrm, { bones, fingerEdits });
    expect(gap(vrm, "chin", "leftHand"), "좌우를 뒤집은 카드").toBeLessThan(3);
  });
});

// 고치기 전에는 두 손이 가슴 앞에서 겹쳐, 반대쪽 팔에서 18cm 넘게 떨어져 있었다.
it("자기를 안는 자세는 어디서 골라도 두 손이 서로의 반대쪽 팔에 닿는다", async () => {
  const farther = (vrm: VRM) => Math.max(handToOtherArm(vrm, "leftHand"), handToOtherArm(vrm, "rightHand"));
  const studio = await openStudio({ withDocument: false, model: "Jimmy.vrm" });
  act(() => { studio.h().handlePoseSelect("xp_hug_self"); });
  await studio.settle();
  const hugging = studio.shown();
  expect(farther(studio.vrm), "고급 편집").toBeLessThan(2);
  await studio.undo();
  await studio.redo();
  expect(differences(hugging, studio.shown())).toEqual({});

  const vrm = await loadBundledCharacter("Jimmy.vrm");
  const start = captureCharacterPoseRuntimeV3({ source: vrm, poseId: "start", generationId: 0 });
  for (const mirror of [false, true]) {
    applyCharacterPoseRuntimeV3(vrm, resolveCharacterPosePresetDocument(vrm, "xp_hug_self", start, mirror));
    expect(farther(vrm), `메인 화면${mirror ? " 반전" : ""}`).toBeLessThan(2);
  }
}, 60_000);
