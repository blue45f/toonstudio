import { describe, expect, it } from "vitest";

import { createAvatarForgeState, sanitizeAvatarForgeState, type AvatarForgeState } from "./studio-vrm-avatar-forge";
import { withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { STUDIO_VRM_SKIRT_BONES, type StudioVrmSkirtAuthoring } from "./studio-vrm-generate-outfit";
import { studioVrmBodyUnit } from "./studio-vrm-humanoid-body-frame";
import { buildStudioVrmHumanoidMesh } from "./studio-vrm-humanoid-mesh";
import { buildStudioVrmRig, STUDIO_VRM_RIG_BONES } from "./studio-vrm-humanoid-rig";
import { createStudioVrmProportions } from "./studio-vrm-proportion-core";
import { STUDIO_VRM_SKIRT_COLUMNS, studioVrmSkirtRows } from "./studio-vrm-generate-skirt-mesh";
import {
  buildStudioVrmSkirtRig,
  STUDIO_VRM_SKIRT_CHAIN_IDS,
  STUDIO_VRM_SKIRT_CLOTH,
  studioVrmSkirtOuterSection,
  studioVrmSkirtRigInverseBindMatrices,
  studioVrmSkirtSectionPoint,
  studioVrmSkirtSkin,
} from "./studio-vrm-generate-skirt-rig";

import type { StudioVrmExportPrimitive } from "./studio-vrm-export-plan";

const TURN = Math.PI * 2;

/** 시험 체형 7종 — 중립, 극단 비율 프리셋, 다리·키 극단, 몸통 극단. */
const BODIES: readonly (readonly [string, Readonly<Record<string, unknown>>])[] = [
  ["neutral", {}],
  ["sd-chibi-3", { ...createStudioVrmProportions("sd-chibi-3") }],
  ["runway-9", { ...createStudioVrmProportions("runway-9") }],
  ["legLength 1.55", { legLength: 1.55 }],
  ["overallHeight 0.55", { overallHeight: 0.55 }],
  ["overallHeight 1.6", { overallHeight: 1.6 }],
  ["torso 1.3 · legs 0.7", { torsoLength: 1.3, legLength: 0.7 }],
];

function shaped(patch: Readonly<Record<string, unknown>>, bottoms: Omit<StudioVrmSkirtAuthoring, "style"> = {}): AvatarForgeState {
  const base = createAvatarForgeState("natural-short");
  const state = sanitizeAvatarForgeState({ ...base, proportions: { ...base.proportions, ...patch } });
  return withAvatarForgeVrmAuthoring(state, { outfit: { bottoms: { style: "skirt", ...bottoms } } });
}

/** 스킨드 프리미티브의 선택 필드를 모두 갖춘 모양으로 좁힌다(생성 메시는 언제나 채운다). */
function complete(primitive: StudioVrmExportPrimitive) {
  const { uvs, indices, joints, weights } = primitive;
  if (!uvs || !indices || !joints || !weights) throw new Error("expected a complete skinned primitive");
  return { ...primitive, uvs, indices, joints, weights };
}

function rigOf(state: AvatarForgeState) {
  return buildStudioVrmRig({ proportions: state.proportions, face: state.face });
}

function wrap(angle: number): number {
  return ((angle % TURN) + TURN) % TURN;
}

describe("skirt rig: chains", () => {
  it("hangs ten three-bone chains off the hips in a fixed order and name scheme", () => {
    const state = shaped({});
    const rig = rigOf(state);
    const skirt = buildStudioVrmSkirtRig(rig, { style: "skirt" });
    expect(skirt.chains.map((chain) => chain.id)).toEqual([...STUDIO_VRM_SKIRT_CHAIN_IDS]);
    expect(skirt.joints).toHaveLength(STUDIO_VRM_SKIRT_CHAIN_IDS.length * (STUDIO_VRM_SKIRT_BONES + 1));
    skirt.chains.forEach((chain, chainIndex) => {
      expect(chain.jointOffset).toBe(chainIndex * (STUDIO_VRM_SKIRT_BONES + 1));
      expect(chain.joints.map((joint) => joint.name)).toEqual(
        Array.from({ length: STUDIO_VRM_SKIRT_BONES + 1 }, (_unused, step) => `SkirtJoint_${chain.id}_${step}`),
      );
      expect(skirt.joints.slice(chain.jointOffset, chain.jointOffset + chain.joints.length)).toEqual(chain.joints);
    });
    expect(new Set(skirt.joints.map((joint) => joint.name)).size).toBe(skirt.joints.length);
  });

  it("puts the side chains at 0 and π and mirrors the rest left↔right and front↔back", () => {
    for (const bottoms of [{}, { length: 1 }, { length: 1, flare: 1 }]) {
      const skirt = buildStudioVrmSkirtRig(rigOf(shaped({}, bottoms)), { style: "skirt", ...bottoms });
      const angles = skirt.chains.map((chain) => chain.angle);
      for (let index = 1; index < angles.length; index += 1) expect(angles[index]).toBeGreaterThan(angles[index - 1]!);
      expect(angles[0]).toBe(0);
      expect(angles[5]).toBeCloseTo(Math.PI, 12);
      expect(Math.max(...angles)).toBeLessThan(TURN);
      const has = (angle: number) => angles.some((other) => Math.abs(wrap(other - angle + Math.PI) - Math.PI) < 1e-9);
      for (const angle of angles) {
        expect(has(Math.PI - angle), `left-right ${angle}`).toBe(true);
        expect(has(-angle), `front-back ${angle}`).toBe(true);
      }
    }
  });

  it("aligns the front and back chains with the thighs at the middle swinging row", () => {
    for (const [label, patch] of BODIES) {
      for (const bottoms of [{}, { length: 1 }, { length: 1, flare: 1 }]) {
        const rig = rigOf(shaped(patch, bottoms));
        const skirt = buildStudioVrmSkirtRig(rig, { style: "skirt", ...bottoms });
        const front = skirt.chains.find((chain) => chain.id === "L_front")!;
        const middle = studioVrmSkirtOuterSection(rig, skirt.plan, 4 / 9);
        // 바깥면 가운데 행에서 앞 체인 열이 고관절 x 를 지난다(λ 가 범위 끝에 잘리지 않았을 때).
        expect(studioVrmSkirtSectionPoint(middle, front.angle)[0], label).toBeCloseTo(rig.worldRest.leftUpperLeg[0], 9);
        const degrees = (front.angle * 180) / Math.PI;
        expect(degrees, label).toBeGreaterThan(60);
        expect(degrees, label).toBeLessThan(75);
      }
    }
  });

  it("plants the joints on the cloth mid-surface, one bone length apart, with local moves that add up", () => {
    for (const [label, patch] of BODIES) {
      const rig = rigOf(shaped(patch, { length: 1 }));
      const skirt = buildStudioVrmSkirtRig(rig, { style: "skirt", length: 1 });
      const inset = (STUDIO_VRM_SKIRT_CLOTH / 2) * studioVrmBodyUnit(rig);
      for (const chain of skirt.chains) {
        let world = [...rig.worldRest.hips];
        chain.joints.forEach((joint, step) => {
          world = world.map((value, axis) => value + joint.localTranslation[axis]!);
          for (let axis = 0; axis < 3; axis += 1) expect(world[axis], `${label} ${joint.name}`).toBeCloseTo(joint.worldRest[axis]!, 12);
          expect(joint.worldRest[1], `${label} ${joint.name}`).toBeCloseTo(skirt.plan.rootY - step * skirt.plan.boneLength, 12);
          const section = studioVrmSkirtOuterSection(rig, skirt.plan, step / STUDIO_VRM_SKIRT_BONES);
          const expected = studioVrmSkirtSectionPoint(section, chain.angle, inset);
          for (let axis = 0; axis < 3; axis += 1) expect(joint.worldRest[axis], `${label} ${joint.name}`).toBeCloseTo(expected[axis]!, 12);
          for (const value of joint.worldRest) expect(Number.isFinite(value), label).toBe(true);
        });
      }
    }
  });

  it("writes inverse bind matrices that only undo the rest translation", () => {
    const skirt = buildStudioVrmSkirtRig(rigOf(shaped({})), { style: "skirt" });
    const matrices = studioVrmSkirtRigInverseBindMatrices(skirt);
    expect(matrices).toHaveLength(skirt.joints.length * 16);
    skirt.joints.forEach((joint, index) => {
      const [x, y, z] = joint.worldRest;
      expect(matrices.slice(index * 16, index * 16 + 16)).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1]);
    });
  });
});

describe("skirt rig: skin weights", () => {
  it("binds every skirt vertex to at most four distinct joints that sum to one", () => {
    for (const [label, patch] of BODIES) {
      const state = shaped(patch, { length: 1, flare: 1 });
      const mesh = buildStudioVrmHumanoidMesh(state);
      const primitive = complete(mesh.parts.find((part) => part.nodeName === "Bottoms")!.primitives[0]!);
      const skirtJointBase = STUDIO_VRM_RIG_BONES.length + (mesh.hairRig?.joints.length ?? 0);
      const rootJoints = new Set(mesh.skirtRig!.chains.map((chain) => skirtJointBase + chain.jointOffset));
      const vertexCount = primitive.positions.length / 3;
      for (let vertex = 0; vertex < vertexCount; vertex += 1) {
        const used = new Map<number, number>();
        let sum = 0;
        for (let slot = 0; slot < 4; slot += 1) {
          const weight = primitive.weights[vertex * 4 + slot]!;
          if (weight === 0) continue;
          const joint = primitive.joints[vertex * 4 + slot]!;
          expect(used.has(joint), `${label} vertex ${vertex} repeats joint ${joint}`).toBe(false);
          used.set(joint, weight);
          sum += weight;
        }
        expect(sum, `${label} vertex ${vertex}`).toBeCloseTo(1, 6);
        // 체인 뿌리 조인트는 three-vrm 이 회전시키지 않는 앵커라 가중치를 받지 않는다(그 몫은 hips).
        for (const joint of used.keys()) expect(rootJoints.has(joint), `${label} vertex ${vertex}`).toBe(false);
      }
    }
  });

  it("keeps the two rows above the root ring on the torso and spreads the swinging rows down the chain", () => {
    const state = shaped({}, { length: 0.6 });
    const rig = rigOf(state);
    const skirt = buildStudioVrmSkirtRig(rig, { style: "skirt", length: 0.6 });
    const jointBase = STUDIO_VRM_RIG_BONES.length;
    const rows = studioVrmSkirtRows(rig, skirt);
    expect(rows).toHaveLength(2 + STUDIO_VRM_SKIRT_BONES * 3 + 1);
    for (const row of rows) {
      for (let column = 0; column <= STUDIO_VRM_SKIRT_COLUMNS; column += 1) {
        const angle = (column / STUDIO_VRM_SKIRT_COLUMNS) * TURN;
        if (row.s === null) {
          expect(row.section.y).toBeGreaterThan(skirt.plan.rootY);
          continue;
        }
        const skin = studioVrmSkirtSkin(skirt, rig, jointBase, angle, row.s);
        // 세로 가중 평균(hips = 마디 0)이 행의 위치 s 와 같다.
        const depthOf = (joint: number) => (joint === rig.jointIndex.hips ? 0 : (joint - jointBase) % (STUDIO_VRM_SKIRT_BONES + 1));
        const average = skin.reduce((total, [joint, weight]) => total + depthOf(joint) * weight, 0);
        expect(average).toBeCloseTo(row.s * STUDIO_VRM_SKIRT_BONES, 9);
      }
    }
    // 뿌리 링(s = 0)은 hips 하나에 묶여 첫 프레임에 움직이지 않는다.
    expect(studioVrmSkirtSkin(skirt, rig, jointBase, 1.234, 0)).toEqual([[rig.jointIndex.hips, 1]]);
  });

  it("gives the seam column the same weights at 0 and 2π and the chain joint alone on its own column", () => {
    const rig = rigOf(shaped({}));
    const skirt = buildStudioVrmSkirtRig(rig, { style: "skirt" });
    const jointBase = STUDIO_VRM_RIG_BONES.length;
    for (const s of [0.2, 0.5, 1]) {
      expect(studioVrmSkirtSkin(skirt, rig, jointBase, TURN, s)).toEqual(studioVrmSkirtSkin(skirt, rig, jointBase, 0, s));
    }
    for (const chain of skirt.chains) {
      const tip = studioVrmSkirtSkin(skirt, rig, jointBase, chain.angle, 1);
      expect(tip).toEqual([[jointBase + chain.jointOffset + STUDIO_VRM_SKIRT_BONES, 1]]);
    }
  });
});
