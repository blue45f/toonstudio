import { describe, expect, it } from "vitest";

import { AVATAR_FORGE_PRESETS, createAvatarForgeState, sanitizeAvatarForgeState, type AvatarForgeState } from "./studio-vrm-avatar-forge";
import { withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { type StudioVrmSkirtAuthoring } from "./studio-vrm-generate-outfit";
import {
  buildStudioVrmGenerateAuthoringSnapshot,
  createStudioVrmGenerateRecipe,
  exportStudioVrmFromGenerateRecipe,
} from "./studio-vrm-generate-recipe";
import {
  buildStudioVrmSkirtSpringBone,
  mergeStudioVrmSpringBoneConfigs,
  STUDIO_VRM_SKIRT_DRAG,
  STUDIO_VRM_SKIRT_HIT_RADIUS,
  STUDIO_VRM_SKIRT_LEG_RADIUS,
} from "./studio-vrm-generate-skirt-springs";
import { listStudioVrmSpringChainIssues } from "./studio-vrm-generate-spring-chain";
import { studioVrmBodyUnit, studioVrmTorsoAnchors } from "./studio-vrm-humanoid-body-frame";
import { buildStudioVrmHumanoidMesh } from "./studio-vrm-humanoid-mesh";
import { buildStudioVrmRig, STUDIO_VRM_RIG_BONES, type StudioVrmRigBone } from "./studio-vrm-humanoid-rig";
import { createStudioVrmProportions } from "./studio-vrm-proportion-core";
import { buildStudioVrmSkirtRig, type StudioVrmSkirtRig } from "./studio-vrm-generate-skirt-rig";

import type { StudioVrmExportSpringBoneConfig } from "./studio-vrm-export-vrm-extension";

type Bottoms = Omit<StudioVrmSkirtAuthoring, "style">;

function shaped(presetId: string, patch: Readonly<Record<string, unknown>> = {}): AvatarForgeState {
  const base = createAvatarForgeState(presetId);
  return sanitizeAvatarForgeState({ ...base, proportions: { ...base.proportions, ...patch } });
}

function withSkirt(state: AvatarForgeState, bottoms: Bottoms = {}): AvatarForgeState {
  return withAvatarForgeVrmAuthoring(state, { outfit: { bottoms: { style: "skirt", ...bottoms } } });
}

function snapshotOf(state: AvatarForgeState) {
  return buildStudioVrmGenerateAuthoringSnapshot(createStudioVrmGenerateRecipe({ state, allowDefaultPreset: false }));
}

function exportOf(state: AvatarForgeState): Uint8Array {
  return exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ state, allowDefaultPreset: false }));
}

function boneNode(bone: StudioVrmRigBone): number {
  // 노드 0 은 Armature, 그 뒤가 리그 본 순서다(recipe FIRST_BONE_NODE).
  return STUDIO_VRM_RIG_BONES.indexOf(bone) + 1;
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return Buffer.from(left.buffer, left.byteOffset, left.byteLength).equals(Buffer.from(right.buffer, right.byteOffset, right.byteLength));
}

/** 점에서 캡슐 겉면까지(안이면 음수). */
function capsuleGap(point: readonly number[], start: readonly number[], end: readonly number[], radius: number): number {
  const axis = [end[0]! - start[0]!, end[1]! - start[1]!, end[2]! - start[2]!];
  const rel = [point[0]! - start[0]!, point[1]! - start[1]!, point[2]! - start[2]!];
  const lengthSq = axis[0]! ** 2 + axis[1]! ** 2 + axis[2]! ** 2;
  const t = Math.min(1, Math.max(0, (rel[0]! * axis[0]! + rel[1]! * axis[1]! + rel[2]! * axis[2]!) / lengthSq));
  return Math.hypot(rel[0]! - axis[0]! * t, rel[1]! - axis[1]! * t, rel[2]! - axis[2]! * t) - radius;
}

describe("skirt springs: off by default", () => {
  it("writes the same bytes when no skirt is picked, whatever else the outfit key holds", () => {
    for (const presetId of ["natural-short", "hime-noble", "pop-twin", "twin-braid-village", "wave-diva"]) {
      const plain = exportOf(createAvatarForgeState(presetId));
      for (const outfit of [undefined, {}, { bottoms: { style: "pants" } }, "skirt", { bottoms: { style: "skirt", length: Number.NaN } }]) {
        const state = sanitizeAvatarForgeState({ ...createAvatarForgeState(presetId), ...(outfit === undefined ? {} : { authoring: { outfit } }) });
        const expectSkirt = typeof outfit === "object" && outfit.bottoms?.style === "skirt";
        const output = exportOf(state);
        expect(sameBytes(output, plain), `${presetId} ${JSON.stringify(outfit)}`).toBe(!expectSkirt);
      }
    }
  });
});

describe("skirt springs: snapshot layout", () => {
  it("only appends skirt nodes, joints, colliders, groups, and springs after everything that was there", () => {
    for (const presetId of ["natural-short", "wave-diva", "twin-braid-village"]) {
      const plainState = createAvatarForgeState(presetId);
      const plain = snapshotOf(plainState);
      const skirted = snapshotOf(withSkirt(plainState));
      const hipsNode = boneNode("hips");
      const roots = skirted.nodes[hipsNode]!.children!.slice(plain.nodes[hipsNode]!.children!.length);
      expect(roots).toHaveLength(10);
      expect(skirted.nodes).toHaveLength(plain.nodes.length + 40);
      plain.nodes.forEach((node, index) => {
        if (index === hipsNode) expect(skirted.nodes[index]!.children!.slice(0, node.children!.length)).toEqual(node.children);
        else expect(skirted.nodes[index], `${presetId} node ${index}`).toEqual(node);
      });
      const firstSkirtNode = plain.nodes.length;
      expect(roots).toEqual(Array.from({ length: 10 }, (_unused, chain) => firstSkirtNode + chain * 4));
      for (let chain = 0; chain < 10; chain += 1) {
        for (let step = 0; step < 4; step += 1) {
          const node = skirted.nodes[firstSkirtNode + chain * 4 + step]!;
          expect(node.name).toMatch(/^SkirtJoint_[LR]_[A-Za-z]+_\d$/u);
          expect(node.children ?? []).toEqual(step < 3 ? [firstSkirtNode + chain * 4 + step + 1] : []);
          expect(node.mesh).toBeUndefined();
        }
      }
      expect(skirted.humanoidBones).toEqual(plain.humanoidBones);
      expect(skirted.expressions).toEqual(plain.expressions);
      expect(skirted.firstPerson).toEqual(plain.firstPerson);
      expect(skirted.lookAt).toEqual(plain.lookAt);
      expect(skirted.materials).toEqual(plain.materials);
      // 메시 순서·이름이 같고 Bottoms 프리미티브만 바뀐다.
      const [plainMeshes, skirtMeshes] = [plain.meshes ?? [], skirted.meshes ?? []];
      expect(skirtMeshes.map((mesh) => mesh.name)).toEqual(plainMeshes.map((mesh) => mesh.name));
      skirtMeshes.forEach((mesh, index) => {
        if (mesh.name !== "Bottoms") expect(mesh, mesh.name).toEqual(plainMeshes[index]);
      });
      const [plainSkin] = plain.skins ?? [];
      const [skirtSkin] = skirted.skins ?? [];
      expect(skirtSkin!.joints).toEqual([...plainSkin!.joints, ...Array.from({ length: 40 }, (_unused, index) => firstSkirtNode + index)]);
      const [plainIbm, skirtIbm] = [plainSkin!.inverseBindMatrices ?? [], skirtSkin!.inverseBindMatrices ?? []];
      expect(skirtIbm.slice(0, plainIbm.length)).toEqual(plainIbm);
      expect(skirtIbm).toHaveLength(plainIbm.length + 40 * 16);
      // 헤어 스프링·콜라이더·그룹은 번호까지 그대로이고 치마 것이 뒤에 붙는다.
      const hair = plain.springBone!;
      const all = skirted.springBone!;
      expect(all.colliders!.slice(0, hair.colliders!.length)).toEqual(hair.colliders);
      expect(all.colliderGroups!.slice(0, hair.colliderGroups!.length)).toEqual(hair.colliderGroups);
      expect(all.springs!.slice(0, hair.springs!.length)).toEqual(hair.springs);
      expect(all.colliderGroups!.slice(hair.colliderGroups!.length).map((group) => group.name)).toEqual(["LeftLeg", "RightLeg"]);
      expect(all.springs!.slice(hair.springs!.length).map((spring) => spring.name)).toEqual([
        "Skirt_L_side", "Skirt_L_frontSide", "Skirt_L_front", "Skirt_R_front", "Skirt_R_frontSide",
        "Skirt_R_side", "Skirt_R_backSide", "Skirt_R_back", "Skirt_L_back", "Skirt_L_backSide",
      ]);
    }
  });

  it("keeps the skirt chain nodes after the hair joints at every hair bone count", () => {
    for (const bones of [2, 8]) {
      const state = withAvatarForgeVrmAuthoring(createAvatarForgeState("wave-diva"), {
        hairSway: { global: { bones } },
        outfit: { bottoms: { style: "skirt" } },
      });
      const snapshot = snapshotOf(state);
      const mesh = buildStudioVrmHumanoidMesh(state);
      const hairJoints = mesh.hairRig!.joints.length;
      const skin = snapshot.skins![0]!;
      expect(skin.joints).toHaveLength(STUDIO_VRM_RIG_BONES.length + hairJoints + 40);
      const firstSkirtNode = skin.joints[STUDIO_VRM_RIG_BONES.length + hairJoints]!;
      expect(snapshot.nodes[firstSkirtNode]!.name).toBe("SkirtJoint_L_side_0");
      expect(snapshot.nodes[skin.joints[STUDIO_VRM_RIG_BONES.length + hairJoints - 1]!]!.name).toMatch(/^HairJoint_/u);
      expect(listStudioVrmSpringChainIssues(snapshot)).toEqual([]);
    }
  });

  it("passes the spring chain invariant for every style with a skirt", () => {
    for (const preset of AVATAR_FORGE_PRESETS) {
      for (const bottoms of [{}, { length: 1, flare: 1 }]) {
        expect(listStudioVrmSpringChainIssues(snapshotOf(withSkirt(createAvatarForgeState(preset.id), bottoms))), preset.id).toEqual([]);
      }
    }
  });

  it("numbers the leg groups from zero when there is no hair", () => {
    const bald = sanitizeAvatarForgeState({ ...createAvatarForgeState("natural-short"), hair: { ...createAvatarForgeState("natural-short").hair, style: "none" } });
    const snapshot = snapshotOf(withSkirt(bald));
    expect(buildStudioVrmHumanoidMesh(bald).hairRig).toBeNull();
    const config = snapshot.springBone!;
    expect(config.colliderGroups!.map((group) => group.name)).toEqual(["LeftLeg", "RightLeg"]);
    expect(config.colliderGroups!.map((group) => group.colliders)).toEqual([[0], [1]]);
    expect(config.springs).toHaveLength(10);
    for (const spring of config.springs!) expect(spring.colliderGroups).toEqual([0, 1]);
    expect(listStudioVrmSpringChainIssues(snapshot)).toEqual([]);
  });
});

describe("skirt springs: values", () => {
  it("pushes the skirt off thigh capsules with length-scaled stiffness and no gravity", () => {
    for (const [label, patch] of [
      ["neutral", {}],
      ["sd-chibi-3", { ...createStudioVrmProportions("sd-chibi-3") }],
      ["legLength 1.55", { legLength: 1.55 }],
      ["overallHeight 0.55", { overallHeight: 0.55 }],
    ] as const) {
      for (const bottoms of [{ length: 0 }, {}, { length: 1, flare: 1 }]) {
        const state = withSkirt(shaped("natural-short", patch), bottoms);
        const rig = buildStudioVrmRig({ proportions: state.proportions, face: state.face });
        const skirt = buildStudioVrmSkirtRig(rig, { style: "skirt", ...bottoms });
        const config = buildStudioVrmSkirtSpringBone(skirt, rig, 200, boneNode);
        const unit = studioVrmBodyUnit(rig);
        expect(config.colliders).toHaveLength(2);
        (["leftUpperLeg", "rightUpperLeg"] as const).forEach((bone, index) => {
          const knee = bone === "leftUpperLeg" ? "leftLowerLeg" : "rightLowerLeg";
          const collider = config.colliders![index]!;
          expect(collider).toMatchObject({ node: boneNode(bone), shape: "capsule", offset: [0, 0, 0] });
          if (collider.shape !== "capsule") throw new Error("expected a capsule");
          expect(collider.radius).toBeCloseTo(STUDIO_VRM_SKIRT_LEG_RADIUS * unit, 12);
          collider.tail.forEach((value, axis) => expect(value).toBeCloseTo(rig.worldRest[knee][axis]! - rig.worldRest[bone][axis]!, 12));
        });
        expect(config.colliderGroups).toEqual([{ name: "LeftLeg", colliders: [0] }, { name: "RightLeg", colliders: [1] }]);
        config.springs!.forEach((spring, chainIndex) => {
          const chain = skirt.chains[chainIndex]!;
          expect(spring.name).toBe(`Skirt_${chain.id}`);
          expect(spring.joints.map((joint) => joint.node)).toEqual([0, 1, 2, 3].map((step) => 200 + chain.jointOffset + step));
          spring.joints.forEach((joint, step) => {
            expect(joint.stiffness, label).toBeCloseTo(23.7 * skirt.plan.boneLength, 12);
            expect(joint.gravityPower).toBe(0);
            expect(joint.dragForce).toBe(STUDIO_VRM_SKIRT_DRAG);
            expect(joint.hitRadius).toBeGreaterThan(0);
            expect(joint.hitRadius).toBeLessThanOrEqual(STUDIO_VRM_SKIRT_HIT_RADIUS * unit + 1e-12);
            const next = chain.joints[step + 1];
            if (!next) return;
            // three-vrm 은 마디 i 의 굵기로 마디 i+1 을 판정한다 — 정지 상태에서 이미 캡슐에 닿아 있으면 안 된다.
            for (const groupIndex of spring.colliderGroups ?? []) {
              const collider = config.colliders![groupIndex]!;
              if (collider.shape !== "capsule") continue;
              const bone = groupIndex === 0 ? "leftUpperLeg" : "rightUpperLeg";
              const start = rig.worldRest[bone];
              const end = start.map((value, axis) => value + collider.tail[axis]!);
              expect(capsuleGap(next.worldRest, start, end, collider.radius), `${label} ${spring.name}`).toBeGreaterThanOrEqual(joint.hitRadius);
            }
          });
        });
      }
    }
  });

  it("drops a leg group from a chain that starts inside that thigh and trims the reach of a chain that starts close", () => {
    const rig = buildStudioVrmRig({ proportions: createAvatarForgeState("natural-short").proportions });
    const skirt = buildStudioVrmSkirtRig(rig, { style: "skirt" });
    const { h } = studioVrmTorsoAnchors(rig);
    const unit = studioVrmBodyUnit(rig);
    const hip = rig.worldRest.leftUpperLeg;
    const knee = rig.worldRest.leftLowerLeg;
    const radius = STUDIO_VRM_SKIRT_LEG_RADIUS * unit;
    const along = (t: number, outset: number) => [hip[0] + outset, hip[1] + (knee[1] - hip[1]) * t, hip[2]] as const;
    // 앞 체인 끝 마디를 허벅지 안으로, 옆 체인 둘째 마디를 겉면 바로 밖(굵기보다 가깝게)으로 옮긴다.
    const inside = along(0.3, radius * 0.5);
    const close = along(0.2, radius + 0.004 * unit);
    const moved: StudioVrmSkirtRig = {
      ...skirt,
      chains: skirt.chains.map((chain) => {
        if (chain.id === "L_front") return { ...chain, joints: chain.joints.map((joint, step) => (step === 3 ? { ...joint, worldRest: inside } : joint)) };
        if (chain.id === "L_side") return { ...chain, joints: chain.joints.map((joint, step) => (step === 2 ? { ...joint, worldRest: close } : joint)) };
        return chain;
      }),
    };
    const config = buildStudioVrmSkirtSpringBone(moved, rig, 0, boneNode);
    const spring = (id: string) => config.springs!.find((entry) => entry.name === `Skirt_${id}`)!;
    expect(spring("L_front").colliderGroups).toEqual([1]);
    expect(spring("R_front").colliderGroups).toEqual([0, 1]);
    const trimmed = spring("L_side").joints[1]!.hitRadius;
    expect(trimmed).toBeCloseTo(0.004 * unit - 0.001 * h, 12);
    expect(spring("L_side").joints[0]!.hitRadius).toBeCloseTo(STUDIO_VRM_SKIRT_HIT_RADIUS * unit, 12);
  });

  it("merges two spring settings by shifting the second one's collider and group numbers", () => {
    const first: StudioVrmExportSpringBoneConfig = {
      colliders: [{ node: 1, shape: "sphere", offset: [0, 0, 0], radius: 0.1 }],
      colliderGroups: [{ name: "Torso", colliders: [0] }],
      springs: [{ name: "Hair_a", colliderGroups: [0], joints: [{ node: 5, hitRadius: 0.01, stiffness: 1, gravityPower: 0, dragForce: 0.4 }] }],
    };
    const second: StudioVrmExportSpringBoneConfig = {
      colliders: [
        { node: 2, shape: "sphere", offset: [0, 0, 0], radius: 0.2 },
        { node: 3, shape: "sphere", offset: [0, 0, 0], radius: 0.3 },
      ],
      colliderGroups: [{ name: "LeftLeg", colliders: [0] }, { name: "RightLeg", colliders: [1] }],
      springs: [
        { name: "Skirt_a", colliderGroups: [0, 1], joints: [{ node: 9, hitRadius: 0.02, stiffness: 1, gravityPower: 0, dragForce: 0.4 }] },
        { name: "Skirt_b", joints: [{ node: 10, hitRadius: 0.02, stiffness: 1, gravityPower: 0, dragForce: 0.4 }] },
      ],
    };
    expect(mergeStudioVrmSpringBoneConfigs(undefined, undefined)).toBeUndefined();
    expect(mergeStudioVrmSpringBoneConfigs(first, undefined)).toBe(first);
    expect(mergeStudioVrmSpringBoneConfigs(undefined, second)).toBe(second);
    const merged = mergeStudioVrmSpringBoneConfigs(first, second)!;
    expect(merged.colliders).toEqual([...first.colliders!, ...second.colliders!]);
    expect(merged.colliderGroups).toEqual([
      { name: "Torso", colliders: [0] },
      { name: "LeftLeg", colliders: [1] },
      { name: "RightLeg", colliders: [2] },
    ]);
    expect(merged.springs!.map((spring) => spring.colliderGroups)).toEqual([[0], [1, 2], undefined]);
  });
});
