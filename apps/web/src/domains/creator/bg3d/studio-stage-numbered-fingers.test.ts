import {
  Bone, Float32BufferAttribute, MeshBasicMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3,
  type Object3D,
} from "three";
import { describe, expect, it } from "vitest";

import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { readStageHand, stageHandRig } from "./studio-stage-hand-values";
import { resolveStageHumanoidJointMap } from "./studio-stage-pose-presets";
import { buildStageHandFingerJointOverrides, STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";

/** 손목과 각 마디의 축을 서로 다르게 두고 끝마디에 실제 정점 하나씩을 연결한다. */
function numberedHands(ringScale = 1, palmLength = 1) {
  const mesh = new SkinnedMesh(undefined, new MeshBasicMaterial());
  const bones: Bone[] = [];
  const tips: number[] = [], indices: number[] = [], weights: number[] = [];
  function bone(parent: Object3D, name: string) {
    const child = new Bone();
    child.name = name;
    parent.add(child);
    bones.push(child);
    return child;
  }
  const hips = bone(bone(mesh, "Root"), "Hips");
  const chest = bone(bone(bone(hips, "Spine"), "Spine1"), "Spine2");
  bone(bone(chest, "Neck"), "Head");
  for (const side of ["Left", "Right"]) {
    const sign = side === "Left" ? 1 : -1;
    const leg = bone(bone(hips, side + "UpLeg"), side + "Leg");
    bone(bone(leg, side + "Foot"), side + "ToeBase");
    const arm = bone(bone(chest, side + "Shoulder"), side + "Arm");
    const wrist = bone(bone(arm, side + "ForeArm"), side + "Hand");
    wrist.position.set(sign * 3, 2, 0.4);
    wrist.rotation.set(0.46, sign * 0.37, -sign * 1.12);
    for (let digit = 0; digit < 5; digit++) {
      const name = "HandLoRA_Bip01_" + side[0] + "_Finger" + digit;
      const base = bone(wrist, name), middle = bone(base, name + "1"), end = bone(middle, name + "2");
      base.position.set(sign * (digit ? palmLength : 0.3), digit ? 0 : -0.2, (2 - digit) * 0.28);
      base.rotation.set(0.8, -0.6, sign * digit * 0.37);
      middle.rotation.set(-0.35, 0.08 * digit, -0.41);
      const axis = new Vector3(sign, 0, digit ? 0 : 0.5).normalize().multiplyScalar(digit === 3 ? ringScale : 1);
      middle.position.copy(axis).multiplyScalar(0.36).applyQuaternion(base.quaternion.clone().invert());
      end.position.copy(axis).multiplyScalar(0.28).applyQuaternion(base.quaternion.clone().multiply(middle.quaternion).invert());
      const tip = wrist.localToWorld(base.position.clone().addScaledVector(axis, 0.86));
      tips.push(...tip.toArray());
      indices.push(bones.indexOf(end), 0, 0, 0);
      weights.push(1, 0, 0, 0);
    }
  }
  mesh.geometry.setAttribute("position", new Float32BufferAttribute(tips, 3));
  mesh.geometry.setAttribute("skinIndex", new Uint16BufferAttribute(indices, 4));
  mesh.geometry.setAttribute("skinWeight", new Float32BufferAttribute(weights, 4));
  mesh.bind(new Skeleton(bones));
  const controller = createStudioBg3dThreePoseController(mesh);
  return {
    mesh, controller, joints: controller.joints,
    dispose() { mesh.skeleton.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); },
  };
}

describe("번호형 손가락과 몸통 관절", () => {
  it("양손을 손바닥 쪽으로 굽히고 검지만 펴도 반대쪽 관절이나 손목의 기준축을 바꾸지 않는다", () => {
    const { mesh, joints, controller, dispose } = numberedHands();
    try {
      expect(joints).toHaveLength(53);
      const slots = resolveStageHumanoidJointMap(joints);
      expect(slots.size).toBe(17);
      expect(slots.get("chest")?.name).toBe("Spine2");
      const read = (id: string) => {
        const preset = STUDIO_STAGE_HAND_POSE_PRESETS.find(item => item.id === id);
        if (!preset) throw new Error("손 모양 누락");
        const turns = buildStageHandFingerJointOverrides(joints, { ...preset.spec, side: "both" });
        expect(turns).toHaveLength(30);
        expect(new Set(turns.map(item => item.jointKey)).size).toBe(30);
        const saved = turns.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
        controller.applyFromRestPose({ enabled: true, weight: 1, joints: saved });
        mesh.updateMatrixWorld(true);
        return (["left", "right"] as const).map((side, i) => {
          const wrist = mesh.getObjectByName(i ? "RightHand" : "LeftHand");
          const rig = stageHandRig(joints, side);
          if (!wrist || !rig) throw new Error("손목과 마디를 인식하지 못했습니다.");
          expect(rig.complete).toBe(true);
          expect(rig.gestures).toEqual([]);
          const prefix = i ? "HandLoRA_Bip01_R_Finger" : "HandLoRA_Bip01_L_Finger";
          expect(rig.keys.every(key => joints.find(j => j.key === key)?.name.startsWith(prefix))).toBe(true);
          expect(rig.thumbs.size).toBe(3);
          expect(rig.point).toBe(true);
          expect(readStageHand(rig, saved).values).toEqual(preset.spec);
          return [0, 1, 2, 3, 4].map(digit => wrist.worldToLocal(mesh.getVertexPosition(i * 5 + digit, new Vector3())));
        });
      };
      const open = read("open-spread"), fist = read("closed-fist"), point = read("index-point");
      for (const i of [0, 1]) {
        const sign = i ? -1 : 1;
        expect(open[i][1].z - open[i][4].z).toBeGreaterThan(1);
        expect(fist[i][0].z).toBeLessThan(open[i][0].z);
        expect(point[i][1].x * sign).toBeGreaterThan(1.8);
        for (const digit of [1, 2, 3, 4]) {
          expect(fist[i][digit].y).toBeLessThan(-0.15);
          expect(fist[i][digit].x * sign).toBeLessThan(1);
          if (digit > 1) expect(point[i][digit].y).toBeLessThan(-0.15);
        }
      }
    } finally {
      dispose();
    }
  });

  it("약지가 짧고 손바닥 길이가 검수 범위 밖인 손은 약지와 새끼손가락만 모은다", () => {
    const { mesh, controller, joints, dispose } = numberedHands(0.86);
    try {
      const external = [...joints, ...Array.from({ length: 12 }, (_, i) => ({ key: "extra-" + i, name: "extra-" + i }))];
      const tips = (turns: ReturnType<typeof buildStageHandFingerJointOverrides>) => {
        const saved = turns.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
        controller.applyFromRestPose({ enabled: true, weight: 1, joints: saved });
        mesh.updateMatrixWorld(true);
        return ["Left", "Right"].map((side, i) => {
          const wrist = mesh.getObjectByName(side + "Hand");
          if (!wrist) throw new Error("손목 누락");
          return wrist.worldToLocal(mesh.getVertexPosition(i * 5 + 4, new Vector3()));
        });
      };
      for (const { id, spec } of STUDIO_STAGE_HAND_POSE_PRESETS) {
        const values = { ...spec, side: "both" as const };
        const turns = buildStageHandFingerJointOverrides(joints, values);
        const baseline = buildStageHandFingerJointOverrides(external, values);
        const detached = joints.map(j => j.name.endsWith("Hand") ? { ...j, parentKey: null } : j);
        const other = buildStageHandFingerJointOverrides(detached, values);
        expect(other).toEqual(baseline);
        if (id !== "closed-fist" && id !== "index-point") {
          expect(turns).toEqual(baseline);
          continue;
        }
        const before = tips(baseline), after = tips(turns);
        for (const i of [0, 1]) {
          expect(after[i].y).toBeGreaterThan(before[i].y + 0.1);
          expect(after[i].y).toBeLessThan(-0.05);
          expect(after[i].z).toBeGreaterThan(before[i].z + 0.05);
          const rig = stageHandRig(joints, i === 0 ? "left" : "right");
          if (!rig) throw new Error("손 모양 누락");
          const saved = turns.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
          expect(readStageHand(rig, saved).values).toEqual(spec);
        }
        const unchanged = new Set(joints.filter(j => /_Finger[012][12]?$/u.test(j.name)).map(j => j.key));
        expect(turns.filter(t => unchanged.has(t.jointKey))).toEqual(baseline.filter(t => unchanged.has(t.jointKey)));
      }
    } finally {
      dispose();
    }
  });

  it("검수한 손 비율에서는 주먹의 검지·중지 끝을 손바닥에 가깝게 두고 지목은 따로 유지한다", () => {
    const { mesh, controller, joints, dispose } = numberedHands(0.86, 1.22);
    try {
      const fist = STUDIO_STAGE_HAND_POSE_PRESETS.find(p => p.id === "closed-fist");
      const point = STUDIO_STAGE_HAND_POSE_PRESETS.find(p => p.id === "index-point");
      if (!fist || !point) throw new Error("손 모양 누락");
      for (const [i, side] of (["left", "right"] as const).entries()) {
        const hand = stageHandRig(joints, side);
        const other = stageHandRig(joints.filter(j => j.name !== "Spine2"), side);
        const wrist = mesh.getObjectByName(i ? "RightHand" : "LeftHand");
        if (!hand || !other || !wrist) throw new Error("손목 누락");
        const fingertips = (rig: NonNullable<ReturnType<typeof stageHandRig>>) => {
          const turns = rig.pose(fist.spec);
          const saved = turns.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
          controller.applyFromRestPose({ enabled: true, weight: 1, joints: saved });
          mesh.updateMatrixWorld(true);
          expect(readStageHand(rig, saved).values).toEqual(fist.spec);
          return [1, 2].map(digit => wrist.worldToLocal(mesh.getVertexPosition(i * 5 + digit, new Vector3())));
        };
        const before = fingertips(other), after = fingertips(hand);
        for (const digit of [0, 1]) {
          expect(after[digit].y).toBeGreaterThan(before[digit].y + 0.04);
          expect(after[digit].y).toBeLessThan(-0.1);
        }
        const firstThree = new Set(joints.filter(j => /_Finger[012][12]?$/u.test(j.name)).map(j => j.key));
        expect(hand.pose(point.spec).filter(j => firstThree.has(j.jointKey)))
          .toEqual(other.pose(point.spec).filter(j => firstThree.has(j.jointKey)));
        const inBetween = { curl01: 0.86, spread01: 0.12, thumbOpposition01: 0.7 };
        const saved = hand.pose(inBetween).map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
        expect(readStageHand(hand, saved).values).toMatchObject(inBetween);
      }
    } finally {
      dispose();
    }
  });

  it("이름·부모·기준축이 불완전하면 그 손을 제외하고 다른 손의 조절값은 복원한다", () => {
    const { joints, dispose } = numberedHands();
    try {
      const tip = joints.find(item => item.name === "HandLoRA_Bip01_L_Finger12");
      if (!tip) throw new Error("검지 끝마디 누락");
      for (const replacement of [
        { ...tip, name: "Cuff_" + tip.name }, { ...tip, name: tip.name + "_Index" }, { ...tip, parentKey: null },
        { ...tip, restWorldRotation: [0, 0, 0, 0] as const },
      ]) {
        const incomplete = joints.map(joint => joint === tip ? replacement : joint);
        expect(stageHandRig(incomplete, "left")).toBeNull();
        const right = stageHandRig(incomplete, "right");
        if (!right) throw new Error("오른손 누락");
        const values = { curl01: 0.64, spread01: 0.23, thumbOpposition01: 0.7 };
        const saved = right.pose(values).map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
        expect(readStageHand(right, saved).values).toMatchObject(values);
      }
      expect(stageHandRig([...joints, tip], "left")).toBeNull();
      const disconnected = joints.map(joint => joint.name === "Spine1" ? { ...joint, parentKey: null } : joint);
      expect(resolveStageHumanoidJointMap(disconnected).has("chest")).toBe(false);
    } finally {
      dispose();
    }
  });
});
