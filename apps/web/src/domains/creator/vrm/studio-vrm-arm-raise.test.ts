/**
 * 손을 몸 옆에서 머리 위까지 1cm씩 끌어 올려도 팔꿈치가 튀지 않고 손이 목표를 따라오는지 본다. 어깨 한계에 걸린 위팔을
 * 한계에서 자르기만 하면 어느 순간 팔꿈치가 15cm 가까이 건너뛰고 손은 목표에서 8cm까지 벗어난다.
 */
import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { MathUtils, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";

import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { bakeStudioVrmRuntimePose } from "./studio-vrm-pose-bake";
import { findPoseById } from "./studio-vrm-poser-helpers";
import { applyPoserVisualState } from "./studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";
import { solveStudioVrmUserIk } from "./studio-vrm-user-ik";

let vrm: VRM;
afterEach(() => { VRMUtils.deepDispose(vrm.scene); });

const at = (bone: "leftUpperArm" | "rightUpperArm" | "leftLowerArm" | "rightLowerArm" | "leftHand" | "rightHand") => (
  vrm.humanoid.getNormalizedBoneNode(bone)!.getWorldPosition(new Vector3())
);

/** 어깨에서 팔 길이의 `reach`배 떨어진 호를 따라 손을 올리며, 팔꿈치가 한 번에 건너뛴 거리와 손이 벗어난 거리의 최댓값(cm)을 잰다. */
function raise(side: "left" | "right", reach: number, tilt: number) {
  const [shoulder, elbow, hand] = [at(`${side}UpperArm`), at(`${side}LowerArm`), at(`${side}Hand`)];
  const radius = (shoulder.distanceTo(elbow) + elbow.distanceTo(hand)) * reach;
  const outward = side === "left" ? 1 : -1;
  const bakedPose = bakeStudioVrmRuntimePose(vrm)!;
  let before: Vector3 | null = null;
  let [jump, miss] = [0, 0];
  for (let angle = 0; angle <= Math.PI; angle += 0.01 / radius) {
    const target = shoulder.clone().addScaledVector(
      new Vector3(outward * Math.sin(angle) * Math.cos(tilt), -Math.cos(angle), Math.sin(angle) * Math.sin(tilt)), radius,
    );
    const solved = solveStudioVrmUserIk(vrm, { effector: `${side}Hand`, targetWorld: target, jointProfile: "neutral", dragging: true, bakedPose })!;
    const place = new Vector3(...solved.solvedMiddleWorld);
    if (before) jump = Math.max(jump, place.distanceTo(before) * 100);
    miss = Math.max(miss, new Vector3(...solved.effectiveTargetWorld).distanceTo(target) * 100);
    before = place;
  }
  return { jump, miss };
}

describe.each([["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"]])("%s", (_kind, file) => {
  it.each(["default", "crossArms"])("「%s」에서 손을 옆으로 머리 위까지 올려도 팔꿈치가 튀지 않는다", async (id) => {
    vrm = await loadBundledCharacter(file);
    applyPoserVisualState(vrm, { bones: retargetStudioVrmPresetPose(vrm, findPoseById(id)!.bones) });
    const off: string[] = [];
    for (const side of ["left", "right"] as const) for (const reach of [0.6, 0.8, 0.95]) for (const tilt of [-20, 0, 20]) {
      const { jump, miss } = raise(side, reach, MathUtils.degToRad(tilt));
      if (jump > 6 || miss > 1.5) off.push(`${side} ${reach} ${tilt}° 팔꿈치 ${jump.toFixed(1)}cm 손 ${miss.toFixed(1)}cm`);
    }
    expect(off).toEqual([]);
  });
});
