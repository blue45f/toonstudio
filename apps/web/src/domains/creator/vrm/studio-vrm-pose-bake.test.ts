import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { STUDIO_HUMANOID_BONE_NAMES } from "./humanoid-bones";

import {
  STUDIO_VRM_DIRECT_EDIT_BONES,
  bakeStudioVrmRuntimeBoneRotation,
  bakeStudioVrmRuntimePose,
  canonicalizeStudioVrmPoseAngle,
  isSameStudioVrmRotation,
  limitStudioVrmBakedRotation,
  limitStudioVrmControlQuaternion,
  restoreStudioVrmBakedPose,
  restoreStudioVrmBakedRotation,
  studioVrmControlQuaternion,
} from "./studio-vrm-pose-bake";
import { applyPoseToVrm, type Vec3 } from "./studio-vrm-poser-utils";
import {
  STUDIO_VRM_FINGER_BONES,
  STUDIO_VRM_HUMANOID_BONES,
  type StudioVrmHumanoidBoneName,
  type StudioVrmPoseBoneMap,
} from "./studio-vrm-scene-document";

import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

describe("VRM runtime pose bake", () => {
  it("uses the complete shared 55-bone semantic topology", () => {
    expect(STUDIO_VRM_DIRECT_EDIT_BONES).toEqual(STUDIO_HUMANOID_BONE_NAMES);
    expect(new Set(STUDIO_VRM_DIRECT_EDIT_BONES).size).toBe(55);
    expect(new Set([...STUDIO_VRM_HUMANOID_BONES, ...STUDIO_VRM_FINGER_BONES])).toEqual(
      new Set(STUDIO_HUMANOID_BONE_NAMES),
    );
  });

  it("canonicalizes finite angles into the persisted half-open range", () => {
    expect(canonicalizeStudioVrmPoseAngle(Math.PI * 3)).toBe(-Math.PI);
    expect(canonicalizeStudioVrmPoseAngle(-Math.PI * 4)).toBe(0);
    expect(Object.is(canonicalizeStudioVrmPoseAngle(-0), -0)).toBe(false);
    expect(canonicalizeStudioVrmPoseAngle(Number.NaN)).toBe(0);
  });

  it("bakes a direction-derived quaternion without changing its visible orientation", () => {
    const node = new THREE.Object3D();
    const rest = new THREE.Vector3(0, -1, 0);
    const target = new THREE.Vector3(0.65, -0.5, 0.4).normalize();
    node.quaternion.setFromUnitVectors(rest, target);

    const rotation = bakeStudioVrmRuntimeBoneRotation(node);
    expect(rotation).not.toBeNull();
    const restored = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation!, "XYZ"));
    expect(Math.abs(restored.dot(node.quaternion))).toBeCloseTo(1, 10);
  });

  it("reopens compound v6 rotations through the actual poser controls without accumulating wrist drift", () => {
    const nearVertical = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromEuler(
      new THREE.Euler(Math.PI / 2 - 0.0001, 0.75, -0.4, "YXZ"),
    ), "XYZ");
    const saved: readonly [StudioVrmHumanoidBoneName, Vec3][] = [
      ["leftHand", [0.51374, -0.000229948, 0.27]], ["rightHand", [-0.61, 0.25, 0.08]],
      ["leftLowerArm", [0.48, 0.68, -0.11]], ["rightUpperArm", [nearVertical.x, nearVertical.y, nearVertical.z]],
      ["leftShoulder", [-0.47, 0.18, 0.52]], ["head", [0.07, -0.63, 0.22]], ["hips", [0, 0, 0]],
    ];
    const scene = new THREE.Scene();
    const nodes = new Map<VRMHumanBoneName, THREE.Bone>();
    for (const [name] of saved) {
      const node = new THREE.Bone();
      nodes.set(name, node);
      scene.add(node);
    }
    const vrm = { scene, update() {}, humanoid: {
      getNormalizedBoneNode: (name: VRMHumanBoneName) => nodes.get(name) ?? null,
      resetNormalizedPose: () => nodes.forEach(node => node.quaternion.identity()), update() {},
    } } as unknown as VRM;
    const persisted: StudioVrmPoseBoneMap = Object.fromEntries(saved.map(([bone, rotation]) => [bone, { rotation }]));
    for (let edit = 0; edit < 8; edit += 1) {
      const controls = restoreStudioVrmBakedPose(persisted);
      expect(applyPoseToVrm(vrm, controls, 0, undefined, { skipPalmCorrect: true })).toBe(true);
      const baked = bakeStudioVrmRuntimePose(vrm, saved.map(([bone]) => bone));
      for (const [bone, original] of saved) {
        const rotation = baked?.bones[bone]?.rotation;
        const node = nodes.get(bone);
        if (!rotation || !node) throw new Error("저장한 회전을 찾을 수 없습니다. " + bone);
        const expected = new THREE.Quaternion().setFromEuler(new THREE.Euler(...original, "XYZ"));
        expect(Math.abs(node.quaternion.dot(expected))).toBeCloseTo(1, 12);
        rotation.forEach((value, axis) => expect(value).toBeCloseTo(original[axis], 10));
        persisted[bone] = { rotation };
      }
    }
    expect(restoreStudioVrmBakedRotation("head", [0.1, 0.2, 0.3])).toEqual([0.1, 0.2, 0.3]);
  });

  it("같은 자세를 뜻하는 저작 각도는 숫자를 그대로 두고, 바뀐 관절만 다시 적는다", () => {
    const readBack = (bone: VRMHumanBoneName, rotation: Vec3): Vec3 => {
      const { x, y, z } = new THREE.Euler().setFromQuaternion(studioVrmControlQuaternion(bone, rotation), "XYZ");
      return [x, y, z];
    };
    const authored = {
      leftUpperArm: { rotation: [-0.93, -0.37, -1.25] as const },
      // 90°를 넘긴 팔. 다시 읽으면 세 축이 모두 다른 숫자가 된다.
      rightUpperArm: { rotation: [2.2, 0.3, 0.4] as const },
      leftHand: { rotation: [0.2, 0.3, 0.1] as const },
      rightLowerArm: { direction: [-1, 0.2, 0.1] as const },
    };
    const baked: Record<keyof typeof authored, { rotation: Vec3 }> = {
      leftUpperArm: { rotation: readBack("leftUpperArm", authored.leftUpperArm.rotation) },
      rightUpperArm: { rotation: readBack("rightUpperArm", authored.rightUpperArm.rotation) },
      leftHand: { rotation: readBack("leftHand", [0.2, 0.3, 0.6]) },
      rightLowerArm: { rotation: [0.3, 0.5, 0.2] },
    };
    const controls = restoreStudioVrmBakedPose(baked, authored);
    expect(controls.leftUpperArm).toEqual(authored.leftUpperArm);
    expect(controls.rightUpperArm).toEqual(authored.rightUpperArm);
    expect(controls.leftHand!.rotation).not.toEqual(authored.leftHand.rotation);
    for (const bone of ["leftHand", "rightLowerArm"] as const) {
      const visible = new THREE.Quaternion().setFromEuler(new THREE.Euler(...baked[bone].rotation, "XYZ"));
      expect(isSameStudioVrmRotation(studioVrmControlQuaternion(bone, controls[bone]!.rotation!), visible)).toBe(true);
      expect(controls[bone]!.direction).toBeUndefined();
    }
    expect(restoreStudioVrmBakedPose(baked).leftUpperArm).not.toEqual(authored.leftUpperArm);
  });

  it("captures hips and shoulders with the runtime y offset", () => {
    const nodes = new Map<VRMHumanBoneName, THREE.Object3D>();
    const hips = new THREE.Object3D();
    hips.rotation.set(0.1, -0.2, 0.3);
    const shoulder = new THREE.Object3D();
    shoulder.rotation.set(-0.2, 0.15, -0.1);
    nodes.set("hips", hips);
    nodes.set("leftShoulder", shoulder);

    const baked = bakeStudioVrmRuntimePose({
      humanoid: { getNormalizedBoneNode: (name) => nodes.get(name) ?? null },
      scene: { position: { y: 0.42 } },
    }, ["hips", "leftShoulder"]);

    expect(baked?.yOffset).toBe(0.42);
    expect(baked?.bones.hips?.rotation).toEqual(expect.arrayContaining([
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
    ]));
    expect(baked?.bones.leftShoulder?.rotation).toBeDefined();
  });

  it("persists optional eye, jaw and toe rotations instead of dropping them during scene bake", () => {
    const nodes = new Map<VRMHumanBoneName, THREE.Object3D>();
    for (const bone of ["leftEye", "rightEye", "jaw", "leftToes", "rightToes"] as const) {
      const node = new THREE.Object3D();
      node.rotation.set(0.05, -0.1, 0.15);
      nodes.set(bone, node);
    }
    const baked = bakeStudioVrmRuntimePose({
      humanoid: { getNormalizedBoneNode: (name) => nodes.get(name) ?? null },
    });

    expect(Object.keys(baked?.bones ?? {}).sort()).toEqual(
      ["jaw", "leftEye", "leftToes", "rightEye", "rightToes"].sort(),
    );
  });

  it("skips invalid and missing runtime nodes instead of serializing non-finite data", () => {
    const invalid = new THREE.Object3D();
    invalid.quaternion.set(Number.NaN, 0, 0, 1);
    const baked = bakeStudioVrmRuntimePose({
      humanoid: {
        getNormalizedBoneNode: (name) => name === "head" ? invalid : null,
      },
      scene: { position: { y: Number.POSITIVE_INFINITY } },
    }, ["head", "neck"]);

    expect(baked).toEqual({ bones: {}, yOffset: 0 });
  });

  describe("조절 각도에 거는 한계", () => {
    const deg = Math.PI / 180;
    const arm = (x: number, y: number, z: number) => studioVrmControlQuaternion("leftUpperArm", [x * deg, y * deg, z * deg]);
    /** 축마다 ±`most`까지만 허락한다. `from`이 더 나가 있으면 거기까지 허락한다. */
    const limitTo = (most: number) => (rotation: Vec3, from?: Vec3): Vec3 => {
      const axis = (index: 0 | 1 | 2) => {
        const start = from?.[index] ?? 0;
        return Math.max(Math.min(-most * deg, start), Math.min(Math.max(most * deg, start), rotation[index]));
      };
      return [axis(0), axis(1), axis(2)];
    };
    const rest = new THREE.Quaternion();

    it("같은 자세를 적는 두 각도 가운데 덜 걸리는 쪽을 쓴다", () => {
      // X로 120° 돌린 팔은 (60°, 180°, 180°)로도 적힌다. 읽어 온 각도는 뒤쪽이라 Y·Z가 모두 한계 밖이다.
      const raised = arm(60, 180, 180);
      expect(limitStudioVrmControlQuaternion("leftUpperArm", raised, rest, limitTo(130))).toEqual({ quaternion: raised, cutTo: null });
      const cut = limitStudioVrmControlQuaternion("leftUpperArm", raised, rest, limitTo(100))!;
      expect(cut.quaternion.angleTo(arm(100, 0, 0))).toBeLessThan(1e-6);
      expect(cut.cutTo![0]).toBeCloseTo(100 * deg, 9);
      expect(limitStudioVrmControlQuaternion("leftUpperArm", raised, rest, () => null)).toBeNull();

      const xyz = (quaternion: THREE.Quaternion): Vec3 => {
        const { x, y, z } = new THREE.Euler().setFromQuaternion(quaternion, "XYZ");
        return [x, y, z];
      };
      expect(limitStudioVrmBakedRotation("leftUpperArm", xyz(raised), [0, 0, 0], limitTo(130))).toBeNull();
      const baked = limitStudioVrmBakedRotation("leftUpperArm", xyz(raised), [0, 0, 0], limitTo(100))!;
      expect(new THREE.Quaternion().setFromEuler(new THREE.Euler(...baked.rotation, "XYZ")).angleTo(cut.quaternion)).toBeLessThan(1e-6);
      expect(baked.cutTo).toEqual(cut.cutTo);
    });

    it("평범한 자세에서 시작하면 어느 쪽으로 돌려도 한계에 걸린다", () => {
      for (const [x, y, z] of [[70, 0, 0], [-70, 0, 0], [0, 70, 0], [0, -70, 0], [0, 0, 70], [0, 0, -70]] as const) {
        const { quaternion } = limitStudioVrmControlQuaternion("leftUpperArm", arm(x, y, z), rest, limitTo(40))!;
        expect(quaternion.angleTo(rest) / deg, `${x},${y},${z}`).toBeCloseTo(40, 4);
      }
      // 이미 한계를 넘어 있던 축은 거기까지 그대로 둔다.
      const { cutTo } = limitStudioVrmControlQuaternion("leftUpperArm", arm(0, 0, 60), arm(0, 0, 60), limitTo(40))!;
      expect(cutTo).toBeNull();
      expect(limitStudioVrmControlQuaternion("leftUpperArm", arm(0, 0, 75), arm(0, 0, 60), limitTo(40))!.cutTo![2]).toBeCloseTo(60 * deg, 9);
    });
  });
});
