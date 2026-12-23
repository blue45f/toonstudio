// @vitest-environment jsdom
/** 고급 편집의 포즈 카드, 메인 화면의 포즈, 좌우를 뒤집은 카드에서 고른 자세의 두 손이 실제로 만나는지 확인한다. */
import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { vrmPoserHostFixture } from "../character-platform/runtime/__fixtures__/vrm-poser-host.test-fixture";
import { resolveCharacterPosePresetDocument } from "../character-platform/runtime/character-pose-preset-document";
import { applyCharacterPoseRuntimeV3, captureCharacterPoseRuntimeV3 } from "../character-platform/pose-document/character-pose-runtime-adapter";
import { applyMirroredHostPreset } from "../character-platform/sculpt-workspace/character-pose-mirror";
import { sampleStudioVrmBodySurface } from "./studio-vrm-body-surface";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { differences, openStudio } from "./studio-vrm-pose-history.test-fixture";
import { applyPoserVisualState } from "./studio-vrm-poser-utils";

import type { PoseBoneMap } from "./studio-vrm-poser-utils";
import type { VRM } from "@pixiv/three-vrm";

/** 두 손의 살갗 사이(cm). */
const gap = (vrm: VRM) => {
  vrm.scene.updateMatrixWorld(true);
  const surface = sampleStudioVrmBodySurface(vrm);
  const [left, right] = [surface.get("leftHand")!, surface.get("rightHand")!];
  return Math.min(...left.map((point) => Math.min(...right.map((other) => other.distanceTo(point))))) * 100;
};

// 고치기 전에는 두 손이 64cm와 5cm 벌어졌다.
describe.each([["몸이 네모나고 팔이 가는", "CoolRamen.vrm"], ["VRM 1.0", "Seed_san.vrm"]])("%s 캐릭터", (_kind, model) => {
  it("고급 편집에서 고르면 두 손이 만나고, 되돌리고 다시 실행해도 같다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    act(() => { studio.h().handlePoseSelect("pray"); });
    await studio.settle();
    const prayed = studio.shown();
    expect(gap(studio.vrm)).toBeLessThan(2);
    await studio.undo();
    await studio.redo();
    expect(differences(prayed, studio.shown())).toEqual({});
  }, 60_000);

  it("메인 화면에서 고르거나 좌우를 뒤집어 고르면 두 손이 만난다", async () => {
    const vrm = await loadBundledCharacter(model);
    const start = captureCharacterPoseRuntimeV3({ source: vrm, poseId: "start", generationId: 0 });
    for (const mirror of [false, true]) {
      applyCharacterPoseRuntimeV3(vrm, resolveCharacterPosePresetDocument(vrm, "pray", start, mirror));
      expect(gap(vrm), `메인 화면${mirror ? " 반전" : ""}`).toBeLessThan(1.5);
    }
    let bones: PoseBoneMap = {};
    const host = vrmPoserHostFixture({
      vrm, setActivePoseId: () => {}, setPoseTranslations: () => {}, setCustomYOffset: () => {},
      setCustomBones: (next: PoseBoneMap) => { bones = next; },
    });
    expect(applyMirroredHostPreset(host, "xp_hands_behind", {})).toBeNull();
    applyPoserVisualState(vrm, { bones });
    expect(gap(vrm), "좌우를 뒤집은 카드").toBeLessThan(1.5);
  });
});
