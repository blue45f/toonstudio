// @vitest-environment jsdom
/** 화면의 자세를 원고에 적고 다시 입혀도 손이 돌아가지 않는지 확인한다. 손목은 자세를 입힐 때 저절로 돌아가므로 적힌 각도와 보이는 각도가 다르다. */
import { act, cleanup } from "@testing-library/react";
import { Quaternion } from "three";
import { expect, it } from "vitest";

import { isCharacterPoseBodyBone } from "../character-platform/pose-document/character-pose-runtime-adapter";
import { isStudioHumanoidBoneName } from "./humanoid-bones";
import { differences, openStudio, type ShownPose, type Studio } from "./studio-vrm-pose-history.test-fixture";

/** 원고에 적힌 관절 회전. */
const written = (studio: Studio): ShownPose => Object.fromEntries(
  Object.entries(studio.authoring()!.snapshot.document.pose.bones).flatMap(([name, rotation]) =>
    isStudioHumanoidBoneName(name) ? [[name, new Quaternion(...rotation)]] : []),
);

// 고치기 전에는 고른 자세를 원고가 되입히면서 손이 28~34° 돌아갔다.
it.each([["sample.vrm", "think"], ["AliciaSolid.vrm", "default"], ["AliciaSolid.vrm", "think"]])(
  "%s: %s 자세를 원고에 적고, 되돌리고, 저장했다 다시 열어도 손이 그대로다", async (model, pose) => {
    const plain = await openStudio({ withDocument: false, model });
    const opening = plain.shown();
    act(() => { plain.h().handlePoseSelect(pose); });
    await plain.settle();
    const chosen = plain.shown();
    cleanup();

    const studio = await openStudio({ withDocument: true, model });
    expect(differences(opening, studio.shown()), "처음 연 자세").toEqual({});
    act(() => { studio.h().handlePoseSelect(pose); });
    await studio.settle();
    expect(differences(chosen, written(studio)), "원고").toEqual({});
    expect(differences(chosen, studio.shown()), "원고를 입힌 화면").toEqual({});
    await studio.undo();
    expect(differences(opening, studio.shown()), "실행 취소").toEqual({});
    await studio.redo();
    expect(differences(chosen, studio.shown()), "다시 실행").toEqual({});
    await act(async () => { await studio.authoring()!.saveNow(); });
    cleanup();

    // 손 모양은 자세와 따로 저장하므로 몸 관절만 견준다.
    const reopened = await openStudio({ withDocument: true, model });
    expect(differences(chosen, written(reopened)), "다시 연 원고").toEqual({});
    expect(differences(chosen, reopened.shown(), isCharacterPoseBodyBone), "다시 연 화면").toEqual({});
  }, 60_000,
);
