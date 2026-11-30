import { describe, expect, it } from "vitest";

import { createAvatarForgeState, sanitizeAvatarForgeState } from "./studio-vrm-avatar-forge";
import {
  studioVrmBodyUnit,
  studioVrmLegStops,
  studioVrmTorsoAnchors,
  studioVrmTorsoSkin,
} from "./studio-vrm-humanoid-body-frame";
import { buildStudioVrmHumanoidMesh } from "./studio-vrm-humanoid-mesh";
import { buildStudioVrmRig } from "./studio-vrm-humanoid-rig";
import { createStudioVrmProportions, NEUTRAL_STUDIO_VRM_PROPORTIONS } from "./studio-vrm-proportion-core";

const BODIES = [
  { id: "중립", proportions: NEUTRAL_STUDIO_VRM_PROPORTIONS },
  { id: "3두신 SD", proportions: createStudioVrmProportions("sd-chibi-3") },
  { id: "긴 다리", proportions: { ...NEUTRAL_STUDIO_VRM_PROPORTIONS, legLength: 1.55 } },
  { id: "작은 키", proportions: { ...NEUTRAL_STUDIO_VRM_PROPORTIONS, overallHeight: 0.55 } },
];

describe("생성 휴머노이드 몸 틀", () => {
  it.each(BODIES)("$id: 몸통 높이 앵커가 가랑이 → 엉덩이 → 허리 → 가슴 → 어깨 → 목 순으로 오른다", ({ proportions }) => {
    const rig = buildStudioVrmRig({ proportions });
    const anchors = studioVrmTorsoAnchors(rig);
    const order = [anchors.crotchY, anchors.hipsY, anchors.waistY, anchors.chestY, anchors.shoulderY, anchors.trapY, anchors.neckBaseY, anchors.neckMidY, anchors.neckTopY];
    order.slice(1).forEach((y, index) => expect(y, `앵커 ${index + 1}`).toBeGreaterThan(order[index]!));
  });

  it.each(BODIES)("$id: 몸통 가중치가 엉덩이 아래는 hips 하나, 목 밑동 위는 spine·head 로 섞인다", ({ proportions }) => {
    const rig = buildStudioVrmRig({ proportions });
    const { h, hipsY, neckBaseY, neckTopY } = studioVrmTorsoAnchors(rig);
    const weightOf = (y: number, bone: "hips" | "spine" | "head") =>
      studioVrmTorsoSkin(rig, y, h).filter(([joint]) => joint === rig.jointIndex[bone]).reduce((sum, [, weight]) => sum + weight, 0);
    expect(weightOf(hipsY - 0.05 * h, "hips")).toBe(1);
    expect(weightOf(neckTopY + 0.01 * h, "head")).toBe(1);
    const neck = (neckBaseY + neckTopY) / 2;
    expect(weightOf(neck, "spine") + weightOf(neck, "head")).toBeCloseTo(1, 12);
    expect(weightOf(neck, "head")).toBeGreaterThan(0);
    expect(weightOf(neck, "spine")).toBeGreaterThan(0);
  });

  it.each(BODIES)("$id: 다리 단면표가 Body 메시의 다리 링을 그대로 만든다", ({ proportions }) => {
    // 치마가 다리 굵기를 이 표로 재므로, 메시가 실제로 쓰는 단면과 같아야 한다.
    const state = sanitizeAvatarForgeState({ ...createAvatarForgeState(), proportions });
    const mesh = buildStudioVrmHumanoidMesh(state);
    const rig = mesh.rig;
    const unit = studioVrmBodyUnit(rig);
    const body = mesh.parts.find((part) => part.meshName === "Body_Skin");
    if (!body) throw new Error("expected the Body mesh");
    const positions = body.primitives.flatMap((primitive) => Array.from(primitive.positions));
    for (const side of [1, -1] as const) {
      const centerX = rig.worldRest[side > 0 ? "leftUpperLeg" : "rightUpperLeg"][0];
      for (const [y, rx, rz] of studioVrmLegStops(rig, side)) {
        let widest = 0;
        let deepest = 0;
        let count = 0;
        for (let vertex = 0; vertex < positions.length / 3; vertex += 1) {
          const [px, py, pz] = [positions[vertex * 3]!, positions[vertex * 3 + 1]!, positions[vertex * 3 + 2]!];
          if (Math.abs(py - y) > 1e-5 || Math.sign(px - 0) !== side || Math.abs(px - centerX) > rx * unit * 1.01) continue;
          widest = Math.max(widest, Math.abs(px - centerX));
          deepest = Math.max(deepest, Math.abs(pz));
          count += 1;
        }
        expect(count, `side ${side} y ${y.toFixed(4)}`).toBeGreaterThan(0);
        expect(widest).toBeCloseTo(rx * unit, 5);
        expect(deepest).toBeCloseTo(rz * unit, 5);
      }
    }
  });
});
