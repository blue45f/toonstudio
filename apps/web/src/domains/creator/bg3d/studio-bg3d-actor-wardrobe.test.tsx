// @vitest-environment jsdom
import { VRMUtils } from "@pixiv/three-vrm";
import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import { loadBundledCharacter } from "../vrm/studio-vrm-bundled-character.test-fixture";
import { restoreStudioVrmBakedPose } from "../vrm/studio-vrm-pose-bake";
import {
  createStudioVrmSceneDocument,
  parseStudioVrmSceneDocument,
  serializeStudioVrmSceneDocument,
} from "../vrm/studio-vrm-scene-document";
import { createWardrobeEquip, serializeWardrobe, type WardrobeState } from "../vrm/studio-vrm-wardrobe";
import { measureStudioVrmWardrobeMetrics } from "../vrm/StudioVrmWardrobePropsProjection";
import { useStudioVrmWardrobeFit } from "../vrm/useStudioVrmWardrobeFit";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createStudioBg3dActorWardrobeReader } from "./studio-bg3d-actor-wardrobe";

function equip(id: string) {
  const item = createWardrobeEquip(id);
  if (!item) throw new Error(`의상 ${id}을 찾을 수 없습니다.`);
  return item;
}

it("원래 상의를 가리거나 다시 보이고 여러 겹을 입혀도 장면과 캐릭터 편집기의 실측과 품은 같다", async () => {
  const vrm = await loadBundledCharacter("sample.vrm");
  const base = createStudioVrmSceneDocument();
  const bones = { rightUpperArm: { rotation: [0.54, 0.53, 0.31] as const } };
  const controls = restoreStudioVrmBakedPose(bones);
  const read = createStudioBg3dActorWardrobeReader();
  const sweater: WardrobeState = { top: equip("sweater") };
  const cardigan = { outer: equip("cardigan") };
  const layered = { ...cardigan, top: equip("shirt") };
  const hook = renderHook(
    ({ state, hide }: { state: WardrobeState; hide: boolean }) => useStudioVrmWardrobeFit(state, hide, controls),
    { initialProps: { state: sweater, hide: true } },
  );
  try {
    const raw = measureStudioVrmWardrobeMetrics(vrm);
    expect(raw.knitUnderlay).toBeDefined();
    const original = raw.torso;
    act(() => hook.result.current.setWardrobeMetrics(raw));
    for (const [state, hide, underlay] of [
      [sweater, true, true],
      [sweater, false, false],
      [layered, true, false],
      [cardigan, true, true],
      [cardigan, false, false],
      [sweater, true, true],
    ] as const) {
      hook.rerender({ state, hide });
      const saved = serializeStudioVrmSceneDocument({
        ...base, pose: { ...base.pose, bones },
        appearance: { ...base.appearance, wardrobe: serializeWardrobe(state, { autoHideOriginal: hide }) },
      });
      const scene = saved && parseStudioVrmSceneDocument(saved);
      if (!scene) throw new Error("장면에서 착장을 복원하지 못했습니다.");
      const [source] = createStudioShared3dSceneSession([{
        elementId: "cast", scene, stageTransform: { position: [-1, 0, 1], rotationY: 0.42 },
      }]).characters;
      if (!source) throw new Error("장면에서 인물을 찾을 수 없습니다.");
      const placed = read(source, raw);
      const shown = hook.result.current;
      expect(placed.state).toEqual(state);
      expect(placed.metrics.torso).toBe(underlay ? raw.knitUnderlay : original);
      expect(placed.metrics.torso).toBe(shown.wardrobeMetrics?.torso);
      expect(placed.fit).toEqual(shown.wardrobeFitReport);
      expect(raw.torso).toBe(original);
    }
    act(() => hook.result.current.setWardrobeMetrics(null));
    expect(hook.result.current.wardrobeMetrics).toBeNull();
  } finally {
    hook.unmount();
    VRMUtils.deepDispose(vrm.scene);
  }
});
