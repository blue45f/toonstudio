import { readFileSync } from "node:fs";

import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { POSER_FINGER_BONES, pickNaturalIdlePose } from "../studio-pose-presets";
import { gripBodySurface } from "./studio-vrm-grip-body-surface";
import { createIdleGripBodyClearance, idleGripClearanceItems } from "./studio-vrm-idle-grip-body-clearance";
import { createStudioVrmGripContactPasses } from "./studio-vrm-grip-contact-passes";
import { buildPencilGeometry } from "./studio-vrm-pencil";
import { applyFingerRotations, applyPoseToVrm, correctVrmHangingHandPalmTwist, stripFingerBones } from "./studio-vrm-poser-utils";
import { createAutoGripFingerOverrides, measureVrmPropRigMetrics, resolvePropAttachment, type ResolvedPropAttachment } from "./studio-vrm-prop-rig";
import { createPropInstance, propDefById } from "./studio-vrm-props";

(globalThis as unknown as { self: typeof globalThis }).self = globalThis;

async function load(name: string) {
  const data = readFileSync(`apps/web/public/vrm/${name}.vrm`);
  const loader = new GLTFLoader().register(parser => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(Uint8Array.from(data).buffer, "");
  const vrm: VRM = gltf.userData.vrm;
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
  vrm.update(0);
  return vrm;
}

// 접촉 계산식을 다시 쓰지 않고 표시 메시의 실제 육각 면과 깎인 부분까지 광선을 쏜다.
function pencilFaces() {
  const model = buildPencilGeometry(THREE, "#ebb461");
  const vertex = (index: number) => new THREE.Vector3().fromBufferAttribute(model.getAttribute("position"), model.index!.getX(index));
  const faces: THREE.Triangle[] = [];
  for (let i = 0; i < model.index!.count; i += 3) faces.push(new THREE.Triangle(vertex(i), vertex(i + 1), vertex(i + 2)));
  model.dispose();
  return faces;
}

const faces = pencilFaces();
function skinContacts(vrm: VRM, side: "left" | "right", fit: ResolvedPropAttachment) {
  const hand = vrm.humanoid.getNormalizedBoneNode(`${side}Hand`);
  if (!hand) throw new Error("손목 관절 누락");
  const local = new THREE.Quaternion().setFromEuler(new THREE.Euler(...fit.rotationDeg.map(THREE.MathUtils.degToRad)));
  const inverse = new THREE.Matrix4().compose(
    hand.localToWorld(new THREE.Vector3(...fit.socketPosition)),
    hand.getWorldQuaternion(new THREE.Quaternion()).multiply(local),
    new THREE.Vector3().setScalar(fit.scale),
  ).invert();
  const bones = new Map<THREE.Object3D, string>();
  for (const name of POSER_FINGER_BONES) {
    if (!name.startsWith(side)) continue;
    const raw = vrm.humanoid.getRawBoneNode(name);
    const digit = name.match(/Thumb|Index|Middle|Ring|Little/u)?.[0];
    if (raw && digit) bones.set(raw, digit);
  }
  const palm = vrm.humanoid.getRawBoneNode(`${side}Hand`);
  if (palm) bones.set(palm, "Hand");
  const contacts = new Map<string, { gap: number; at: THREE.Vector3 }>();
  const ray = new THREE.Ray();
  const hit = new THREE.Vector3();
  const anchor = new THREE.Vector3(...fit.anchor.position);
  const point = new THREE.Vector3();
  vrm.scene.traverseVisible(mesh => {
    if (!(mesh instanceof THREE.SkinnedMesh)) return;
    const parts = mesh.skeleton.bones.map(bone => bones.get(bone));
    if (!parts.some(Boolean)) return;
    const indices = mesh.geometry.getAttribute("skinIndex");
    const weights = mesh.geometry.getAttribute("skinWeight");
    for (let i = 0; i < indices.count; i++) {
      const part = parts[indices.getX(i)];
      if (!part || weights.getX(i) < 0.5) continue;
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse).add(anchor);
      if (Math.hypot(point.x, point.z) > 0.025) continue;
      ray.origin.set(0, point.y, 0);
      ray.direction.set(point.x, 0, point.z).normalize();
      for (const face of faces) {
        if (!ray.intersectTriangle(face.a, face.b, face.c, false, hit)) continue;
        const gap = hit.sub(point).dot(ray.direction) * -fit.scale;
        if (gap < (contacts.get(part)?.gap ?? Infinity)) contacts.set(part, { gap, at: point.clone() });
        break;
      }
    }
  });
  return contacts;
}

// 보정에 쓴 볼록 껍질과 별개로 실제 연필 면의 세 모서리가 의상을 뚫는지 양방향으로 잰다.
function crossesFace(from: THREE.Triangle, to: THREE.Triangle) {
  const ray = new THREE.Ray();
  const hit = new THREE.Vector3();
  for (const [a, b] of [[from.a, from.b], [from.b, from.c], [from.c, from.a]] as const) {
    ray.origin.copy(a);
    ray.direction.subVectors(b, a).normalize();
    if (ray.intersectTriangle(to.a, to.b, to.c, false, hit) && a.distanceToSquared(hit) <= a.distanceToSquared(b)) return true;
  }
  return false;
}

function cutsCloth(vrm: VRM, hand: THREE.Object3D, fit: ResolvedPropAttachment) {
  const local = new THREE.Quaternion().setFromEuler(new THREE.Euler(...fit.rotationDeg.map(THREE.MathUtils.degToRad)));
  const direction = hand.getWorldQuaternion(new THREE.Quaternion()).multiply(local);
  const origin = hand.localToWorld(new THREE.Vector3(...fit.socketPosition))
    .sub(new THREE.Vector3(...fit.anchor.position).multiplyScalar(fit.scale).applyQuaternion(direction));
  const space = new THREE.Matrix4().compose(origin, direction, new THREE.Vector3().setScalar(fit.scale)).invert();
  const parts = faces.map(face => ({ face, box: new THREE.Box3().setFromPoints([face.a, face.b, face.c]) }));
  const region = parts.reduce((box, part) => box.union(part.box), new THREE.Box3());
  const surface = gripBodySurface(vrm, space, region, true);
  let step = surface.next();
  while (!step.done) step = surface.next();
  return step.value.faces.some(({ triangle, bounds }) => parts.some(({ box, face }) => box.intersectsBox(bounds)
    && (crossesFace(face, triangle) || crossesFace(triangle, face))));
}

describe("의상과 연필 사이의 간격", () => {
  it.each([
    ["sample", "leftHand", "primary", 1, 0.003],
    ["sample", "rightHand", "writing-grip", 1, 0],
    ["toonstudio-hero-v1/rofan-empress", "rightHand", "primary", 4, 0],
  ] as const)("%s의 %s에 든 %s 연필을 옷 밖으로 옮기고 해제하면 원래 팔로 복귀한다", async (name, bone, anchorId, deltaScale, shift) => {
    const vrm = await load(name);
    try {
      const metrics = measureVrmPropRigMetrics(vrm);
      const hand = vrm.humanoid.getNormalizedBoneNode(bone);
      const finger = vrm.humanoid.getNormalizedBoneNode(bone === "leftHand" ? "leftIndexProximal" : "rightIndexProximal");
      const def = propDefById("pencil");
      const base = createPropInstance("pencil", "held");
      if (!def || !base?.rig || !hand || !finger) throw new Error("연필 또는 손가락 누락");
      const prop = { ...base, bone, rig: { ...base.rig, anchorId, deltaScale, deltaPosition: [shift, 0, 0] as const } };
      const input = JSON.stringify(prop);
      const pose = pickNaturalIdlePose(name === "sample" ? "sample-vrm" : name);
      applyPoseToVrm(vrm, stripFingerBones(pose.bones), 0, undefined, { skipPalmCorrect: true });
      applyFingerRotations(vrm, createAutoGripFingerOverrides([prop], propDefById, metrics));
      correctVrmHangingHandPalmTwist(vrm);
      vrm.update(0);
      const fit = resolvePropAttachment(def, prop, metrics);
      const start = hand.getWorldPosition(new THREE.Vector3());
      const rotation = hand.getWorldQuaternion(new THREE.Quaternion());
      const digit = finger.quaternion.clone();
      expect(cutsCloth(vrm, hand, fit)).toBe(true);
      expect(idleGripClearanceItems([prop], metrics, pose.id)).toEqual([prop]);
      expect(idleGripClearanceItems([prop], metrics, "manual")).toEqual([]);
      expect(createIdleGripBodyClearance(vrm, prop, metrics, null, [bone])).toBeNull();
      for (const edit of [
        { deltaPosition: [0.012, 0, 0] }, { deltaRotationDeg: [0, 0, 1] }, { autoFingerPose: false },
      ] as const) {
        const custom = { ...prop, rig: { ...prop.rig, ...edit } };
        expect(idleGripClearanceItems([custom], metrics, pose.id)).toEqual([]);
      }
      const pass = createIdleGripBodyClearance(vrm, prop, metrics, null, []);
      if (!pass) throw new Error("연필과 의상 보정이 연결되지 않았습니다.");
      expect(pass.runUntil(-Infinity)).toBe(false);
      expect(hand.getWorldPosition(new THREE.Vector3()).distanceTo(start)).toBeLessThan(1e-8);
      pass.run();
      vrm.update(0);
      expect(cutsCloth(vrm, hand, fit)).toBe(false);
      expect(hand.getWorldPosition(new THREE.Vector3()).distanceTo(start)).toBeLessThan(name === "sample" ? 0.02 : 0.24);
      expect(hand.getWorldQuaternion(new THREE.Quaternion()).angleTo(rotation)).toBeLessThanOrEqual(Math.PI / 6 + 1e-6);
      expect(finger.quaternion.angleTo(digit)).toBeLessThan(1e-6);
      expect(pass.runUntil(-Infinity)).toBe(true);
      expect(pass.release()).toBe(true);
      expect(hand.getWorldPosition(new THREE.Vector3()).distanceTo(start)).toBeLessThan(1e-8);
      expect(hand.getWorldQuaternion(new THREE.Quaternion()).angleTo(rotation)).toBeLessThan(1e-6);
      expect(JSON.stringify(prop)).toBe(input);
    } finally {
      VRMUtils.deepDispose(vrm.scene);
    }
  });
});

describe("연필을 쥔 손", () => {
  it("팔이 흔들려도 손목과 잠근 검지는 그대로 두고 엄지와 중지만 보정한다", async () => {
    const vrm = await load("sample");
    const metrics = measureVrmPropRigMetrics(vrm);
    const item = createPropInstance("pencil", "writing");
    const arm = vrm.humanoid.getNormalizedBoneNode("rightLowerArm");
    const wrist = vrm.humanoid.getNormalizedBoneNode("rightHand");
    if (!item || !arm || !wrist) throw new Error("연필과 팔·손목 관절이 필요합니다.");
    applyFingerRotations(vrm, createAutoGripFingerOverrides([item], propDefById, metrics));
    const index = (["rightIndexProximal", "rightIndexIntermediate", "rightIndexDistal"] as const).map(name => {
      const bone = vrm.humanoid.getNormalizedBoneNode(name);
      if (!bone) throw new Error(name);
      return bone;
    });
    const locked = [wrist, ...index].map(node => ({ node, rotation: node.quaternion.clone() }));
    const passes = createStudioVrmGripContactPasses(vrm, [item], metrics, ["rightHand", "rightIndexDistal"]);
    expect(passes).toHaveLength(2);
    const rest = arm.quaternion.clone();
    const start = wrist.getWorldQuaternion(new THREE.Quaternion());
    for (let frame = 0; frame < 12; frame++) {
      arm.quaternion.copy(rest);
      arm.rotateZ(Math.sin(frame * Math.PI / 6) * 0.3);
      for (const pass of passes) pass.run();
      if (frame === 3) expect(wrist.getWorldQuaternion(new THREE.Quaternion()).angleTo(start)).toBeGreaterThan(0.1);
      for (const { node, rotation } of locked) expect(node.quaternion.equals(rotation)).toBe(true);
    }
    for (const pass of passes) pass.release();
    for (const { node, rotation } of locked) expect(node.quaternion.equals(rotation)).toBe(true);
  });

  const grips = [
    "sample", "AliciaSolid", "Sendagaya_Shino",
    ...["academy-female", "academy-female-blazer", "academy-male", "action-hunter", "chibi-mascot", "rofan-duke",
      "rofan-empress", "romance-female", "romance-male"].map(name => "toonstudio-hero-v1/" + name),
  ].flatMap(name => [1, 0.2, 0.5, 2, 4].flatMap(scale =>
    ["writing-grip", "primary"].map(anchor => [name, scale, anchor] as const)));

  it.each(grips)("%s 양손의 %s배 연필에서 %s 쪽을 잡아도 엄지와 검지가 반대 면에 닿고 중지가 받친다", async (name, scale, anchorId) => {
    const vrm = await load(name);
    const metrics = measureVrmPropRigMetrics(vrm);
    const def = propDefById("pencil");
    const item = createPropInstance("pencil", "right");
    if (!def || !item?.rig) throw new Error("연필 장착점 누락");
    const right = { ...item, rig: { ...item.rig, deltaScale: scale, anchorId } };
    const pair = [right, { ...right, uid: "left", bone: "leftHand" as const }];
    const pose = pickNaturalIdlePose(name);
    applyPoseToVrm(vrm, stripFingerBones(pose.bones), 0, undefined, { skipPalmCorrect: true });
    applyFingerRotations(vrm, createAutoGripFingerOverrides(pair, propDefById, metrics));
    correctVrmHangingHandPalmTwist(vrm);
    const passes = createStudioVrmGripContactPasses(vrm, pair, metrics, ["rightHand"]);
    expect(passes).toHaveLength(6);
    expect(createStudioVrmGripContactPasses(vrm, pair, metrics, ["rightHand", "leftMiddleDistal"])).toHaveLength(5);
    for (const pass of passes) pass.run();
    vrm.update(0);
    vrm.scene.updateMatrixWorld(true);
    for (const prop of pair) {
      const side = prop.bone === "leftHand" ? "left" : "right";
      const attachment = resolvePropAttachment(def, prop, metrics);
      const contacts = skinContacts(vrm, side, attachment);
      const writing = anchorId === "writing-grip";
      const sign = (side === "left" ? 1 : -1) * (writing ? 1 : -1);
      for (const [part, { gap }] of contacts) expect(gap, side + part).toBeGreaterThan(-0.0008);
      for (const digit of ["Thumb", "Index", "Middle"]) {
        const contact = contacts.get(digit);
        if (!contact) throw new Error(side + digit + " 접촉점 누락");
        expect(contact.gap, side + digit).toBeLessThan(0.0015);
        if (scale >= 1) {
          expect(contact.at.y).toBeGreaterThan(writing ? 0.032 : -0.0475);
          expect(contact.at.y).toBeLessThan(writing ? 0.074 : -0.001);
        } else {
          // 짧아져도 지우개나 흑연심을 쥐지 않고 각 끝에서 43mm 떨어진 기준의 14mm 이내를 집는다.
          expect(contact.at.y).toBeGreaterThan(-0.0475);
          expect(contact.at.y).toBeLessThan(0.094);
          expect(Math.abs(contact.at.y - (writing ? 0.058 : -0.027)) * attachment.scale).toBeLessThan(0.014);
        }
      }
      expect(contacts.get("Thumb")!.at.z * sign).toBeLessThan(0);
      expect(contacts.get("Index")!.at.z * sign).toBeGreaterThan(0);
      if (scale >= 0.5) expect(contacts.get("Middle")!.at.x).toBeLessThan(0);
    }
    const rig = right.rig;
    const changed = (edit: Partial<typeof rig>) => ({ ...item, rig: { ...rig, ...edit } });
    for (const prop of [
      changed({ gripFit: 0.82 }), changed({ deltaPosition: [0, 0.003, 0] }), changed({ deltaRotationDeg: [0, 0, 2] }),
      changed({ autoFingerPose: false }), changed({ mode: "custom" }),
    ]) {
      expect(createStudioVrmGripContactPasses(vrm, [prop], metrics, [])).toHaveLength(0);
    }
  });
});
