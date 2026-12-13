import { describe, expect, it } from "vitest";
import {
  protectMannequinFingers,
  readMannequinGrip,
  setMannequinGrip,
  type StudioFingerLocks,
  type StudioLockedFinger,
} from "./studio-mannequin-finger-locks";
import { STUDIO_MANNEQUIN_FINGER_NAMES } from "./studio-mannequin-model";
import type { StudioMannequinHandState } from "./studio-mannequin-ecorche-anatomy";

const hands: StudioMannequinHandState = {
  fingerPose: { left: { index: [12, 34, 56] }, right: { index: [67, 78, 89] } },
  leftSplayDeg: { index: -13, middle: 4 },
  rightSplayDeg: { index: 9 },
};

describe("인물별 손가락 고정", () => {
  it("세 마디와 벌림의 유무를 손마다 보존하고 나머지는 프리셋대로 바꾼다", () => {
    const locks: StudioFingerLocks = new Set<StudioLockedFinger>(["lead-left-index", "lead-right-little"]);
    const proposed = { ...setMannequinGrip(hands, "both", 80), leftSplayDeg: {}, rightSplayDeg: { little: 13 } };
    const edited = protectMannequinFingers(locks, "lead", hands, proposed);
    expect(edited.fingerPose.left?.index).toEqual([12, 34, 56]);
    expect(edited.fingerPose.left?.middle).toEqual([80, 80, 80]);
    expect(edited.fingerPose.right?.index).toEqual([80, 80, 80]);
    expect(edited.fingerPose.right?.little).toBeUndefined();
    expect(edited.leftSplayDeg).toEqual({ index: -13 });
    expect(edited.rightSplayDeg).toEqual({});
    expect(proposed.rightSplayDeg).toEqual({ little: 13 });
    expect(hands.leftSplayDeg).toEqual({ index: -13, middle: 4 });
    expect(protectMannequinFingers(locks, "partner", hands, proposed)).toBe(proposed);
    expect(protectMannequinFingers(new Set(), "lead", hands, proposed)).toBe(proposed);
  });

  it("전부 고정된 손은 변경하지 않고 함께 조절하는 상대의 열린 마디만 평균에 포함한다", () => {
    const locks = new Set<StudioLockedFinger>();
    for (const finger of STUDIO_MANNEQUIN_FINGER_NAMES) locks.add(`partner-left-${finger}`);
    expect(readMannequinGrip([["partner", hands]], "left", locks)).toBeNull();
    const closed = setMannequinGrip(hands, "left", 120);
    expect(closed.fingerPose.right).toBe(hands.fingerPose.right);
    expect(closed.leftSplayDeg).toBe(hands.leftSplayDeg);
    expect(protectMannequinFingers(locks, "partner", hands, closed)).toBe(hands);
    expect(readMannequinGrip([["lead", closed], ["partner", hands]], "left", locks)).toBe(100);
    expect(readMannequinGrip([["lead", hands]], "left", locks)).toBe(7);
    const opened = setMannequinGrip(hands, "right", -2);
    expect(readMannequinGrip([["partner", opened]], "right", locks)).toBe(0);
  });
});
