// @vitest-environment jsdom
/** 「캐릭터 회전」은 인물 전체가 향한 쪽만 바꾼다. 돌려 둔 채로 포즈를 고르거나 고쳐도 앞을 볼 때와 같은 자세여야 한다. */
import { act, renderHook } from "@testing-library/react";
import { MathUtils, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { differences, HAND_TARGET, openStudio, type Studio } from "./studio-vrm-pose-history.test-fixture";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "./studio-vrm-pose-translations";
import { useStudioVrmPinnedFacing } from "./useStudioVrmPinnedFacing";

/** 90°를 넘겨 돌린다. 앞뒤 축과 좌우 축이 모두 바뀌어, 화면 기준으로 계산하는 곳이 있으면 드러난다. */
const TURNED = 130;

const turnTo = async ({ h, settle }: Studio, degrees: number) => {
  act(() => { h().setBodyRotation(MathUtils.degToRad(degrees)); });
  await settle();
};
const choose = async ({ h, settle }: Studio, id: string) => {
  act(() => { h().handlePoseSelect(id); });
  await settle();
};
const handAt = ({ vrm }: Studio, name: "leftHand" | "rightHand") => {
  vrm.scene.updateMatrixWorld(true);
  return vrm.humanoid.getNormalizedBoneNode(name)!.getWorldPosition(new Vector3());
};
const turnChest = async ({ h, settle }: Studio) => {
  for (const [phase, degrees] of [["start", 0], ["move", 10], ["end", 10]] as const) {
    act(() => { h().handleViewportJointRotationGesture("chest", [0, degrees, 0], phase); });
  }
  await settle();
};

describe.each([["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"]])("몸을 돌려 둔 %s 캐릭터", (_version, model) => {
  it("포즈를 고르거나 고른 뒤 다시 입혀도 앞을 볼 때와 자세가 같다", async () => {
    const { h, shown, settle } = await openStudio({ withDocument: false, model });
    const turn = (degrees: number) => { act(() => { h().setBodyRotation(MathUtils.degToRad(degrees)); }); };
    const pick = (id: string) => { act(() => { h().handlePoseSelect(id); }); };
    for (const id of ["run", "crossArms", "xp_wave_greeting"]) {
      turn(0);
      pick(id);
      const facingFront = shown();

      turn(TURNED);
      // 높이만 바꿔도 같은 포즈를 다시 입힌다.
      act(() => { h().setCustomYOffset(0.02); });
      expect(differences(facingFront, shown()), `${id} 다시 입힘`).toEqual({});

      pick("default");
      pick(id);
      await settle();
      expect(differences(facingFront, shown()), `${id} 고름`).toEqual({});
    }
  }, 30_000);
});

describe("손을 고정한 캐릭터를 돌릴 때", () => {
  async function openPinned() {
    const studio = await openStudio({ withDocument: false });
    await choose(studio, "default");
    studio.moveLeftHand();
    await studio.settle();
    return { studio, pinned: studio.shown() };
  }
  /** 앞을 보던 때의 자리를 몸이 돈 만큼 옮긴 곳. */
  const carried = (point: Vector3) => point.clone().applyAxisAngle(new Vector3(0, 1, 0), MathUtils.degToRad(TURNED));

  it("고정점이 몸과 함께 돌아 자세가 그대로고, 실행 취소 한 번에 둘 다 돌아온다", async () => {
    const { studio, pinned } = await openPinned();
    const before = studio.history();

    // 슬라이더를 끌면 값이 여러 번 들어온다.
    for (const degrees of [15, 60, 95, TURNED]) await turnTo(studio, degrees);
    expect(differences(pinned, studio.shown())).toEqual({});
    expect(handAt(studio, "leftHand").distanceTo(carried(new Vector3(...HAND_TARGET)))).toBeLessThan(0.001);
    expect(studio.h().ikConstraints[0]!.target).toEqual(
      carried(new Vector3(...HAND_TARGET)).toArray().map((value) => expect.closeTo(value, 6)),
    );

    await turnTo(studio, 0);
    expect(differences(pinned, studio.shown())).toEqual({});
    expect(studio.fromPin()).toBeLessThan(0.001);

    await turnTo(studio, TURNED);
    expect(studio.history().index).toBeGreaterThan(before.index);
    await studio.undo();
    expect(studio.h().bodyRotation).toBe(0);
    expect(studio.h().ikConstraints[0]!.target).toEqual(HAND_TARGET.map((value) => expect.closeTo(value, 6)));
    expect(differences(pinned, studio.shown())).toEqual({});
    expect(studio.fromPin()).toBeLessThan(0.001);
  }, 60_000);

  it("돌린 고정점이 화면에 오기 전에 몸이 또 돌아도 놓치지 않는다", () => {
    type Pins = Parameters<typeof useStudioVrmPinnedFacing>[0];
    const setIkConstraints = vi.fn<Pins["setIkConstraints"]>();
    const pins: Pins["ikConstraints"] = [{ effector: "leftHand", enabled: true, locked: true, target: [0, 1, 1], pole: null }];
    const { rerender } = renderHook(
      (state: Pick<Pins, "ikConstraints" | "bodyRotation">) => useStudioVrmPinnedFacing({
        ...state, setIkConstraints, poseTranslations: EMPTY_STUDIO_VRM_POSE_TRANSLATIONS,
      }),
      { initialProps: { ikConstraints: pins, bodyRotation: 0 } },
    );
    rerender({ ikConstraints: pins, bodyRotation: MathUtils.degToRad(40) });
    // 첫 번째로 돌린 고정점과 두 번째 몸 각도가 한 화면에 함께 들어온다.
    rerender({ ikConstraints: setIkConstraints.mock.lastCall![0] as Pins["ikConstraints"], bodyRotation: MathUtils.degToRad(90) });
    expect(setIkConstraints).toHaveBeenCalledTimes(2);
    expect(setIkConstraints.mock.lastCall![0]).toEqual([{ ...pins[0], target: [1, 1, 0].map((value) => expect.closeTo(value, 10)) }]);
  });

  it("돌린 뒤에도 다른 관절을 고칠 수 있고 손은 몸에 붙은 자리를 지킨다", async () => {
    const { studio } = await openPinned();
    await turnChest(studio);
    const facingFront = studio.shown();
    await studio.undo();

    await turnTo(studio, TURNED);
    await turnChest(studio);
    expect(differences(facingFront, studio.shown())).toEqual({});
  }, 60_000);

  it("좌우 반전은 화면이 아니라 몸을 기준으로 고정점을 옮긴다", async () => {
    const { studio } = await openPinned();
    act(() => { studio.h().handleMirrorPose("all"); });
    await studio.settle();
    const facingFront = studio.shown();
    const hand = handAt(studio, "rightHand");
    await studio.undo();

    await turnTo(studio, TURNED);
    act(() => { studio.h().handleMirrorPose("all"); });
    await studio.settle();
    expect(studio.h().ikConstraints.map(({ effector }) => effector)).toEqual(["rightHand"]);
    expect(differences(facingFront, studio.shown())).toEqual({});
    expect(handAt(studio, "rightHand").distanceTo(carried(hand))).toBeLessThan(0.001);
  }, 60_000);
});
