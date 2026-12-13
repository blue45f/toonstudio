import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { VRMLoaderPlugin, type VRM } from "@pixiv/three-vrm";
import { Bone, Box3, BoxGeometry, Group, Mesh, Skeleton, SkinnedMesh, Vector3, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { EXTRA_POSE_PRESETS } from "../studio-pose-presets";
import { applyPoseToVrm } from "../vrm/studio-vrm-poser-utils";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { groundBgCustomModelPose } from "./studio-bg3d-pose-grounding";
import { buildStageHandFingerJointOverrides } from "./studio-stage-proportion-ik-rig";
import { groundSeatedStageLead, measureStageSeatSupport } from "./studio-stage-seat-support";

const catalog = join(dirname(fileURLToPath(import.meta.url)), "../../../../public/vrm/toonstudio-hero-v1");
const actors = [
  "academy-female-blazer", "academy-male", "action-hunter", "chibi-mascot",
  "rofan-duke", "rofan-empress", "romance-female", "romance-male",
];

/** 원본의 관절·역바인드 행렬·스킨은 유지하고 메모리 안에서만 재질의 이미지 참조를 비운다. */
async function loadActorSkin(modelId: string, withHumanoid = false) {
  const bytes = readFileSync(join(catalog, modelId + ".vrm"));
  const length = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.toString("utf8", 20, 20 + length)) as { materials: unknown[] };
  json.materials = json.materials.map(() => ({}));
  const encoded = JSON.stringify(json);
  expect(Buffer.byteLength(encoded)).toBeLessThanOrEqual(length);
  bytes.fill(32, 20, 20 + length);
  bytes.write(encoded, 20, length);
  const loader = new GLTFLoader();
  if (withHumanoid) loader.register(parser => new VRMLoaderPlugin(parser));
  return loader.parseAsync(new Uint8Array(bytes).buffer, "");
}

/** 중앙선을 넘어오는 발도 구분하도록 월드 X가 아닌 정점별 관절 가중치로 좌우를 나눈다. */
function shoeHeights(root: Object3D) {
  const vertex = new Vector3();
  let leftY = Infinity, rightY = Infinity;
  root.traverseVisible(mesh => {
    if (!(mesh instanceof SkinnedMesh) || !mesh.name.endsWith("_sole")) return;
    const joints = mesh.geometry.getAttribute("skinIndex"), weights = mesh.geometry.getAttribute("skinWeight");
    const right = mesh.skeleton.bones.map(bone => bone.name.includes("Right"));
    for (let i = 0; i < mesh.geometry.getAttribute("position").count; i++) {
      let sum = 0;
      for (let j = 0; j < 4; j++) {
        if (right[joints.getComponent(i, j)]) sum += weights.getComponent(i, j);
      }
      mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld);
      if (sum > 0.5) rightY = Math.min(rightY, vertex.y);
      else leftY = Math.min(leftY, vertex.y);
    }
  });
  return { leftY, rightY };
}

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

describe("기본 VRM의 의자 착석", () => {
  it.each(actors)("%s의 무릎은 정면을 향하고 양쪽 밑창은 지정한 높이에 닿는다", async modelId => {
    const { scene: root } = await loadActorSkin(modelId);
    const controller = createStudioBg3dThreePoseController(root);
    const cache = { root, joints: controller.joints };
    const floor = 0.4, yaw = -1.2;
    const place = (poseId?: string) => placeStudioBg3dImportedModel({
      id: "actor", modelId, position: [0.71, floor, -0.3], rotation: [0, 0, 0], scale: [1, 1, 1],
    }, cache, undefined, {
      classification: "character", heightMeters: 1.74, rotationYRadians: yaw, poseId, relaxedHands: true,
    });
    const rest = place(), seated = place("chair-seated");
    if (!seated.pose) throw new Error("착석 자세 누락");
    expect(measureStageSeatSupport(root)).toBeNull();
    expect(groundBgCustomModelPose({ ...rest, locked: true }, seated, root)).toBe(seated);
    expect(seated.position[0]).toBe(rest.position[0]);
    expect(seated.position[2]).toBe(rest.position[2]);
    expect(seated.position[1]).toBeLessThan(rest.position[1] - 0.15);
    const off = groundBgCustomModelPose(seated, { ...seated, pose: { ...seated.pose, enabled: false } }, root);
    expect(off.position[1]).toBeCloseTo(rest.position[1], 8);
    const back = groundBgCustomModelPose(off, { ...off, pose: seated.pose }, root);
    expect(back.position[1]).toBeCloseTo(seated.position[1], 8);
    expect(groundBgCustomModelPose(seated, seated, root)).toBe(seated);

    const frame = new Group().add(root);
    frame.position.set(...seated.position);
    frame.rotation.set(...seated.rotation);
    frame.scale.set(...seated.scale);
    controller.applyFromRestPose(seated.pose);
    const seat = measureStageSeatSupport(root);
    if (!seat) throw new Error("좌판 위치 누락");
    expect(seat.floorY).toBeCloseTo(floor, 4);
    expect(seat.rotationY).toBeCloseTo(yaw, 3);
    expect(seat.center[1]).toBeGreaterThan(floor + 0.2);
    const point = (name: string) => {
      const bone = root.getObjectByName("mixamorig" + name);
      if (!bone) throw new Error("관절 누락 " + name);
      return bone.getWorldPosition(new Vector3());
    };
    const front = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    for (const side of ["Left", "Right"]) {
      const hip = point(side + "UpLeg"), knee = point(side + "Leg"), foot = point(side + "Foot");
      expect(knee.clone().sub(hip).normalize().dot(front)).toBeGreaterThan(0.96);
      expect(foot.clone().sub(knee).normalize().y).toBeLessThan(-0.95);
      expect(point(side + "ToeBase").sub(foot).normalize().dot(front)).toBeGreaterThan(0.88);
      const wrist = point(side + "Hand"), tip = point(side + "HandMiddle3");
      expect(tip.clone().sub(wrist).dot(front)).toBeGreaterThan(0.06);
      expect(Math.abs(point(side + "HandIndex3").y - point(side + "HandPinky3").y)).toBeLessThan(0.02);
      // 넓은 치마의 윗면을 넘기되, 일반 복장에서는 무릎 가까이 손을 내린다.
      if (modelId === "rofan-empress") expect(tip.y - knee.y).toBeGreaterThan(0.15);
      else expect(tip.y - knee.y).toBeLessThan(0.12);
      expect(seat.center[1]).toBeLessThan(hip.y);
      const offset = new Vector3(...seat.center).sub(hip);
      expect(offset.dot(front)).toBeGreaterThan(0);
      expect(offset.dot(front)).toBeLessThan(seat.depth / 2);
      expect(Math.abs(offset.x * front.z - offset.z * front.x)).toBeLessThan(seat.width / 2);
    }
    const { leftY, rightY } = shoeHeights(root);
    expect(leftY).toBeCloseTo(floor, 4);
    expect(rightY).toBeCloseTo(floor, 4);
  });

  it.each(actors)("원고에서 앉힌 %s도 양발을 평평하게 두고 발끝을 조금씩 벌린다", async modelId => {
    const { userData } = await loadActorSkin(modelId, true);
    const vrm = userData.vrm as VRM;
    const pose = EXTRA_POSE_PRESETS.find(preset => preset.id === "xp_chair_sit");
    if (!pose) throw new Error("의자 앉기 누락");
    const cast = { lead: { position: [-0.73, 0.04, -0.2], rotationY: 1.1 }, guests: [] } as const;
    expect(groundSeatedStageLead(cast, undefined)).toBe(cast);
    expect(groundSeatedStageLead(cast, vrm.scene)).toBe(cast);
    expect(applyPoseToVrm(vrm, pose.bones, 0)).toBe(true);
    const seat = measureStageSeatSupport(vrm.scene);
    if (!seat) throw new Error("좌판 위치 누락");
    const { leftY, rightY } = shoeHeights(vrm.scene);
    expect(Math.abs(leftY - rightY)).toBeLessThan(0.002);
    expect(seat.floorY).toBeCloseTo(Math.min(leftY, rightY), 5);
    const transfer = groundSeatedStageLead(cast, vrm.scene);
    const [x, y, z] = transfer.lead.position;
    expect([x, z, transfer.lead.rotationY]).toEqual([-0.73, -0.2, 1.1]);
    expect(transfer.guests).toBe(cast.guests);
    expect(y + seat.floorY - vrm.scene.position.y).toBeCloseTo(0.04, 5);
    expect(cast.lead.position[1]).toBe(0.04);
    vrm.scene.position.y += 0.25;
    expect(groundSeatedStageLead(cast, vrm.scene).lead.position[1]).toBeCloseTo(y, 5);
    for (const side of ["left", "right"] as const) {
      const foot = vrm.humanoid.getNormalizedBoneNode(`${side}Foot`);
      if (!foot) throw new Error("발목 누락");
      const sign = side === "left" ? 1 : -1;
      expect(foot.getWorldPosition(new Vector3()).x * sign).toBeGreaterThan(0.05);
      expect(foot.getWorldDirection(new Vector3()).x * sign).toBeGreaterThan(0.05);
      expect(new Vector3(0, 1, 0).transformDirection(foot.matrixWorld).y).toBeGreaterThan(0.999);
    }
  });
});
