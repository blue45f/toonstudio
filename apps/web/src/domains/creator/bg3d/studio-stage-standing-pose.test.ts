import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Bone, Box3, BoxGeometry, Group, Mesh, Skeleton, SkinnedMesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { buildStageHandFingerJointOverrides } from "./studio-stage-proportion-ik-rig";

const catalog = join(dirname(fileURLToPath(import.meta.url)), "../../../../public/vrm/toonstudio-hero-v1");

/** 이미지나 렌더러를 불러오지 않고 배포 모델의 실제 관절 계층과 원본 경계만 읽는다. */
function standingRig(modelId: string) {
  const bytes = readFileSync(join(catalog, modelId + ".vrm"));
  const json = JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12))) as {
    nodes: { name: string; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
    skins: { joints: number[] }[];
    meshes: { primitives: { attributes: { POSITION: number } }[] }[];
    accessors: { min: number[]; max: number[] }[];
    extensions: { VRMC_vrm: { specVersion: string; humanoid: { humanBones: Record<string, { node: number }> } } };
  };
  const vrm = json.extensions.VRMC_vrm;
  expect(vrm.specVersion).toBe("1.0");
  const nodes = json.nodes.map(source => {
    const node = new Bone();
    node.name = source.name.replace(/[:.]/gu, "");
    if (source.translation) node.position.fromArray(source.translation);
    if (source.rotation) node.quaternion.fromArray(source.rotation);
    if (source.scale) node.scale.fromArray(source.scale);
    return node;
  });
  const at = (index?: number) => {
    const node = index === undefined ? undefined : nodes[index];
    if (!node) throw new Error("인물 관절 누락");
    return node;
  };
  const joint = (name: string) => at(vrm.humanoid.humanBones[name]?.node);
  json.nodes.forEach((source, index) => source.children?.forEach(child => at(index).add(at(child))));
  const skin = new SkinnedMesh();
  const [skeleton] = json.skins;
  if (!skeleton) throw new Error("스킨 누락");
  skin.skeleton = new Skeleton(skeleton.joints.map(at));
  const controller = createStudioBg3dThreePoseController(new Group().add(joint("hips"), skin));

  const bounds = new Box3();
  for (const mesh of json.meshes) {
    for (const { attributes } of mesh.primitives) {
      const box = json.accessors[attributes.POSITION];
      if (!box) throw new Error("인물 외곽 누락");
      bounds.expandByPoint(new Vector3().fromArray(box.min));
      bounds.expandByPoint(new Vector3().fromArray(box.max));
    }
  }
  const size = bounds.getSize(new Vector3());
  const extent = new Mesh(new BoxGeometry(size.x, size.y, size.z));
  extent.position.copy(bounds.getCenter(new Vector3()));
  const cache = { root: new Group().add(extent), joints: controller.joints };
  const apply = (poseId: string, relaxedHands: boolean) => {
    const model = placeStudioBg3dImportedModel({
      id: "actor", modelId, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
    }, cache, undefined, { classification: "character", heightMeters: size.y, poseId, relaxedHands });
    if (!model.pose) throw new Error("상대역 자세 누락");
    controller.applyFromRestPose(model.pose);
    const active = new Set(model.pose.joints.map(entry => entry.jointKey));
    return controller.joints.filter(entry => active.has(entry.key) && /Hand\w+\d$/u.test(entry.name));
  };
  const point = (name: string) => joint(name).getWorldPosition(new Vector3());
  return { apply, joint, point };
}

describe("기본 VRM의 서 있는 자세", () => {
  it.each(["academy-male", "academy-female-blazer", "romance-female", "romance-male", "rofan-empress"])(
    "%s의 양발은 겹치지 않고 손은 옆선 앞으로 내려온다", modelId => {
      const { apply, point, joint } = standingRig(modelId);
      const neutral = ["leftFoot", "rightFoot", "leftToes", "rightToes"].map(name => ({ name, height: point(name).y }));
      const stance = point("leftUpperLeg").x - point("rightUpperLeg").x;
      for (const id of ["relaxed-stand", "contrapposto-idle"]) {
        const fingers = apply(id, true);
        expect(fingers).toHaveLength(30);
        expect(fingers.every(item => /[123]$/u.test(item.name))).toBe(true);
        const gap = point("leftFoot").x - point("rightFoot").x;
        expect(gap).toBeGreaterThan(stance * 0.95);
        expect(gap).toBeLessThan(stance * 1.35);
        for (const { name, height } of neutral) expect(Math.abs(point(name).y - height)).toBeLessThan(0.007);
        const face = joint("head").getWorldDirection(new Vector3());
        for (const side of ["left", "right"]) {
          const foot = point(side + "Toes").sub(point(side + "Foot"));
          expect(Math.abs(Math.atan2(foot.x, foot.z) - Math.atan2(face.x, face.z))).toBeLessThan(0.24);
          const shoulder = point(side + "UpperArm");
          const wrist = point(side + "Hand");
          const tip = point(side + "MiddleDistal");
          const clearance = Math.abs(wrist.x) - Math.abs(shoulder.x);
          expect(clearance).toBeGreaterThan(0.05);
          expect(clearance).toBeLessThan((shoulder.y - wrist.y) * 0.34);
          expect(wrist.z).toBeGreaterThan(0.05);
          expect(tip.z).toBeGreaterThan(wrist.z);
          if (modelId === "rofan-empress") expect(tip.z).toBeGreaterThan(0.21);
        }
      }
      expect(apply("relaxed-stand", false)).toHaveLength(0);
    },
  );

  it("이름을 정리하기 전후 모두 네 번째 손끝 표식을 첫 관절로 오인하지 않는다", () => {
    const joints = ["mixamorig:LeftHandIndex_4", "mixamorigRightHandPinky4", "LeftHandThumb04", "LeftHandRing1"]
      .map(name => ({ name, key: name }));
    const result = buildStageHandFingerJointOverrides(joints,
      { side: "both", curl01: 0.25, spread01: 0.1, thumbOpposition01: 0.2 });
    expect(result.map(item => item.jointKey)).toEqual(["LeftHandRing1"]);
  });
});
