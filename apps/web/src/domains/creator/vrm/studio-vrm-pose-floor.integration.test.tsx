// @vitest-environment jsdom
/**
 * 고급 편집에서 자세를 고르면 캐릭터가 바닥에 놓이는지 확인한다.
 * 웹툰 · 사진 포즈에는 높이가 없어, 앞에서 고른 자세의 높이가 남으면 서 있는 캐릭터가 바닥에 묻힌다.
 */
import { act } from "@testing-library/react";
import { MathUtils } from "three";
import { describe, expect, it } from "vitest";

import { lowestShownHeight } from "./studio-vrm-bundled-character.test-fixture";
import { differences, openStudio, photoOf, type Studio } from "./studio-vrm-pose-history.test-fixture";

const d = MathUtils.degToRad;
/** 두 무릎을 살짝 굽히고 선 사진. */
const STANDING_PHOTO = photoOf({
  hips: [0, 0, 0], leftUpperLeg: [-d(20), 0, 0], leftLowerLeg: [d(35), 0, 0], rightUpperLeg: [-d(20), 0, 0], rightLowerLeg: [d(35), 0, 0],
});
/** 다리가 나오지 않은 사진. 허리 위만 나오거나, 골반까지 나와 몸이 앞으로 기운다. */
const UPPER_BODY = { chest: [d(5), 0, 0], leftUpperArm: [0, 0, -d(60)], rightUpperArm: [0, 0, d(60)] } as const;
const PHOTOS_WITHOUT_LEGS = [photoOf({ ...UPPER_BODY }), photoOf({ ...UPPER_BODY, hips: [d(12), 0, 0] })];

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
      ["기본", () => studio.h().handlePoseSelect("default")],
    ];
    const { entries } = studio.history();
    for (const [name, run] of steps) expect(await choose(studio, run), name).toBeCloseTo(0, 3);
    expect(studio.history().entries, "고를 때마다 한 번씩 기록한다").toBe(entries + steps.length);
    for (const [move, times] of [[studio.undo, 5], [studio.redo, 5]] as const) {
      for (let step = 0; step < times; step += 1) {
        await move();
        expect(lowestShownHeight(studio.vrm), `${move.name} ${step + 1}`).toBeCloseTo(0, 3);
      }
    }
  }, 90_000);

  it("뛰는 자세는 바닥에서 띄우고, 리그에서 옮긴 바닥을 따른다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    expect(await choose(studio, () => studio.h().handlePoseSelect("jump"))).toBeGreaterThan(0.1);
    expect(await choose(studio, () => studio.h().handleWebtoonPoseSelect("action-dynamic-jump-kick"))).toBeGreaterThan(0.1);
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

  it("웹툰 포즈는 두 발을 함께 딛고, 앞 자세에서 잠근 관절만 남긴다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    const body = (name: string) => /Leg|Foot|Arm|Hand|Shoulder|hips|spine|hest|neck|head/u.test(name);
    const slash = () => choose(studio, () => studio.h().handleWebtoonPoseSelect("action-sword-slash"));
    await slash();
    for (const foot of ["leftFoot", "rightFoot"] as const) expect(Math.abs(lowestShownHeight(studio.vrm, foot)), foot).toBeLessThan(0.01);
    const alone = studio.shown();
    // 만세는 웹툰 포즈가 적지 않는 어깨까지 들어 올린다.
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

  it("옮긴 몸을 초기화하면 높이 0이 아니라 자세가 처음 놓인 자리로 돌아온다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    const poses: [name: string, run: () => void][] = [
      ["의자 앉기", () => studio.h().handlePoseSelect("xp_chair_sit")],
      ["점프", () => studio.h().handlePoseSelect("jump")],
      ["웹툰 날아차기", () => studio.h().handleWebtoonPoseSelect("action-dynamic-jump-kick")],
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
});
