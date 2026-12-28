// @vitest-environment jsdom
import { act } from "@testing-library/react";
import { MathUtils, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { findCharacterSlotEntry } from "../character-platform/sculpt-workspace/character-sculpt-catalog";
import { createStudioVrmGripContactPasses } from "./studio-vrm-grip-contact-passes";
import { differences, HAND_TARGET, openStudio, photoOf, type ShownPose, type Studio } from "./studio-vrm-pose-history.test-fixture";
import { createPropInstance } from "./studio-vrm-props";
import { readStudioVrmAuthoredFingers } from "./studio-vrm-rendered-fingers";

/** 손가락과 눈은 포즈를 다시 입힐 때 따로 정해지므로, 명령이 읽어 저장하는 몸 관절만 본다. */
const bodyJoint = (name: string) => !/Thumb|Index|Middle|Ring|Little|Eye/u.test(name);
const outsideLeftArm = (name: string) => name !== "leftUpperArm" && name !== "leftLowerArm" && name !== "leftHand";

describe("작업실에서 자세를 바꾸고 되돌리기", () => {
  it("발 고정만 바꿔도 스마트폰을 계속 쥐고, 소품을 내려놓으면 원고의 손 카드로 돌아간다", async () => {
    const { h, vrm, shown, workbench, settle } = await openStudio({ withDocument: "cards" });
    const fist = findCharacterSlotEntry("hand-pose:fist");
    const phone = createPropInstance("smartphone", "phone");
    if (!fist || !phone?.rig) throw new Error("주먹 카드와 스마트폰이 필요합니다.");
    const editor = () => {
      const current = workbench();
      if (!current) throw new Error("캐릭터 작업실이 열리지 않았습니다.");
      return current;
    };
    act(() => { editor().binding.setHandSide("right"); });
    act(() => { expect(editor().binding.commit(fist).ok).toBe(true); });
    await settle();
    const document = () => editor().authoring.snapshot.document;
    expect(document().recipe.handPose.right?.entryId).toBe(fist.id);
    const original = shown();
    const saved = document().pose.bones.rightIndexProximal;
    expect(saved).toBeDefined();

    // 자동 그립을 조절한 스마트폰은 매 프레임 손가락을 다시 맞춰 주는 접촉 패스가 없다.
    const adjusted = { ...phone, rig: { ...phone.rig, gripFit: 0.82 } };
    expect(createStudioVrmGripContactPasses(vrm, [adjusted], h().effectivePropRigMetrics, [])).toHaveLength(0);
    act(() => { h().setVrmPropItems([adjusted]); });
    const grip = shown();
    const effective = h().effectiveFingerEdits;
    expect(differences(original, grip).rightIndexProximal).toBeGreaterThan(10);
    act(() => { editor().poseRuntime.setPreserveFootPlant(false); });
    expect(h().effectiveFingerEdits).toBe(effective);
    expect(differences(grip, shown())).toEqual({});
    expect(document().pose.bones.rightIndexProximal).toEqual(saved);

    act(() => { h().setVrmPropItems([]); });
    await settle();
    expect(differences(original, shown())).toEqual({});
    expect(document().pose.bones.rightIndexProximal).toEqual(saved);
  }, 60_000);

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

  it("손 모양과 한 마디 초기화는 자동 기록 전에 되돌려도 직전 전신 포즈와 손을 잃지 않는다", async () => {
    const { h, shown, history, settle } = await openStudio({ withDocument: false });
    act(() => { h().handlePoseSelect("xp_double_v"); });
    const pose = shown();
    const entries = history().entries;
    act(() => { h().applyHandPosePreset("right", "fist", "card"); });
    const fist = shown();
    expect(differences(pose, fist).rightIndexProximal).toBeGreaterThan(10);
    expect(history()).toMatchObject({ entries: entries + 1, canUndo: true, canRedo: false });
    act(() => { h().doUndo(); });
    expect(differences(pose, shown())).toEqual({});
    expect(h().activePoseId).toBe("xp_double_v");
    act(() => { h().doRedo(); });
    expect(differences(fist, shown())).toEqual({});

    act(() => { h().resetEditableFingers("rightIndexProximal"); });
    const reset = shown();
    expect(Object.keys(differences(fist, reset))).toEqual(["rightIndexProximal"]);
    act(() => { h().resetEditableFingers("rightIndexProximal"); });
    expect(history().entries).toBe(entries + 2);
    act(() => { h().doUndo(); });
    expect(differences(fist, shown())).toEqual({});
    act(() => { h().doRedo(); });
    await settle();
    expect(differences(reset, shown())).toEqual({});
    expect(history()).toEqual({ entries: entries + 2, index: entries + 1, canUndo: true, canRedo: false });
  }, 60_000);

  it("손가락 굽힘 슬라이더는 움직이는 동안 바로 보이고 멈추면 한 번만 기록된다", async () => {
    const { h, shown, history, settle } = await openStudio({ withDocument: false });
    const before = shown();
    const entries = history().entries;
    act(() => { h().updateFingerCurl("left", 25, "index"); });
    const first = shown();
    act(() => { h().updateFingerCurl("left", 65, "index"); });
    const last = shown();
    expect(differences(first, last).leftIndexProximal).toBeGreaterThan(10);
    expect(history().entries).toBe(entries);
    await settle();
    expect(history().entries).toBe(entries + 1);
    act(() => { h().doUndo(); });
    expect(differences(before, shown())).toEqual({});
    act(() => { h().doRedo(); });
    expect(differences(last, shown())).toEqual({});
  }, 60_000);

  it("모델을 설치하며 원고를 불러오면 대기 중이던 손가락 기록을 되살리지 않는다", async () => {
    const { h, vrm, shown, history, settle } = await openStudio({ withDocument: false });
    const saved = h().captureFullState();
    const initial = shown();
    act(() => { h().updateFingerCurl("left", 70, "index"); });
    expect(history().canUndo).toBe(true);
    act(() => {
      h().resetFullStateHistory();
      expect(h().commitFullStateRestore(saved, vrm, { installingModel: true })).toBe(true);
    });
    expect(history()).toEqual({ entries: 0, index: -1, canUndo: false, canRedo: false });
    act(() => { h().doUndo(); });
    expect(history()).toEqual({ entries: 0, index: -1, canUndo: false, canRedo: false });
    await settle();
    expect(differences(initial, shown())).toEqual({});
    expect(history()).toEqual({ entries: 1, index: 0, canUndo: false, canRedo: false });
  }, 60_000);

  it("첫 손가락 슬라이더 입력도 450ms 안에 되돌리고 다시 적용할 수 있다", async () => {
    const { h, shown, history, settle } = await openStudio({ withDocument: false });
    const initial = shown();
    expect(history()).toEqual({ entries: 1, index: 0, canUndo: false, canRedo: false });
    act(() => { h().updateFingerCurl("right", 25, "middle"); });
    act(() => { h().updateFingerCurl("right", 68, "middle"); });
    const edited = shown();
    expect(differences(initial, edited).rightMiddleProximal).toBeGreaterThan(10);
    expect(history()).toEqual({ entries: 1, index: 0, canUndo: true, canRedo: false });
    act(() => { h().doUndo(); });
    expect(differences(initial, shown())).toEqual({});
    expect(history()).toEqual({ entries: 2, index: 0, canUndo: false, canRedo: true });
    // 이전 상태를 다시 투영해도 마디 순서만 다르면 원래의 다시 실행 항목이 남아야 한다.
    act(() => { h().setFingerEdits(previous => Object.fromEntries(Object.entries(previous).reverse())); });
    await settle();
    expect(history()).toEqual({ entries: 2, index: 0, canUndo: false, canRedo: true });
    act(() => { h().doRedo(); });
    await settle();
    expect(differences(edited, shown())).toEqual({});
    expect(history()).toEqual({ entries: 2, index: 1, canUndo: true, canRedo: false });
  }, 60_000);

  it("포즈 소재를 입힐 때 원고와 세션에서 잠근 두 마디는 화면과 이력에서 같은 각도를 지킨다", async () => {
    const { h, shown, history, settle } = await openStudio({ withDocument: false });
    act(() => { h().applyHandPosePreset("right", "fist", "card"); });
    const material = h().handleCapturePoseMaterial({ id: "fist", name: "주먹", scope: "right-hand" });
    if (!material) throw new Error("오른손 포즈 소재를 만들지 못했습니다.");
    act(() => { h().applyHandPosePreset("right", "relaxed", "card"); });
    act(() => { h().setLockedPoseBones(["rightIndexProximal"]); });
    h().documentLockedBonesRef.current = ["rightMiddleProximal"];
    const before = shown();
    const fingers = h().fingerEdits;
    const entries = history().entries;
    act(() => {
      const result = h().handleApplyPoseMaterial(material, "right-hand");
      expect(result?.skippedLocked).toEqual(expect.arrayContaining(["rightIndexProximal", "rightMiddleProximal"]));
    });
    const after = shown();
    const changed = differences(before, after);
    expect(changed.rightIndexProximal).toBeUndefined();
    expect(changed.rightMiddleProximal).toBeUndefined();
    expect(changed.rightRingProximal).toBeGreaterThan(10);
    const recorded = h().fullStateHistoryRef.current.entries.at(-1)?.fingerOverrides;
    expect(recorded?.rightIndexProximal).toEqual(fingers.rightIndexProximal);
    expect(recorded?.rightMiddleProximal).toEqual(fingers.rightMiddleProximal);
    expect(recorded?.rightRingProximal).not.toEqual(fingers.rightRingProximal);
    act(() => { h().doUndo(); });
    expect(differences(before, shown())).toEqual({});
    act(() => { h().doRedo(); });
    await settle();
    expect(differences(after, shown())).toEqual({});
    expect(history().entries).toBe(entries + 1);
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

  it.each(["sample.vrm", "Seed_san.vrm"])("%s: 되돌리고 다시 하기를 되풀이해도 팔다리를 따라 도는 보조 뼈가 더 비틀리지 않는다", async (model) => {
    const studio = await openStudio({ withDocument: false, model });
    const helpers = [...studio.vrm.nodeConstraintManager!.constraints].map((constraint) => constraint.destination);
    const turns = () => {
      studio.vrm.scene.updateMatrixWorld(true);
      studio.vrm.update(0);
      return helpers.map((helper) => helper.quaternion.clone());
    };
    for (const pose of ["xp_chair_sit", "xp_wave_greeting"]) {
      act(() => { studio.h().handlePoseSelect(pose); });
      await studio.settle();
    }
    const chosen = turns();
    expect(chosen.length).toBeGreaterThan(10);
    for (let round = 0; round < 2; round += 1) {
      await studio.undo();
      await studio.redo();
    }
    turns().forEach((turn, index) => {
      expect(MathUtils.radToDeg(turn.angleTo(chosen[index]!)), helpers[index]!.name).toBeLessThan(0.5);
    });
  }, 60_000);
});

describe("눕거나 뒤로 돌아선 자세", () => {
  /** 골반의 앞(배 쪽)과 위(머리 쪽)가 향하는 쪽. 똑바로 서서 앞을 보면 앞은 +Z, 위는 +Y다. */
  const pelvis = ({ vrm }: Studio) => {
    const node = vrm.humanoid.getNormalizedBoneNode("hips");
    if (!node) throw new Error("골반 관절이 없습니다.");
    return { front: new Vector3(0, 0, 1).applyQuaternion(node.quaternion), up: new Vector3(0, 1, 0).applyQuaternion(node.quaternion) };
  };

  it("관절 안전 범위를 켜도 누워있기는 눕고 바닥 앉기는 끝까지 앉는다", async () => {
    const studio = await openStudio({ withDocument: false });
    expect(studio.h().jointLimitsEnabled).toBe(true);
    for (const [pose, degrees] of [["xp_lying_down", 90], ["xp_sit_floor", 14]] as const) {
      act(() => { studio.h().handlePoseSelect(pose); });
      await studio.settle();
      // 몸을 뒤로 눕힌 만큼 머리 쪽이 뒤(-Z)를 향한다.
      expect(MathUtils.radToDeg(Math.asin(-pelvis(studio).up.z)), pose).toBeCloseTo(degrees, 0);
    }
  }, 60_000);

  it("뒷모습 사진을 입힌 몸은 돌아서고, 이어서 고쳐도 앞을 보거나 뒤집히지 않는다", async () => {
    const studio = await openStudio({ withDocument: false });
    const back = MathUtils.degToRad(176);
    const steps: [name: string, run: () => void][] = [
      ["사진 포즈", () => { expect(studio.h().handlePhotoPoseApply(photoOf({ hips: [0, back, 0], chest: [0.05, 0, 0] }))).toBe(true); }],
      ["골반 슬라이더", () => studio.h().handleBoneRotationChange("hips", 0, 3)],
      ["좌우 반전", () => studio.h().handleMirrorPose("all")],
      ["자연스럽게", () => studio.h().handleNaturalizePose()],
    ];
    for (const [name, run] of steps) {
      act(run);
      await studio.settle();
      expect(pelvis(studio).front.z, name).toBeLessThan(-0.97);
      expect(pelvis(studio).up.y, name).toBeGreaterThan(0.97);
    }
  }, 60_000);

  it("뒤로 돈 골반을 핸들로 더 돌리면 돌린 만큼만 돌고, 한계에 걸렸다고 알리지 않는다", async () => {
    const studio = await openStudio({ withDocument: false });
    act(() => { studio.h().setCustomBones((bones) => ({ ...bones, hips: { rotation: [0, MathUtils.degToRad(176), 0] } })); });
    await studio.settle();
    act(() => { studio.h().handleViewportJointRotationGesture("hips", [0, 0, 0], "start"); });
    act(() => { studio.h().handleViewportJointRotationGesture("hips", [0, 10, 0], "move"); });
    expect(studio.h().jointHandleStatus).toBe("골반 (Hips) 회전 중 · X 0° · Y 10° · Z 0°");
    act(() => { studio.h().handleViewportJointRotationGesture("hips", [0, 10, 0], "end"); });
    await studio.settle();
    const { front } = pelvis(studio);
    expect(MathUtils.radToDeg(Math.atan2(front.x, front.z))).toBeCloseTo(-174, 3);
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
    expect(differences(start, studio.shown()).leftLowerArm).toBeGreaterThan(5);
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
    expect(differences(start, dragged).leftLowerArm).toBeGreaterThan(5);
    act(() => { studio.h().handleViewportHandIkDrag("leftHand", HAND_TARGET, "end"); });
    await studio.settle();
    expect(differences(dragged, studio.shown())).toEqual({});
    expect(studio.h().activePoseId).toBe("visual-hand-ik");
  }, 60_000);
});
