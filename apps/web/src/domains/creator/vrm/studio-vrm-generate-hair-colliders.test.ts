import { describe, expect, it } from "vitest";

import { buildStudioVrmGeneratedHairColliders } from "./studio-vrm-generate-hair-colliders";
import type { StudioVrmHairRig } from "./studio-vrm-hair-rig";
import { buildStudioVrmRig, STUDIO_VRM_RIG_NEUTRAL_HEIGHT } from "./studio-vrm-humanoid-rig";

describe("buildStudioVrmGeneratedHairColliders", () => {
  it("헤어가 아래팔·손 콜라이더 반경을 줄여도 tail 오프셋을 fitted 반경에 맞춰 손목·손 관절 빈틈을 남기지 않는다", () => {
    const rig = buildStudioVrmRig({});
    const elbow = rig.worldRest.leftLowerArm;
    const wrist = rig.worldRest.leftHand;
    const midX = (elbow[0] + wrist[0]) / 2;
    const nominalLowerArm = 0.018 * rig.heightScale * STUDIO_VRM_RIG_NEUTRAL_HEIGHT;
    // 아래팔 세그먼트로부터 nominal * 0.72 거리(정지 여유 < nominal, floor 0.5*nominal 이상)에 헤어 마디 배치
    const hairRig: StudioVrmHairRig = {
      version: 2,
      chains: [
        {
          id: "sleeve-hair",
          kind: "strand",
          zone: "side",
          jointOffset: 0,
          stiffness: 1,
          gravityPower: 0.2,
          dragForce: 0.4,
          joints: [
            {
              name: "Hair_root",
              worldRest: [midX, elbow[1] + nominalLowerArm * 0.72, elbow[2]],
              localTranslation: [0, 0, 0],
              hitRadius: 0.001,
            },
            {
              name: "Hair_01",
              worldRest: [midX, elbow[1] + nominalLowerArm * 0.72, elbow[2]],
              localTranslation: [0, 0, 0],
              hitRadius: 0.001,
            },
          ],
        },
      ],
      joints: [],
      bindings: new Map(),
    };

    const result = buildStudioVrmGeneratedHairColliders(
      hairRig,
      rig,
      0,
      () => 1,
      2,
    );
    const leftLowerArmGroup = result.colliderGroups.find((group) => group.name === "LeftLowerArm");
    const leftLowerArm = leftLowerArmGroup
      ? result.colliders[leftLowerArmGroup.colliders[0] ?? -1]
      : undefined;
    expect(leftLowerArm).toBeDefined();
    if (!leftLowerArm) return;

    expect(leftLowerArm.radius).toBeLessThan(nominalLowerArm * 0.8);
    expect(leftLowerArm.radius).toBeGreaterThanOrEqual(nominalLowerArm * 0.5);
    // 반구가 정확히 손목 관절 위치(localTranslation.leftHand.x)에 닿도록 tail + radius가 일치해야 한다.
    const wristSpan = Math.abs(rig.localTranslation.leftHand[0]);
    expect(Math.abs(leftLowerArm.tail[0]) + leftLowerArm.radius).toBeCloseTo(wristSpan, 6);
  });
});
