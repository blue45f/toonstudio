// @vitest-environment jsdom
/**
 * 관절이 서로 반대쪽을 앞으로 여기는 두 캐릭터 사이에서 자세를 옮긴다. 저장 · 복사 · 소재 · 공유 · 전체 상태 · 기본 작업실이
 * 모두 그 자세를 받는 캐릭터에 직접 저작한 것과 같은 자세를 내는지 본다.
 */
import { act } from "@testing-library/react";
import { Vector3 } from "three";
import { expect, it } from "vitest";

import { applyCharacterSavedPose } from "../character-platform/sculpt-workspace/character-saved-pose";
import { lowestShownHeight } from "./studio-vrm-bundled-character.test-fixture";
import { createStudioVrmHandPose } from "./studio-vrm-hand-poses";
import { bakeStudioVrmRuntimePose } from "./studio-vrm-pose-bake";
import { differences, openStudio, type ShownPose, type Studio } from "./studio-vrm-pose-history.test-fixture";
import { buildVrmPoseDataUrlMetadata, stripFingerBones, type PoseBoneMap, type Vec3 } from "./studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";
import { parseStudioVrmLegacyFragment } from "./studio-vrm-scene-document";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

import type { StudioPoseMaterial } from "../character-platform/pose-material";

/** 앞을 +Z로 보고 적은 자세. 몸을 왼쪽으로 틀고 팔꿈치와 무릎을 서로 다르게 굽혔다. 어깨는 정하지 않았다. */
const TWISTED: PoseBoneMap = {
  hips: { rotation: [0.05, 0.3, 0.06] }, spine: { rotation: [0.12, 0.35, 0.1] }, chest: { rotation: [0.05, 0.2, -0.05] },
  neck: { rotation: [0.05, -0.2, 0.05] }, head: { rotation: [0.15, -0.35, 0.12] },
  leftUpperArm: { rotation: [0.3, -0.4, -0.7] }, leftLowerArm: { rotation: [0.2, -1.5, 0.1] }, leftHand: { rotation: [0.3, 0.15, -0.35] },
  rightUpperArm: { rotation: [-0.2, 0.2, 1] }, rightLowerArm: { direction: { sideX: 0.3, y: -0.4, z: 0.85 } }, rightHand: { rotation: [-0.2, 0.1, 0.4] },
  leftUpperLeg: { rotation: [-1, 0.1, 0.12] }, leftLowerLeg: { rotation: [1.4, 0, 0] }, leftFoot: { rotation: [-0.3, 0.1, 0] },
  rightUpperLeg: { rotation: [-0.35, -0.1, -0.08] }, rightLowerLeg: { rotation: [0.7, 0, 0] }, rightFoot: { rotation: [-0.2, 0, 0.05] },
};
const FINGERS = { ...createStudioVrmHandPose("left", "fist"), ...createStudioVrmHandPose("right", "point") };
const Y_OFFSET = -0.12;
/** 캐릭터가 보는 쪽을 +Z로 본 골반 이동(m). */
const HIPS: Vec3 = [0.06, 0, 0.08];

const move = async (studio: Studio, hips: Vec3) => {
  const side = vrmBonesFaceBack(studio.vrm) ? -1 : 1;
  act(() => { studio.h().setPoseTranslations({ version: 1, root: [0, 0, 0], hips: [hips[0] * side, hips[1], hips[2] * side], spine: [0, 0, 0] }); });
  await studio.settle();
};
const author = async (studio: Studio) => {
  act(() => {
    studio.h().setCustomBones(retargetStudioVrmPresetPose(studio.vrm, TWISTED));
    studio.h().setFingerEdits(FINGERS);
    studio.h().setCustomYOffset(Y_OFFSET);
  });
  await move(studio, HIPS);
};
/** 1° 넘게 다른 관절. 방향으로 적은 팔을 각도로 읽어 옮기면 두 캐릭터의 팔이 쉬는 기울기만큼(0.4°) 달라진다. */
const apart = (studio: Studio, wanted: ShownPose) => (
  Object.entries(differences(studio.shown(), wanted)).filter(([, degrees]) => degrees > 1)
);
const hipsAt = ({ vrm }: Studio) => vrm.humanoid.getNormalizedBoneNode("hips")!.getWorldPosition(new Vector3());

it.each([
  ["VRM 1.0 → 0.x", "sample.vrm", "AliciaSolid.vrm"], ["VRM 0.x → 1.0", "AliciaSolid.vrm", "sample.vrm"],
] as const)("%s: 어느 길로 옮겨도 직접 저작한 자세와 같다", async (_label, from, to) => {
  const source = await openStudio({ withDocument: false, model: from });
  await author(source);
  await act(async () => { await source.h().handleCopyPose(); });
  let material: StudioPoseMaterial | null = null;
  act(() => {
    expect(source.h().handleSavePose("골반을 옮긴 자세")).toBe(true);
    material = source.h().handleCapturePoseMaterial({ id: "twisted", name: "비튼 자세", scope: "full" });
    source.h().setFullStateName("비튼 상태");
  });
  act(() => { source.h().handleSaveFullLocal(); });
  // 공유 PNG에 붙는 정보. 화면에 보이는 각도를 읽어 전체 상태와 함께 적는다.
  const state = source.h().captureFullState();
  const baked = bakeStudioVrmRuntimePose(source.vrm)!;
  const dataUrl = `data:image/png;base64,AAAA#${encodeURIComponent(JSON.stringify(buildVrmPoseDataUrlMetadata({
    ...state, bones: stripFingerBones(baked.bones), yOffset: baked.yOffset,
  }, from)))}`;
  expect(parseStudioVrmLegacyFragment(dataUrl, { bundledModels: [{ id: state.modelId!, name: from }] })?.status).toBe("resolved");
  await move(source, [0, 0, 0]);
  act(() => { expect(source.h().handleSavePose("비튼 자세")).toBe(true); });
  await source.settle();

  const target = await openStudio({ withDocument: false, model: to });
  await author(target);
  const authored = target.shown();
  const hips = hipsAt(target);
  const [moved] = target.h().savedPoses;
  const paths: Record<string, () => unknown> = {
    "내 포즈": () => target.h().handleCustomPoseSelect(moved),
    "클립보드": () => target.h().handlePastePose(),
    "공유 포즈": () => target.h().loadHandlers.handleSelectSharedPose({ dataUrl }),
    "전체 상태": () => target.h().handleLoadFullLocal("비튼 상태"),
  };
  // 만세는 어깨를 17° 들어 올린다. 앞 자세가 남으면 여기서 드러난다.
  const reset = async () => {
    await move(target, [0, 0, 0]);
    act(() => { target.h().handlePoseSelect("xp_cheer_both"); });
    await target.settle();
    expect(apart(target, authored)).not.toEqual([]);
  };
  for (const [path, apply] of Object.entries(paths)) {
    await reset();
    await act(async () => { await apply(); });
    await target.settle();
    expect(apart(target, authored), path).toEqual([]);
    expect(hipsAt(target).distanceTo(hips), path).toBeLessThan(1e-4);
  }
  // 소재에는 회전만 있다. 높이는 받는 캐릭터의 몸으로 바닥에 맞춘다.
  await reset();
  act(() => { target.h().handleApplyPoseMaterial(material!, "full"); });
  await target.settle();
  expect(apart(target, authored), "포즈 소재").toEqual([]);
  expect(lowestShownHeight(target.vrm)).toBeCloseTo(0, 2);

  const workspace = await openStudio({ withDocument: true, model: to });
  act(() => {
    expect(applyCharacterSavedPose(workspace.h(), workspace.authoring()!, [], workspace.h().savedPoses[1], "full", "내 포즈")).toEqual({ ok: true, skipped: 0 });
  });
  await workspace.settle();
  expect(apart(workspace, authored), "기본 작업실").toEqual([]);
}, 60_000);
