// @vitest-environment jsdom
/**
 * 고급 편집에서 자세를 고르면 캐릭터가 바닥에 놓이는지 확인한다.
 * 웹툰 · 사진 포즈와 모션 클립에는 높이가 없어, 앞에서 고른 자세의 높이가 남으면 서 있는 캐릭터가 바닥에 묻힌다.
 */
import { act } from "@testing-library/react";
import { MathUtils } from "three";
import { describe, expect, it, vi } from "vitest";

import { lowestShownHeight } from "./studio-vrm-bundled-character.test-fixture";
import { evaluateStudioVrmaPresetToPose } from "./studio-vrm-motion-clips";
import { differences, openStudio, photoOf, type Studio } from "./studio-vrm-pose-history.test-fixture";
import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";

// 웹캠을 켜도 인식 엔진과 카메라는 열지 않는다. 추적 값은 시험이 직접 넣는다.
vi.mock("./studio-vrm-webcam-tracking", async (importOriginal) => ({
  ...await importOriginal<object>(),
  initFaceLandmarker: () => new Promise(() => {}),
  initPoseLandmarker: () => new Promise(() => {}),
}));

const d = MathUtils.degToRad;
/** 두 무릎을 살짝 굽히고 선 사진. */
const STANDING_PHOTO = photoOf({
  hips: [0, 0, 0], leftUpperLeg: [-d(20), 0, 0], leftLowerLeg: [d(35), 0, 0], rightUpperLeg: [-d(20), 0, 0], rightLowerLeg: [d(35), 0, 0],
});
/** 다리가 나오지 않은 사진. 허리 위만 나오거나, 골반까지 나와 몸이 앞으로 기운다. */
const UPPER_BODY = { chest: [d(5), 0, 0], leftUpperArm: [0, 0, -d(60)], rightUpperArm: [0, 0, d(60)] } as const;
const PHOTOS_WITHOUT_LEGS = [photoOf({ ...UPPER_BODY }), photoOf({ ...UPPER_BODY, hips: [d(12), 0, 0] })];
/** 웹캠 앞에서 깊이 앉은 사람. */
const CROUCHED = { hips: [0, 0, 0], leftUpperLeg: [-1.3, 0, 0], leftLowerLeg: [2, 0, 0], rightUpperLeg: [-1.3, 0, 0], rightLowerLeg: [2, 0, 0] } as const;
/** 모션 클립의 마지막 컷. */
const lastCut = (clipId: string) => evaluateStudioVrmaPresetToPose({ clipId, cutIndex: 3 });
const FEET = ["leftFoot", "rightFoot"] as const;

describe.each([["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"]])("%s 캐릭터의 자세를 고르면", (_kind, model) => {
  const choose = async (studio: Studio, run: () => void) => {
    act(run);
    await studio.settle();
    return lowestShownHeight(studio.vrm);
  };

  it("무릎을 꿇어도, 이어서 선 자세를 골라도 몸의 가장 낮은 곳이 바닥에 닿는다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    const steps: [name: string, run: () => void][] = [
      ["무릎 꿇기", () => studio.h().handlePoseSelect("xp_kneel")],
      ["웹툰 포즈", () => studio.h().handleWebtoonPoseSelect("dialogue-explaining-gesture")],
      ["누워있기", () => studio.h().handlePoseSelect("xp_lying_down")],
      ["사진 포즈", () => { expect(studio.h().handlePhotoPoseApply(STANDING_PHOTO)).toBe(true); }],
      ["의자 앉기", () => studio.h().handlePoseSelect("xp_chair_sit")],
      ["모션 클립", () => studio.h().handleMotionClipSelect(lastCut("vrma-dramatic-turn"))],
      ["기본", () => studio.h().handlePoseSelect("default")],
    ];
    const { entries } = studio.history();
    for (const [name, run] of steps) expect(await choose(studio, run), name).toBeCloseTo(0, 3);
    expect(studio.history().entries, "고를 때마다 한 번씩 기록한다").toBe(entries + steps.length);
    for (const move of [studio.undo, studio.redo]) {
      for (let step = 0; step < steps.length - 1; step += 1) {
        await move();
        expect(lowestShownHeight(studio.vrm), `${move.name} ${step + 1}`).toBeCloseTo(0, 3);
      }
    }
  }, 90_000);

  it("뛰는 자세는 바닥에서 띄우고, 리그에서 옮긴 바닥을 따른다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    expect(await choose(studio, () => studio.h().handlePoseSelect("jump"))).toBeGreaterThan(0.1);
    expect(await choose(studio, () => studio.h().handleWebtoonPoseSelect("action-dynamic-jump-kick"))).toBeGreaterThan(0.1);
    expect(await choose(studio, () => studio.h().handleMotionClipSelect(lastCut("vrma-cheer-jump")))).toBeGreaterThan(0.2);
    act(() => { studio.h().setRigFloorHeight(0.2); });
    expect(await choose(studio, () => { expect(studio.h().handlePhotoPoseApply(STANDING_PHOTO)).toBe(true); })).toBeCloseTo(0.2, 3);
    expect(await choose(studio, () => studio.h().handlePoseSelect("xp_kneel"))).toBeCloseTo(0.2, 3);
  }, 60_000);

  it("바닥 앉기를 고르면 엉덩이와 두 발이 함께 바닥에 닿고, 잠근 다리는 그대로 남는다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    const heights = () => {
      const [hips, left, right, ...feet] = (["hips", "leftUpperLeg", "rightUpperLeg", "leftFoot", "rightFoot"] as const)
        .map((part) => lowestShownHeight(studio.vrm, part));
      return [Math.min(hips!, left!, right!), ...feet];
    };
    await choose(studio, () => studio.h().handlePoseSelect("xp_sit_floor"));
    for (const height of heights()) expect(Math.abs(height)).toBeLessThan(0.01);
    await studio.undo();
    await studio.redo();
    for (const height of heights()) expect(Math.abs(height), "다시 실행").toBeLessThan(0.01);

    await choose(studio, () => studio.h().handlePoseSelect("xp_kneel"));
    const leg = ["leftUpperLeg", "leftLowerLeg", "leftFoot"] as const;
    const folded = leg.map((bone) => studio.h().customBones[bone]);
    act(() => { studio.h().setLockedPoseBones([...leg]); });
    await choose(studio, () => studio.h().handlePoseSelect("xp_sit_floor"));
    expect(leg.map((bone) => studio.h().customBones[bone])).toEqual(folded);
  }, 60_000);

  it.each([
    ["웹툰 포즈는", (studio: Studio) => studio.h().handleWebtoonPoseSelect("action-sword-slash")],
    ["모션 클립은", (studio: Studio) => studio.h().handleMotionClipSelect(lastCut("vrma-sword-slash"))],
  ])("%s 두 발을 함께 딛고, 앞 자세에서 잠근 관절만 남긴다", async (_name, select) => {
    const studio = await openStudio({ withDocument: false, model });
    const body = (name: string) => /Leg|Foot|Arm|Hand|Shoulder|hips|spine|hest|neck|head/u.test(name);
    const slash = () => choose(studio, () => select(studio));
    await slash();
    for (const foot of FEET) expect(Math.abs(lowestShownHeight(studio.vrm, foot)), foot).toBeLessThan(0.01);
    const alone = studio.shown();
    // 만세는 데생 인형에서 옮긴 자세가 적지 않는 어깨까지 들어 올린다.
    await choose(studio, () => studio.h().handlePoseSelect("xp_cheer_both"));
    await slash();
    expect(differences(alone, studio.shown(), body)).toEqual({});

    await studio.undo();
    const arm = ["leftUpperArm", "leftLowerArm", "leftHand"] as const;
    const raised = arm.map((bone) => studio.h().customBones[bone]);
    act(() => { studio.h().setLockedPoseBones([...arm]); });
    await slash();
    expect(studio.h().jointHandleStatus).toBe("잠긴 관절 3개는 유지하고 포즈를 적용했어요.");
    expect(arm.map((bone) => studio.h().customBones[bone])).toEqual(raised);
    expect(differences(alone, studio.shown(), (name) => body(name) && !(arm as readonly string[]).includes(name))).toEqual({});

    // 발을 바닥에 맞출 때도 접어서 잠근 다리는 펴지 않는다.
    await choose(studio, () => studio.h().handlePoseSelect("xp_kneel"));
    const leg = ["leftUpperLeg", "leftLowerLeg", "leftFoot"] as const;
    const folded = leg.map((bone) => studio.h().customBones[bone]);
    act(() => { studio.h().setLockedPoseBones([...leg]); });
    await slash();
    expect(leg.map((bone) => studio.h().customBones[bone])).toEqual(folded);
  }, 60_000);

  it("한 발로 서거나 공중에 뜬 클립은 다리를 적힌 그대로 둔다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    for (const clipId of ["vrma-wall-lean", "vrma-cheer-jump"]) {
      const cut = lastCut(clipId);
      await choose(studio, () => studio.h().handleMotionClipSelect(cut));
      expect(studio.h().customBones, clipId).toEqual(retargetStudioVrmPresetPose(studio.vrm, cut.bones));
    }
  }, 60_000);

  it("몸이 오르내리는 자세로 바꿔도 고정한 손은 새 높이에서 제자리를 짚는다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    await choose(studio, () => studio.h().handlePoseSelect("xp_kneel"));
    // 꿇어앉아 손을 들어도, 서서 손을 내려도 닿는 높이다.
    studio.moveLeftHand([0.15, 0.95, 0.2]);
    await studio.settle();
    const steps: [name: string, run: () => void][] = [
      ["웹툰 포즈", () => studio.h().handleWebtoonPoseSelect("dialogue-explaining-gesture")],
      ["무릎 꿇기", () => studio.h().handlePoseSelect("xp_kneel")],
      ["사진 포즈", () => { expect(studio.h().handlePhotoPoseApply(STANDING_PHOTO)).toBe(true); }],
    ];
    for (const [name, run] of steps) {
      expect(await choose(studio, run), name).toBeCloseTo(0, 3);
      expect(studio.fromPin(), name).toBeLessThan(0.005);
    }
  }, 60_000);

  it("좌우 반전 · 자연스럽게 · 상체 펴기는 몸과 바닥 사이를 그대로 두고, 실행 취소 한 번에 처음 높이로 돌아온다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    const tidy: [name: string, run: () => void][] = [
      ["좌우 반전", () => studio.h().handleMirrorPose("all")],
      ["다리 반전", () => studio.h().handleMirrorPose("legs")],
      ["자연스럽게", () => studio.h().handleNaturalizePose()],
      ["상체 펴기", () => studio.h().handleStraightenUpperBody()],
    ];
    for (const pose of ["xp_lying_down", "xp_sit_floor", "jump"]) {
      const placed = await choose(studio, () => studio.h().handlePoseSelect(pose));
      const { customYOffset } = studio.h();
      const start = studio.shown();
      const { index } = studio.history();
      for (const [name, run] of tidy) {
        expect(await choose(studio, run), `${pose} ${name}`).toBeCloseTo(placed, 3);
        const { customYOffset: tidied } = studio.h();
        if (studio.history().index === index) continue;
        expect(studio.history().index, `${pose} ${name}`).toBe(index + 1);
        await studio.undo();
        expect(studio.h().customYOffset, `${pose} ${name} 실행 취소`).toBe(customYOffset);
        expect(differences(start, studio.shown()), `${pose} ${name} 실행 취소`).toEqual({});
        await studio.redo();
        expect(studio.h().customYOffset, `${pose} ${name} 다시 실행`).toBe(tidied);
        await studio.undo();
      }
    }
  }, 120_000);

  it("체형을 바꿔도 앉거나 선 몸은 바닥에 닿아 있고, 실행 취소 한 번에 체형과 높이가 함께 돌아온다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    const legs = (legLength: number) => () => {
      const { avatarForgeState } = studio.h();
      studio.h().handleAvatarForgeChange({ ...avatarForgeState, proportions: { ...avatarForgeState.proportions, legLength } });
    };
    for (const pose of ["xp_sit_floor", "xp_chair_sit", "default"]) {
      await choose(studio, () => studio.h().handlePoseSelect(pose));
      const { customYOffset } = studio.h();
      const { index } = studio.history();
      for (const legLength of [1.3, 0.7]) {
        expect(await choose(studio, legs(legLength)), `${pose} 다리 ${legLength}`).toBeCloseTo(0, 3);
        expect(studio.history().index).toBe(index + 1);
        await studio.undo();
        expect(studio.h().avatarForgeState.proportions.legLength).toBe(1);
        expect(studio.h().customYOffset, `${pose} 실행 취소`).toBe(customYOffset);
      }
    }
    // 원고와 프로젝트는 체형과 높이를 따로 적어 두므로, 되살릴 때는 적힌 높이를 고치지 않는다.
    const { avatarForgeState, customYOffset } = studio.h();
    await choose(studio, () => studio.h().handleAvatarForgeChange(
      { ...avatarForgeState, proportions: { ...avatarForgeState.proportions, legLength: 1.3 } }, { keepsHeight: true },
    ));
    expect(studio.h().customYOffset).toBe(customYOffset);
  }, 120_000);

  it("옮긴 몸을 초기화하면 높이 0이 아니라 자세가 처음 놓인 자리로 돌아온다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    const poses: [name: string, run: () => void][] = [
      ["의자 앉기", () => studio.h().handlePoseSelect("xp_chair_sit")],
      ["점프", () => studio.h().handlePoseSelect("jump")],
      ["웹툰 날아차기", () => studio.h().handleWebtoonPoseSelect("action-dynamic-jump-kick")],
      ["환호 도약 클립", () => studio.h().handleMotionClipSelect(lastCut("vrma-cheer-jump"))],
    ];
    for (const [name, run] of poses) {
      const placed = await choose(studio, run);
      const { customYOffset } = studio.h();
      await choose(studio, () => {
        studio.h().setPoseTranslations({ version: 1, root: [0.3, 0.1, 0.2], hips: [0, -0.15, 0], spine: [0, 0, 0] });
        studio.h().setCustomYOffset(customYOffset + 0.3);
      });
      expect(await choose(studio, () => studio.h().handleResetPoseTranslations()), name).toBeCloseTo(placed, 3);
      expect(studio.h().customYOffset, name).toBeCloseTo(customYOffset, 3);
      expect(studio.h().poseTranslations, name).toMatchObject({ root: [0, 0, 0], hips: [0, 0, 0] });
    }
  }, 60_000);

  it("다리가 나오지 않은 사진은 작가가 띄워 둔 만큼을 지킨다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    await choose(studio, () => studio.h().handlePoseSelect("xp_chair_sit"));
    await choose(studio, () => studio.h().setCustomYOffset((height) => height + 0.12));
    for (const photo of PHOTOS_WITHOUT_LEGS) {
      expect(await choose(studio, () => { expect(studio.h().handlePhotoPoseApply(photo)).toBe(true); })).toBeCloseTo(0.12, 3);
    }
  }, 60_000);

  it("고정한 웹캠 자세는 두 다리가 다 보였을 때만 바닥에 놓고, 실행 취소 한 번에 되돌린다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    act(() => { studio.h().handleYOffsetChange(0.15); });
    await studio.settle();
    const start = studio.shown();
    const freeze = async (standing: boolean) => {
      act(() => { studio.h().setWebcamActive(true); });
      studio.h().trackingDataRef.current = { faceDetected: true, standing, bones: CROUCHED, expressions: {} };
      return choose(studio, () => { studio.h().handleCapturePose(); });
    };
    // 다리를 짐작만 한 화면에서는 골반 높이를 지키므로, 접은 다리만큼 발이 뜬다.
    expect(await freeze(false)).toBeGreaterThan(0.3);
    expect(studio.h().customYOffset).toBe(0.15);
    await studio.undo();
    expect(await freeze(true)).toBeCloseTo(0, 3);
    await studio.undo();
    expect(differences(start, studio.shown())).toEqual({});
    expect(studio.h().customYOffset).toBe(0.15);
    act(() => { studio.h().setRigFloorHeight(0.2); });
    expect(await freeze(true)).toBeCloseTo(0.2, 3);
  }, 60_000);
});

it.each([
  ["손끝이 발보다 낮은", "Nightmare.vrm", [["vrma-cheer-jump", 0], ["vrma-dramatic-turn", 3]]],
  ["골반이 넓고 다리가 짧은", "Teddy.vrm", [["vrma-greeting-wave", 3]]],
] as const)("%s 캐릭터도 두 발로 서는 모션 클립에서는 두 발을 다 딛는다", async (_shape, model, cuts) => {
  const studio = await openStudio({ withDocument: false, model });
  for (const [clipId, cutIndex] of cuts) {
    act(() => { studio.h().handleMotionClipSelect(evaluateStudioVrmaPresetToPose({ clipId, cutIndex })); });
    await studio.settle();
    for (const foot of FEET) expect(Math.abs(lowestShownHeight(studio.vrm, foot)), `${clipId} ${foot}`).toBeLessThan(0.01);
  }
}, 60_000);
