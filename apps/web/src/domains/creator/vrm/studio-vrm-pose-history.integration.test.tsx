// @vitest-environment jsdom
import { act } from "@testing-library/react";
import { MathUtils } from "three";
import { describe, expect, it } from "vitest";

import { differences, HAND_TARGET, openStudio, type ShownPose, type Studio } from "./studio-vrm-pose-history.test-fixture";
import { createPropInstance } from "./studio-vrm-props";
import { readStudioVrmAuthoredFingers } from "./studio-vrm-rendered-fingers";

/** 손가락과 눈은 포즈를 다시 입힐 때 따로 정해지므로, 명령이 읽어 저장하는 몸 관절만 본다. */
const bodyJoint = (name: string) => !/Thumb|Index|Middle|Ring|Little|Eye/u.test(name);
const outsideLeftArm = (name: string) => name !== "leftUpperArm" && name !== "leftLowerArm" && name !== "leftHand";

describe("작업실에서 자세를 바꾸고 되돌리기", () => {
  it("손을 끌어 놓으면 문서와 맞추는 동안에도 미리 본 자세가 그대로고, 실행 취소와 다시 실행이 한 번씩이면 된다", async () => {
    const studio = await openStudio({ withDocument: true });
    expect(studio.history()).toEqual({ entries: 1, index: 0, canUndo: false, canRedo: false });
    const start = studio.shown();
    const preview = studio.moveLeftHand();
    // 고른 팔만 움직인다. 반대쪽 팔과 양손 손가락은 시작 자세 그대로다.
    expect(differences(start, preview, outsideLeftArm)).toEqual({});
    expect(differences(start, preview).leftUpperArm).toBeGreaterThan(20);
    await studio.settle();
    expect(differences(preview, studio.shown())).toEqual({});
    expect(studio.h().persistentIkReconciling).toBe(false);
    expect(studio.history()).toEqual({ entries: 2, index: 1, canUndo: true, canRedo: false });

    await studio.undo();
    expect(differences(start, studio.shown())).toEqual({});
    expect(studio.history()).toEqual({ entries: 2, index: 0, canUndo: false, canRedo: true });
    await studio.redo();
    expect(differences(preview, studio.shown())).toEqual({});
    expect(studio.history()).toEqual({ entries: 2, index: 1, canUndo: true, canRedo: false });
  }, 60_000);

  it("손을 고정한 채 가슴을 기울이면 손은 제자리에 남고 한 번의 편집으로 기록된다", async () => {
    const studio = await openStudio({ withDocument: true });
    studio.moveLeftHand();
    await studio.settle();
    const before = studio.shown();
    expect(studio.fromPin()).toBeLessThan(0.005);
    act(() => { studio.h().handleViewportJointRotationGesture("chest", [0, 0, 0], "start"); });
    act(() => { studio.h().handleViewportJointRotationGesture("chest", [0, 0, 6], "move"); });
    act(() => { studio.h().handleViewportJointRotationGesture("chest", [0, 0, 6], "end"); });
    await studio.settle();
    const turned = studio.shown();
    expect(differences(before, turned).chest).toBeCloseTo(6, 1);
    expect(studio.fromPin()).toBeLessThan(0.005);
    expect(differences(before, turned, (name) => outsideLeftArm(name) && name !== "chest")).toEqual({});
    expect(studio.history()).toEqual({ entries: 3, index: 2, canUndo: true, canRedo: false });

    await studio.undo();
    expect(differences(before, studio.shown())).toEqual({});
    expect(studio.history()).toEqual({ entries: 3, index: 1, canUndo: true, canRedo: true });
    await studio.redo();
    expect(differences(turned, studio.shown())).toEqual({});
  }, 60_000);

  it("프리셋 하나를 고르면 이력도 하나만 늘고 실행 취소와 다시 실행이 되돌이 없이 끝난다", async () => {
    const studio = await openStudio({ withDocument: true });
    const start = studio.shown();
    act(() => { studio.h().handlePoseSelect("cheer"); });
    await studio.settle();
    const cheer = studio.shown();
    expect(differences(start, cheer).leftUpperArm).toBeGreaterThan(20);
    expect(studio.history()).toEqual({ entries: 2, index: 1, canUndo: true, canRedo: false });

    await studio.undo();
    expect(differences(start, studio.shown())).toEqual({});
    expect(studio.history()).toEqual({ entries: 2, index: 0, canUndo: false, canRedo: true });
    await studio.redo();
    expect(differences(cheer, studio.shown())).toEqual({});
    expect(studio.h().activePoseId).toBe("cheer");
  }, 60_000);

  it("문서 없이 여는 포즈 창에서도 고른 팔만 움직이고 한 번에 되돌아간다", async () => {
    const studio = await openStudio({ withDocument: false });
    const start = studio.shown();
    const preview = studio.moveLeftHand();
    expect(differences(start, preview, outsideLeftArm)).toEqual({});
    await studio.settle();
    expect(differences(preview, studio.shown())).toEqual({});
    await studio.undo();
    expect(differences(start, studio.shown())).toEqual({});
    expect(studio.history()).toMatchObject({ canUndo: false, canRedo: true });
  }, 60_000);
});

it("포즈를 고르거나 실행 취소해도 오류 알림은 사용자가 닫을 때까지 남는다", async () => {
  const { h, settle, undo } = await openStudio({ withDocument: false });
  act(() => { h().notify?.("포즈를 저장하지 못했어요.", "error"); });
  act(() => { h().handlePoseSelect("cheer"); });
  await settle();
  expect(h().activePoseId).toBe("cheer");
  expect(h().notice?.message).toBe("포즈를 저장하지 못했어요.");
  await undo();
  expect(h().notice?.message).toBe("포즈를 저장하지 못했어요.");
}, 60_000);

describe("보이는 자세를 읽어 저장하는 명령", () => {
  /** 두 팔이 두 축으로 함께 굽고 엄지도 접힌 자세. 읽은 각도의 축 순서나 방향이 틀리면 바로 어긋난다. */
  async function openBentPose() {
    const studio = await openStudio({ withDocument: false });
    act(() => {
      studio.h().setCustomBones((bones) => ({
        ...bones,
        leftUpperArm: { rotation: [-0.9, -0.4, -0.8] },
        leftLowerArm: { rotation: [-0.3, -0.2, -1.1] },
        leftHand: { rotation: [0.3, 0.2, 0.1] },
        rightUpperArm: { rotation: [-0.6, 0.5, 0.9] },
        rightLowerArm: { rotation: [-0.4, 0.2, 0.7] },
      }));
    });
    act(() => { studio.h().applyHandPosePreset("left", "fist"); });
    act(() => { studio.h().applyHandPosePreset("right", "point"); });
    await studio.settle();
    expect(studio.vrm.humanoid.getNormalizedBoneNode("leftUpperArm")?.rotation.x).toBeCloseTo(-0.9, 5);
    return studio;
  }

  it.each<[string, (studio: Studio) => void]>([
    ["현재 자세 동기화", ({ h }) => h().handleBakeCurrentPoseForManualEditing()],
    ["떠 낸 포즈 조각을 그대로 입히기", ({ h }) => {
      const material = h().handleCapturePoseMaterial({ id: "same-pose", name: "같은 포즈", scope: "full" });
      if (!material) throw new Error("포즈 조각을 만들지 못했습니다.");
      expect(h().handleApplyPoseMaterial(material, "full")?.appliedBones).toContain("leftUpperArm");
    }],
    ["머리 슬라이더를 같은 값으로 옮기기", ({ h, vrm }) => {
      const head = vrm.humanoid.getNormalizedBoneNode("head");
      h().handleBoneRotationChange("head", 0, MathUtils.radToDeg(head?.rotation.x ?? 0));
    }],
  ])("%s는 화면의 자세를 바꾸지 않는다", async (_name, run) => {
    const studio = await openBentPose();
    const before = studio.shown();
    act(() => { run(studio); });
    await studio.settle();
    expect(differences(before, studio.shown())).toEqual({});
  }, 60_000);

  it("관절 하나를 돌리면 다른 관절의 모습과 슬라이더 값이 그대로다", async () => {
    const studio = await openBentPose();
    act(() => { studio.h().handleBakeCurrentPoseForManualEditing(); });
    await studio.settle();
    const before = studio.shown();
    const { leftLowerArm: _moved, ...values } = studio.h().customBones;
    act(() => { studio.h().handleViewportJointRotationGesture("leftLowerArm", [0, 0, 0], "start"); });
    act(() => { studio.h().handleViewportJointRotationGesture("leftLowerArm", [0, 0, 10], "move"); });
    act(() => { studio.h().handleViewportJointRotationGesture("leftLowerArm", [0, 0, 10], "end"); });
    await studio.settle();
    expect(Object.keys(differences(before, studio.shown()))).toEqual(["leftLowerArm"]);
    const { leftLowerArm: _turned, ...after } = studio.h().customBones;
    expect(after).toEqual(values);
  }, 60_000);

  it("현재 자세를 자연스럽게 다듬어도 위팔과 손목은 크게 돌지 않는다", async () => {
    const studio = await openBentPose();
    const before = studio.shown();
    act(() => { studio.h().handleNaturalizePose(); });
    await studio.settle();
    const changed = differences(before, studio.shown());
    expect(Object.keys(changed)).toContain("spine");
    expect(changed.leftHand).toBeUndefined();
    expect(changed.leftUpperArm).toBeLessThan(3);
    expect(changed.rightUpperArm).toBeLessThan(3);
  }, 60_000);

  it.each<[string, (studio: Studio) => void]>([
    ["동작 프리셋", ({ h }) => { expect(h().applyActionSilhouettePreset("action-guard")).toBe(true); }],
    ["시선 고정", ({ h }) => { expect(h().applyLookAtPin({ enabled: true, targetWorld: [-0.5, 1.7, 2] })?.enabled).toBe(true); }],
  ])("%s은 고른 순간의 몸짓을 그대로 저장한다", async (_name, run) => {
    const studio = await openBentPose();
    const before = studio.shown();
    let chosen: ShownPose = {};
    act(() => { run(studio); chosen = studio.shown(); });
    expect(Object.keys(differences(before, chosen, bodyJoint))).not.toEqual([]);
    await studio.settle();
    expect(differences(chosen, studio.shown(), bodyJoint)).toEqual({});
  }, 60_000);

  it("동작 프리셋을 고르면 고르기 전의 손 모양이 아니라 프리셋이 정한 손 모양이 된다", async () => {
    const studio = await openBentPose();
    act(() => { studio.h().applyActionSilhouettePreset("action-guard"); });
    await studio.settle();
    const chosen = studio.shown();
    act(() => { studio.h().applyHandPosePreset("left", "fist"); });
    act(() => { studio.h().applyHandPosePreset("right", "fist"); });
    await studio.settle();
    expect(differences(chosen, studio.shown())).toEqual({});
  }, 60_000);

  it("소품을 쥔 엄지는 보이던 모양에서 이어 고친다", async () => {
    const mug = createPropInstance("mug");
    if (!mug) throw new Error("머그컵 소품이 없습니다.");
    const studio = await openStudio({ withDocument: false });
    act(() => { studio.h().setJointLimitsEnabled(false); studio.h().setFingerEdits({}); studio.h().setVrmPropItems([mug]); });
    await studio.settle();
    const gripping = studio.shown();
    const thumb = readStudioVrmAuthoredFingers(studio.vrm).rightThumbMetacarpal;
    if (!thumb) throw new Error("엄지 관절이 없습니다.");
    expect(Math.abs(thumb[1])).toBeGreaterThan(0.05);
    act(() => { studio.h().handleBoneRotationChange("rightThumbMetacarpal", 0, MathUtils.radToDeg(thumb[0])); });
    // 소품을 내려놓으면 고친 값만 남는다. 만지지 않은 축까지 쥐고 있던 모양 그대로여야 한다.
    act(() => { studio.h().setVrmPropItems([]); });
    await studio.settle();
    expect(differences(gripping, studio.shown(), (name) => name === "rightThumbMetacarpal")).toEqual({});
  }, 60_000);

  it("손을 끌다가 취소하면 끌기 전 자세로 돌아간다", async () => {
    const studio = await openBentPose();
    act(() => { studio.h().setViewportHandIkEnabled(true); });
    const start = studio.shown();
    act(() => { studio.h().handleViewportHandIkDrag("leftHand", HAND_TARGET, "start"); });
    act(() => { studio.h().handleViewportHandIkDrag("leftHand", HAND_TARGET, "move"); });
    expect(differences(start, studio.shown()).leftUpperArm).toBeGreaterThan(5);
    act(() => { studio.h().handleViewportHandIkDrag("leftHand", HAND_TARGET, "cancel"); });
    expect(differences(start, studio.shown())).toEqual({});
  }, 60_000);

  it("손을 끌어 놓은 뒤에도 끌던 자세 그대로다", async () => {
    const studio = await openBentPose();
    act(() => { studio.h().setViewportHandIkEnabled(true); });
    act(() => { studio.h().setJointLimitsEnabled(false); });
    const start = studio.shown();
    act(() => { studio.h().handleViewportHandIkDrag("leftHand", HAND_TARGET, "start"); });
    act(() => { studio.h().handleViewportHandIkDrag("leftHand", HAND_TARGET, "move"); });
    const dragged = studio.shown();
    expect(differences(start, dragged).leftUpperArm).toBeGreaterThan(5);
    act(() => { studio.h().handleViewportHandIkDrag("leftHand", HAND_TARGET, "end"); });
    await studio.settle();
    expect(differences(dragged, studio.shown())).toEqual({});
    expect(studio.h().activePoseId).toBe("visual-hand-ik");
  }, 60_000);
});
