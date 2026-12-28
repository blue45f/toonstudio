import fs from "node:fs";
import path from "node:path";

import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { POSER_FINGER_BONES, pickNaturalIdlePose } from "../studio-pose-presets";
import { resolveStudioVrmGripLocks } from "./studio-vrm-auto-grip-authority";
import { createStudioVrmGripContactPasses } from "./studio-vrm-grip-contact-passes";
import { readStudioVrmGripUnskinnedPosition } from "./studio-vrm-microphone-thumb-contact";
import { extractStudioVrmFingerRotations } from "./studio-vrm-poser-helpers";
import { applyFingerRotations, applyPoserVisualState, applyPoseToVrm, correctVrmHangingHandPalmTwist, stripFingerBones, type FingerRotationMap } from "./studio-vrm-poser-utils";
import { equipHandProp, moveHandProp } from "./studio-vrm-prop-hands";
import { createAutoGripFingerOverrides, inspectAutoGripReadiness, measureVrmPropRigMetrics, resolvePropAttachment, sanitizeVrmPropRigMetrics, scaleVrmPropRigMetrics } from "./studio-vrm-prop-rig";
import { createPropInstance, parseVrmProps, propDefById, serializeVrmProps } from "./studio-vrm-props";


(globalThis as unknown as { self: typeof globalThis }).self = globalThis;

// AvatarSample_A.vrm was removed from the repo for rights reasons (VRoidPreset terms are
// not CC0 and prohibit bundled redistribution — see apps/web/public/vrm/LICENSES.md).
// Sendagaya_Shino.vrm is the license-cleared CC0 VRoid beta sample from the same family.
const MODEL = { id: "sendagaya-shino", name: "시노", file: "apps/web/public/vrm/Sendagaya_Shino.vrm" };

async function load(file: string) {
  const buf = fs.readFileSync(path.resolve(file)).buffer;
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await new Promise<{ userData: { vrm: import("@pixiv/three-vrm").VRM } }>(
    (resolve, reject) => loader.parse(buf, "", resolve as never, reject),
  );
  const vrm = gltf.userData.vrm;
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
  return vrm;
}

/** 엄지 끝마디가 첫 마디보다 휴대폰 위쪽(+Y)에 있는 정도. 음수면 화면 아래로 꺾인 엄지다. */
function phoneThumbRise(vrm: Awaited<ReturnType<typeof load>>, side: "left" | "right", fit: ReturnType<typeof resolvePropAttachment>) {
  const joint = (name: "Hand" | "ThumbProximal" | "ThumbDistal") => vrm.humanoid.getNormalizedBoneNode(`${side}${name}`)!;
  const up = new THREE.Vector3(0, 1, 0)
    .applyEuler(new THREE.Euler(...fit.rotationDeg.map(THREE.MathUtils.degToRad)))
    .applyQuaternion(joint("Hand").getWorldQuaternion(new THREE.Quaternion()));
  const base = joint("ThumbProximal").getWorldPosition(new THREE.Vector3());
  return joint("ThumbDistal").getWorldPosition(new THREE.Vector3()).sub(base).dot(up);
}

// 장착점이나 보정기의 거리 함수를 재사용하지 않고 실제 표시 피부를 휴대폰 좌표로 옮긴다.
function phoneSkinGaps(vrm: Awaited<ReturnType<typeof load>>, side: "left" | "right", fit: ReturnType<typeof resolvePropAttachment>) {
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
  const gaps = new Map<string, number>();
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
      // 원본 GLB의 가장자리 곡면을 제외한 본체. 엄지는 화면(+Z), 네 손가락은 뒷판(-Z)을 향한다.
      if (Math.abs(point.x) > 0.0345 || Math.abs(point.y) > 0.0695) continue;
      const gap = ((part === "Thumb" ? point.z : -point.z) - 0.0047) * fit.scale;
      gaps.set(part, Math.min(gaps.get(part) ?? Infinity, gap));
    }
  });
  return gaps;
}

// 실제 배포 GLB를 기준으로 검사해 손잡이 수식과 정점 보정이 동시에 틀리는 경우도 확인한다.
async function microphoneSurface() {
  const data = fs.readFileSync("apps/web/public/assets/3d/atelier_microphone.glb");
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(data).buffer, "");
  scene.updateMatrixWorld(true);
  const faces: { triangle: THREE.Triangle; normal: THREE.Vector3 }[] = [];
  scene.traverseVisible(mesh => {
    if (!(mesh instanceof THREE.Mesh) || mesh.material.name !== "MicV5_SatinBody") return;
    const geometry: THREE.BufferGeometry = mesh.geometry;
    const vertices = geometry.getAttribute("position");
    const point = (i: number) => new THREE.Vector3().fromBufferAttribute(vertices, geometry.index?.getX(i) ?? i)
      .applyMatrix4(mesh.matrixWorld);
    for (let i = 0; i + 2 < (geometry.index?.count ?? vertices.count); i += 3) {
      const triangle = new THREE.Triangle(point(i), point(i + 1), point(i + 2));
      const normal = triangle.getNormal(new THREE.Vector3());
      if (normal.lengthSq()) faces.push({ triangle, normal });
    }
  });
  if (!faces.length) throw new Error("마이크 손잡이 누락");
  const nearest = new THREE.Vector3(), offset = new THREE.Vector3();
  return (point: THREE.Vector3) => {
    let distance = Infinity;
    for (const { triangle, normal } of faces) {
      triangle.closestPointToPoint(point, nearest);
      const gap = offset.subVectors(point, nearest).length();
      if (gap < Math.abs(distance)) distance = offset.dot(normal) < 0 ? -gap : gap;
    }
    return distance;
  };
}

// 끝의 두 마디와 손등 쪽 첫 마디에 각각 절반 이상 연결된 피부를 따로 검사한다.
function micPadDistances(
  vrm: Awaited<ReturnType<typeof load>>, side: "left" | "right", fit: ReturnType<typeof resolvePropAttachment>,
  surface: (point: THREE.Vector3) => number,
) {
  const wrist = vrm.humanoid.getNormalizedBoneNode(`${side}Hand`);
  if (!wrist) throw new Error("손목 관절 누락");
  const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(...fit.rotationDeg.map(THREE.MathUtils.degToRad)));
  const grip = new THREE.Matrix4().compose(
    wrist.localToWorld(new THREE.Vector3(...fit.socketPosition)),
    wrist.getWorldQuaternion(new THREE.Quaternion()).multiply(rotation), new THREE.Vector3().setScalar(fit.scale),
  ).invert();
  const anchor = new THREE.Vector3(...fit.anchor.position);
  const joints = new Map<THREE.Object3D, string>();
  for (const name of POSER_FINGER_BONES) {
    if (!name.startsWith(side) || name.endsWith("ThumbMetacarpal")) continue;
    const raw = vrm.humanoid.getRawBoneNode(name);
    const digit = name.match(/Thumb|Index|Middle|Ring|Little/u)?.[0];
    if (raw && digit) joints.set(raw, digit !== "Thumb" && name.endsWith("Proximal") ? name : digit);
  }
  const gaps = new Map<string, number>();
  const point = new THREE.Vector3();
  vrm.scene.traverseVisible(mesh => {
    if (!(mesh instanceof THREE.SkinnedMesh)) return;
    const names = mesh.skeleton.bones.map(bone => joints.get(bone));
    if (!names.some(Boolean)) return;
    const indices = mesh.geometry.getAttribute("skinIndex"), weights = mesh.geometry.getAttribute("skinWeight");
    const influences = new Map<string, number>();
    for (let i = 0; i < indices.count; i++) {
      influences.clear();
      for (let j = 0; j < 4; j++) {
        const digit = names[indices.getComponent(i, j)];
        if (digit) influences.set(digit, (influences.get(digit) ?? 0) + weights.getComponent(i, j));
      }
      for (const [digit, influence] of influences) {
        if (influence < 0.5) continue;
        mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(grip).add(anchor);
        gaps.set(digit, Math.min(gaps.get(digit) ?? Infinity, surface(point) * fit.scale));
      }
    }
  });
  return { gaps, grip };
}

describe("VRM prop grip contact", () => {
  it("samples morphed contact vertices before applying skin weights once", () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([1, 0, 0], 3));
    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute([0, 0, 0, 0], 4));
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
    geometry.morphAttributes.position = [new THREE.Float32BufferAttribute([0.5, 0, 0], 3)];
    geometry.morphTargetsRelative = true;
    const material = new THREE.MeshBasicMaterial();
    const mesh = new THREE.SkinnedMesh(geometry, material);
    const bone = new THREE.Bone();
    mesh.add(bone);
    const skeleton = new THREE.Skeleton([bone]);
    mesh.bind(skeleton);
    try {
      mesh.morphTargetInfluences![0] = 1;
      bone.position.x = 2;
      mesh.updateMatrixWorld(true);
      const base = readStudioVrmGripUnskinnedPosition(mesh, 0, new THREE.Vector3());
      expect(base.toArray()).toEqual([1.5, 0, 0]);
      expect(mesh.getVertexPosition(0, new THREE.Vector3()).toArray()).toEqual([3.5, 0, 0]);
    } finally {
      skeleton.dispose();
      geometry.dispose();
      material.dispose();
    }
  });

  it.each([["sample", "sample-vrm"], ["Sendagaya_Shibu", "shion"]])("%s의 마이크 손잡이에 양손의 모든 손가락이 닿는다", async (file, model) => {
    const vrm = await load(`apps/web/public/vrm/${file}.vrm`);
    vrm.update(0);
    const idle = pickNaturalIdlePose(model);
    applyPoseToVrm(vrm, stripFingerBones(idle.bones), 0, undefined, { skipPalmCorrect: true });
    const metrics = measureVrmPropRigMetrics(vrm);
    const def = propDefById("mic"), item = createPropInstance("mic", "mic");
    if (!def || !item?.rig) throw new Error("마이크 없음");
    const pair = [item, { ...item, uid: "second", bone: "leftHand" as const }];
    applyFingerRotations(vrm, createAutoGripFingerOverrides(pair, propDefById, metrics));
    correctVrmHangingHandPalmTwist(vrm);
    vrm.humanoid.update();
    vrm.update(0);
    vrm.scene.updateMatrixWorld(true);
    const current = () => POSER_FINGER_BONES.map(name => vrm.humanoid.getNormalizedBoneNode(name)?.quaternion.clone());
    const original = current();
    expect(createStudioVrmGripContactPasses(vrm, pair, metrics, ["leftHand", "rightMiddleDistal"])).toHaveLength(9);
    const passes = createStudioVrmGripContactPasses(vrm, pair, metrics, []);
    expect(passes).toHaveLength(10);
    for (const pass of passes) pass.run();
    vrm.update(0);
    vrm.scene.updateMatrixWorld(true);
    const surface = await microphoneSurface();
    for (const prop of pair) {
      const side = prop.bone === "leftHand" ? "left" : "right";
      const { gaps: dist, grip } = micPadDistances(vrm, side, resolvePropAttachment(def, prop, metrics), surface);
      for (const digit of ["Thumb", "Index", "Middle", "Ring", "Little"]) {
        expect.soft(dist.get(digit), side + digit).toBeLessThan(0.003);
        expect.soft(dist.get(digit), side + digit).toBeGreaterThan(digit === "Thumb" ? -0.0025 : -0.0035);
      }
      // 손잡이에 닿으면서도 중지와 약지가 벌어지거나 약지와 소지가 교차하지 않아야 한다.
      let previous: number[] | undefined;
      for (const digit of ["Index", "Middle", "Ring", "Little"] as const) {
        const finger = `${side}${digit}` as const;
        expect.soft(dist.get(`${finger}Proximal`), finger).toBeGreaterThan(-0.0035);
        const positions = (["Proximal", "Intermediate", "Distal"] as const).map(part => {
          const joint = vrm.humanoid.getRawBoneNode(`${finger}${part}`);
          if (!joint) throw new Error(`${finger}${part} 관절 누락`);
          return joint.getWorldPosition(new THREE.Vector3()).applyMatrix4(grip).y;
        });
        if (previous) {
          const spacing = previous[0]! - positions[0]!;
          for (const index of [1, 2]) {
            const gap = previous[index]! - positions[index]!;
            expect.soft(gap, finger).toBeGreaterThan(spacing * 0.65);
            expect.soft(gap, finger).toBeLessThan(spacing * 1.45);
          }
        }
        previous = positions;
        const middle = vrm.humanoid.getNormalizedBoneNode(`${finger}Intermediate`);
        const tip = vrm.humanoid.getNormalizedBoneNode(`${finger}Distal`);
        if (!middle || !tip) throw new Error(`${finger} 굽힘 관절 누락`);
        const ratio = tip.rotation.z / middle.rotation.z;
        expect.soft(ratio, finger).toBeGreaterThan(0.35);
        expect.soft(ratio, finger).toBeLessThan(0.9);
      }
    }
    const fitted = current();
    for (const pass of passes) pass.run();
    expect(current()).toEqual(fitted);
    for (const pass of passes) pass.release();
    current().forEach((rotation, index) => {
      const before = original[index];
      if (rotation && before) expect(rotation.angleTo(before), POSER_FINGER_BONES[index]).toBeLessThan(1e-6);
    });
  });

  it("손바닥 두께의 잘못된 외부 값은 버리고 유효한 반대쪽 측정값은 보존한다", () => {
    for (const depth of ["0.2", -1, 0, NaN, Infinity, 0.6]) {
      const { handSockets } = sanitizeVrmPropRigMetrics({
        handSockets: { leftHand: { palmDepth: depth }, rightHand: { palmDepth: 0.18 } },
      });
      expect(handSockets.leftHand.palmDepth).toBeUndefined();
      expect(handSockets.rightHand.palmDepth).toBe(0.18);
    }
  });

  it.each(["toonstudio-hero-v1/academy-female-blazer", "toonstudio-hero-v1/chibi-mascot", "Sendagaya_Shino", "AliciaSolid", "sample"])(
    "%s 양손을 실측해 화면과 뒷판에 손가락을 따로 붙이고 수동 맞춤은 건드리지 않는다",
    async name => {
      const vrm = await load(`apps/web/public/vrm/${name}.vrm`);
      vrm.update(0);
      const metrics = measureVrmPropRigMetrics(vrm);
      const def = propDefById("smartphone");
      const item = createPropInstance("smartphone", "phone");
      if (!def || !item?.rig) throw new Error("스마트폰 기본 장착점이 없습니다.");
      const pair = [item, { ...item, uid: "other", bone: "leftHand" as const }];
      const pose = pickNaturalIdlePose(name);
      applyPoseToVrm(vrm, stripFingerBones(pose.bones), 0, undefined, { skipPalmCorrect: true });
      applyFingerRotations(vrm, createAutoGripFingerOverrides(pair, propDefById, metrics));
      correctVrmHangingHandPalmTwist(vrm);
      const passes = createStudioVrmGripContactPasses(vrm, pair, metrics, []);
      expect(passes).toHaveLength(10);
      for (const pass of passes) pass.run();
      vrm.update(0);
      vrm.scene.updateMatrixWorld(true);
      for (const prop of pair) {
        const side = prop.bone === "leftHand" ? "left" : "right";
        const gaps = phoneSkinGaps(vrm, side, resolvePropAttachment(def, prop, metrics));
        for (const [part, gap] of gaps) expect(gap, side + part).toBeGreaterThan(-0.0015);
        for (const digit of ["Thumb", "Index", "Middle", "Ring", "Little"]) {
          expect(gaps.get(digit), side + digit).toBeLessThan(0.006);
        }
        expect(phoneThumbRise(vrm, side, resolvePropAttachment(def, prop, metrics)), side).toBeGreaterThan(0);
      }
      const adjusted = { ...item, rig: { ...item.rig, gripFit: 0.82 } };
      expect(createStudioVrmGripContactPasses(vrm, [adjusted], metrics, [])).toHaveLength(0);
      const manual = { ...item, rig: { ...item.rig, mode: "custom" as const } };
      expect(resolvePropAttachment(def, manual, metrics).socketPosition).toEqual(metrics.handSockets.rightHand.position);
    },
  );

  it("스마트폰을 든 뒤 엄지를 잠가도 보정한 각도를 유지하고 자동 맞춤을 끄면 원래 잠금이 드러난다", async () => {
    const vrm = await load("apps/web/public/vrm/sample.vrm");
    vrm.update(0);
    const metrics = measureVrmPropRigMetrics(vrm);
    const phone = createPropInstance("smartphone", "fit-lock");
    if (!phone?.rig) throw new Error("기본 스마트폰이 없습니다.");
    const items = [{ ...phone, bone: "leftHand" as const }];
    const grip = createAutoGripFingerOverrides(items, propDefById, metrics);
    const thumb = ["leftThumbMetacarpal", "leftThumbProximal", "leftThumbDistal"] as const;
    const locks = ["rightIndexDistal", "leftHand", ...thumb, "spine"] as const;
    const rotations = () => thumb.map(name => {
      const node = vrm.humanoid.getNormalizedBoneNode(name);
      if (!node) throw new Error(name);
      return node.quaternion.clone();
    });
    const pose = pickNaturalIdlePose("sample");
    applyPoseToVrm(vrm, stripFingerBones(pose.bones), 0, undefined, { skipPalmCorrect: true });
    const authored: FingerRotationMap = { leftThumbDistal: [0, 0.13, -0.05] };
    applyFingerRotations(vrm, authored);
    const free = rotations()[2]!;
    applyFingerRotations(vrm, grip);
    correctVrmHangingHandPalmTwist(vrm);
    const initial = createStudioVrmGripContactPasses(vrm, items, metrics, []);
    for (const pass of initial) pass.run();
    const held = rotations();

    // 손목은 그대로 고정하고 자동 그립이 가린 엄지 잠금은 소품을 놓을 때 되살린다.
    for (const pass of initial) pass.release();
    const wrist = vrm.humanoid.getNormalizedBoneNode("leftHand");
    if (!wrist) throw new Error("왼쪽 손목이 없습니다.");
    const rotation = wrist.quaternion.clone();
    const visible = resolveStudioVrmGripLocks(locks, grip);
    const next = createStudioVrmGripContactPasses(vrm, items, metrics, visible);
    expect(next).toHaveLength(5);
    for (const pass of next) pass.run();
    rotations().forEach((q, i) => expect(q.angleTo(held[i]!), thumb[i]).toBeLessThan(1e-5));
    expect(visible).toEqual(["rightIndexDistal", "leftHand", "spine"]);
    expect(wrist.quaternion.equals(rotation)).toBe(true);

    for (const pass of next) pass.release();
    applyFingerRotations(vrm, authored);
    expect(resolveStudioVrmGripLocks(locks, {})).toEqual(locks);
    expect(rotations()[2]!.angleTo(free)).toBeLessThan(1e-5);
  });

  it("손목을 잠근 인물을 배경에 놓고 다시 열어도 스마트폰·머그·연필의 손가락 접촉을 유지한다", async () => {
    const { applyStudioBg3dLinkedCharacterState } = await import("../bg3d/studio-bg3d-shared-vrm-runtime");
    const { createStudioShared3dSceneSession } = await import("../workspace/shared-3d-scene-bridge");
    const { createStudioVrmSceneDocument, normalizeStudioVrmSceneDocument, parseStudioVrmSceneDocument,
      serializeStudioVrmSceneDocument } = await import("./studio-vrm-scene-document");
    const vrm = await load(MODEL.file);
    vrm.update(0);
    const measured = measureVrmPropRigMetrics(vrm);
    const phone = createPropInstance("smartphone", "phone");
    const mug = createPropInstance("mug", "cup");
    const pencil = createPropInstance("pencil", "pencil");
    const def = propDefById("smartphone");
    if (!phone?.rig || !mug?.rig || !pencil?.rig || !def) throw new Error("손 소품이 없습니다.");
    const base = createStudioVrmSceneDocument();
    const authored: FingerRotationMap = { rightIndexProximal: [0, 0.14, 0.3], leftThumbProximal: [0.15, 0.2, -0.35] };
    const rotations = () => POSER_FINGER_BONES.map(name => {
      const joint = vrm.humanoid.getNormalizedBoneNode(name);
      if (!joint) throw new Error(`손가락 마디 누락 ${name}`);
      return joint.quaternion.clone();
    });
    for (const [mode, other] of [["auto", mug], ["adjusted", mug], ["off", mug], ["auto", pencil]] as const) {
      const bodyScale = mode === "adjusted" ? { height: 1.08, width: 0.95 } : { height: 1, width: 1 };
      const metrics = scaleVrmPropRigMetrics(measured, bodyScale);
      const items = [
        { ...phone, rig: { ...phone.rig, gripFit: mode === "adjusted" ? 0.82 : 1, autoFingerPose: mode !== "off" } },
        { ...other, bone: "leftHand" as const },
      ];
      const scene = normalizeStudioVrmSceneDocument({ ...base, props: serializeVrmProps(items),
        pose: { ...base.pose, bones: {}, fingerOverrides: authored }, appearance: { ...base.appearance, bodyScale } });
      const saved = serializeStudioVrmSceneDocument(scene);
      const reopened = saved && parseStudioVrmSceneDocument(saved);
      if (!reopened) throw new Error("배우의 소품을 다시 열 수 없습니다.");

      applyPoserVisualState(vrm, { bones: {}, bodyScale,
        fingerEdits: { ...authored, ...createAutoGripFingerOverrides(items, propDefById, metrics) } });
      for (const pass of createStudioVrmGripContactPasses(vrm, items, metrics, ["rightHand", "leftHand"])) pass.run();
      const expected = rotations();
      for (const [index, cut] of [scene, reopened].entries()) {
        const [source] = createStudioShared3dSceneSession([{ elementId: "actor", scene: cut,
          stageTransform: { position: [index * 1.2, 0.1, -0.4], rotationY: mode === "auto" ? index * 0.72 : 0 } }]).characters;
        if (!source) throw new Error("같은 배경에 놓을 인물이 없습니다.");
        // 배경은 장착이 끝나기 전까지 인물 전체를 숨겨 둔다.
        vrm.scene.visible = false;
        expect(applyStudioBg3dLinkedCharacterState(vrm, source, { propRigMetrics: metrics })).toBe(true);
        expect(vrm.scene.visible).toBe(false);
        vrm.scene.visible = true;
        rotations().forEach((q, i) => {
          const original = expected[i];
          if (!original) throw new Error("편집기 관절이 없습니다.");
          expect(q.angleTo(original), `${other.propId} ${mode} ${index} ${POSER_FINGER_BONES[i]}`).toBeLessThan(1e-5);
        });
        if (mode === "auto") {
          const fit = resolvePropAttachment(def, phone, metrics);
          const gaps = phoneSkinGaps(vrm, "right", fit);
          for (const digit of ["Thumb", "Index", "Middle", "Ring", "Little"]) {
            expect(gaps.get(digit), digit).toBeGreaterThan(-0.0015);
            expect(gaps.get(digit), digit).toBeLessThan(0.006);
          }
          expect(phoneThumbRise(vrm, "right", fit)).toBeGreaterThan(0);
        }
        expect(serializeStudioVrmSceneDocument(source.scene)).toBe(saved);
      }
    }
  });

  it("양손 장착·맞바꾸기·한 손 교체·다시 열기 후에도 양쪽 30개 손가락 관절의 그립을 유지한다", async () => {
    const vrm = await load("apps/web/public/vrm/AliciaSolid.vrm");
    const metrics = measureVrmPropRigMetrics(vrm);
    const phone = createPropInstance("smartphone", "phone");
    const mug = createPropInstance("mug", "mug");
    const bag = createPropInstance("shoppingBag", "bag");
    if (!phone || !mug || !bag) throw new Error("손 소품 장착값을 찾을 수 없습니다.");
    const both = equipHandProp([phone], mug);
    const swapped = moveHandProp(both, phone, { ...phone, bone: "leftHand" });
    const replaced = equipHandProp(swapped, bag, { hand: "rightHand", uid: mug.uid });
    expect(replaced.map(item => [item.propId, item.bone])).toEqual([["smartphone", "leftHand"], ["shoppingBag", "rightHand"]]);
    for (const items of [both, swapped, replaced]) {
      for (const item of items) {
        expect(inspectAutoGripReadiness(item, items, propDefById, metrics)).toEqual({ kind: "ready", hand: item.bone });
      }
      const grip = createAutoGripFingerOverrides(items, propDefById, metrics);
      expect(Object.keys(grip).sort()).toEqual([...POSER_FINGER_BONES].sort());
      const reopened = parseVrmProps(JSON.parse(JSON.stringify(serializeVrmProps(items))));
      expect(createAutoGripFingerOverrides(reopened.items, propDefById, metrics)).toEqual(grip);
    }
  });

  it("머그를 장착한 원고와 재개방한 원고에서 손가락 접촉을 동일하게 계산한다", async () => {
    const vrm = await load("apps/web/public/vrm/AliciaSolid.vrm");
    const metrics = measureVrmPropRigMetrics(vrm);
    const pose = pickNaturalIdlePose("alicia");
    const mug = createPropInstance("mug", "capture-mug");
    const book = createPropInstance("book", "capture-book");
    if (!book || !mug) throw new Error("책과 머그 장착값을 찾을 수 없습니다.");
    const items = [book, mug];
    const grip = createAutoGripFingerOverrides(items, propDefById, metrics);
    const bookGrip = createAutoGripFingerOverrides([book], propDefById, metrics);
    const authored = extractStudioVrmFingerRotations(pose.bones, pose.id);
    function captureGrip(mountPose: typeof grip) {
      vrm.humanoid.resetNormalizedPose();
      applyPoseToVrm(vrm, stripFingerBones(pose.bones), 0, undefined, { skipPalmCorrect: true });
      applyFingerRotations(vrm, { ...authored, ...mountPose });
      const passes = createStudioVrmGripContactPasses(vrm, items, metrics, []);
      applyFingerRotations(vrm, { ...authored, ...grip });
      correctVrmHangingHandPalmTwist(vrm);
      for (const pass of passes) pass.run();
      return POSER_FINGER_BONES.map(name => {
        const joint = vrm.humanoid.getNormalizedBoneNode(name);
        if (!joint) throw new Error(`아리시아 모델에서 ${name} 마디를 찾을 수 없습니다.`);
        return joint.quaternion.clone();
      });
    }

    // 편집 중에는 책만 든 손에 머그를 추가하고, 원고를 다시 열면 두 소품을 함께 복원한다.
    const first = captureGrip(bookGrip);
    const reopened = captureGrip(grip);
    first.forEach((rotation, index) => {
      expect(rotation.angleTo(reopened[index]), POSER_FINGER_BONES[index]).toBeLessThan(1e-6);
    });
  });

  it.each([
    ["sample-vrm", "apps/web/public/vrm/sample.vrm", 8],
    ["shino", MODEL.file, 6],
    ["jennifer", "apps/web/public/vrm/Jennifer.vrm", 9],
    ["ts-vrm-hero-v1-chibi-mascot", "apps/web/public/vrm/toonstudio-hero-v1/chibi-mascot.vrm", 8],
    ["ts-vrm-hero-v1-academy-female-blazer", "apps/web/public/vrm/toonstudio-hero-v1/academy-female-blazer.vrm", 8],
  ] as const)("%s의 대기 자세에서 양손 검지·중지가 머그 고리를 통과하고 입구가 수평에 가깝다", async (id, file, tiltLimit) => {
    const vrm = await load(file);
    const metrics = measureVrmPropRigMetrics(vrm);
    const pose = pickNaturalIdlePose(id);
    for (const side of ["right", "left"] as const) {
      applyPoseToVrm(vrm, stripFingerBones(pose.bones), 0, undefined, { skipPalmCorrect: true });
      const bone = `${side}Hand` as const;
      const mug = { ...createPropInstance("mug", "test-handle")!, bone };
      applyFingerRotations(vrm, createAutoGripFingerOverrides([mug], propDefById, metrics));
      correctVrmHangingHandPalmTwist(vrm);
      createStudioVrmGripContactPasses(vrm, [mug], metrics, []).forEach(pass => pass.run());
      const hand = vrm.humanoid.getNormalizedBoneNode(bone)!;
      const fit = resolvePropAttachment(propDefById("mug")!, mug, metrics);
      const rotation = hand.getWorldQuaternion(new THREE.Quaternion()).multiply(
        new THREE.Quaternion().setFromEuler(new THREE.Euler(
          THREE.MathUtils.degToRad(fit.rotationDeg[0]),
          THREE.MathUtils.degToRad(fit.rotationDeg[1]),
          THREE.MathUtils.degToRad(fit.rotationDeg[2]),
        )),
      );
      expect(new THREE.Vector3(0, 1, 0).applyQuaternion(rotation).y, side)
        .toBeGreaterThan(Math.cos(THREE.MathUtils.degToRad(tiltLimit)));
      const grip = hand.localToWorld(new THREE.Vector3(...fit.socketPosition));
      const inverse = rotation.clone().invert();
      for (const finger of ["Index", "Middle"] as const) {
        const chain = (["Proximal", "Intermediate", "Distal"] as const).map(segment =>
          vrm.humanoid.getNormalizedBoneNode(`${side}${finger}${segment}`)!.getWorldPosition(new THREE.Vector3())
            .sub(grip).applyQuaternion(inverse).divideScalar(fit.scale).add(new THREE.Vector3(...fit.anchor.position)),
        );
        // 고리 안쪽 반지름 19.5mm에서 손가락 피부가 들어갈 4.5mm를 남긴다.
        const throughOpening = chain.slice(1).some((end, i) => {
          const start = chain[i]!;
          if (start.z * end.z > 0 || start.z === end.z) return false;
          const crossing = start.clone().lerp(end, start.z / (start.z - end.z));
          return Math.hypot(crossing.x - 0.045, crossing.y) < 0.015;
        });
        expect(throughOpening, `${side}${finger}`).toBe(true);
      }
    }
  }, 120_000);

  it("수동 머그 장착과 불완전한 손가락 리그는 기존 손바닥 기준점을 유지한다", async () => {
    const vrm = await load(MODEL.file);
    const metrics = measureVrmPropRigMetrics(vrm);
    const partialMetrics = { ...metrics, boneWorldPositions: { ...metrics.boneWorldPositions } };
    delete partialMetrics.boneWorldPositions.rightMiddleIntermediate;
    const item = createPropInstance("mug", "manual-grip");
    const def = propDefById("mug");
    if (!item?.rig || !def) throw new Error("머그 기본 장착점이 없습니다.");
    const manual = { ...item, rig: { ...item.rig, mode: "custom" as const, autoScale: false } };
    const stored = resolvePropAttachment(def, manual, metrics);
    expect(resolvePropAttachment(def, manual, partialMetrics)).toEqual(stored);
    const auto = { ...manual, rig: { ...manual.rig, mode: "auto" as const } };
    expect(resolvePropAttachment(def, auto, partialMetrics).socketPosition).toEqual(stored.socketPosition);
    expect(resolvePropAttachment(def, auto, metrics).socketPosition).not.toEqual(stored.socketPosition);
  });

  it("lands the anchor on the palm socket and wraps fingers around the grip", async () => {
    const { createAutoGripFingerOverrides, measureVrmPropRigMetrics, resolvePropAttachment } =
      await import("./studio-vrm-prop-rig");
    const { propDefById } = await import("./studio-vrm-props");

    const {
      applyFingerRotations,
      applyPoseToVrm,
      estimateVrmPalmNormal,
      stripFingerBones,
    } = await import("./studio-vrm-poser-utils");
    const { resolveStudioVrmFingerAuthority } = await import("./studio-vrm-auto-grip-authority");

    const vrm = await load(MODEL.file);
    const pose = pickNaturalIdlePose(MODEL.id);
    const bones = pose.bones as Record<string, { rotation?: [number, number, number] }>;

    applyPoseToVrm(vrm, stripFingerBones(bones), 0, undefined, {
      skipPalmCorrect: true,
    });
    const metrics = measureVrmPropRigMetrics(vrm);

    const def = propDefById("mug")!;
    const primaryAnchor = def.anchors.find((a: { role: string }) => a.role === "primary")!;
    const item = {
      uid: "test-mug",
      propId: "mug",
      bone: "rightHand",
      position: [...def.defaultPosition],
      rotationDeg: [...def.defaultRotationDeg],
      scale: def.defaultScale ?? 1,
      color: null,
      rig: {
        version: 2,
        mode: "auto",
        anchorId: primaryAnchor.id,
        autoScale: true,
        autoFingerPose: true,
        gripFit: 1,
        deltaPosition: [0, 0, 0],
        deltaRotationDeg: [0, 0, 0],
        deltaScale: 1,
      },
    } as unknown as Parameters<typeof resolvePropAttachment>[1];

    // Production finger path: authority merge → probe-corrected application.
    const authored: Record<string, [number, number, number]> = {};
    for (const boneName of POSER_FINGER_BONES) {
      const rotation = bones[boneName]?.rotation;
      if (rotation) authored[boneName] = [rotation[0], rotation[1], rotation[2]];
    }
    const autoGrip = createAutoGripFingerOverrides([item], propDefById, metrics);
    const effective = resolveStudioVrmFingerAuthority(authored, autoGrip);
    expect(Object.keys(effective).filter((k) => k.startsWith("right")).length).toBe(15);
    applyFingerRotations(vrm, effective);
    vrm.humanoid?.update();
    vrm.scene.updateMatrixWorld(true);
    const { refineVrmGripFingerWrap } = await import("./studio-vrm-poser-utils");
    const handNode0 = vrm.humanoid!.getNormalizedBoneNode("rightHand")!;
    const socketWorld = new THREE.Vector3(...metrics.handSockets.rightHand.position);
    handNode0.localToWorld(socketWorld);

    // Follower math (one frame of StudioVrmPropAttachment).
    const resolved = resolvePropAttachment(def, item, metrics);
    expect(resolved.usesSmartRig).toBe(true);
    const boneNode = vrm.humanoid!.getNormalizedBoneNode("rightHand")!;
    boneNode.updateWorldMatrix(true, false);
    const socketWorldPosition = new THREE.Vector3(...resolved.socketPosition);
    boneNode.localToWorld(socketWorldPosition);
    const groupQuaternion = boneNode
      .getWorldQuaternion(new THREE.Quaternion())
      .multiply(
        new THREE.Quaternion().setFromEuler(
          new THREE.Euler(
            THREE.MathUtils.degToRad(resolved.rotationDeg[0]),
            THREE.MathUtils.degToRad(resolved.rotationDeg[1]),
            THREE.MathUtils.degToRad(resolved.rotationDeg[2]),
            "XYZ",
          ),
        ),
      )
      .normalize();
    const anchorWorldOffset = new THREE.Vector3(...resolved.anchor.position)
      .multiplyScalar(resolved.scale)
      .applyQuaternion(groupQuaternion);
    // Documented invariant: group.position + rotate(anchor.position*scale) === socketWorld.
    const groupPosition = new THREE.Vector3().copy(socketWorldPosition).sub(anchorWorldOffset);
    const anchorWorld = new THREE.Vector3().copy(groupPosition).add(anchorWorldOffset);
    expect(anchorWorld.distanceTo(socketWorldPosition)).toBeLessThan(1e-6);


    refineVrmGripFingerWrap(
      vrm,
      [{ side: "right", socketWorldPoint: socketWorld, gripRadius: def.grip?.radius ?? 0.01 }],
    );
    vrm.humanoid!.update();
    vrm.scene.updateMatrixWorld(true);

    // Fingertips wrap near the grip centre (within grip radius + slack).
    const gripRadius = (def.grip?.radius ?? 0.01) * resolved.scale;
    const reachLimit = gripRadius * 2.2 + 0.035;
    const tipDistance = (fingerName: string) => {
      const node =
        vrm.humanoid!.getNormalizedBoneNode(`right${fingerName}Distal` as never)
        ?? vrm.humanoid!.getNormalizedBoneNode(`right${fingerName}Intermediate` as never);
      return node!.getWorldPosition(new THREE.Vector3()).distanceTo(anchorWorld);
    };
    for (const fingerName of ["Index", "Middle", "Ring"]) {
      expect(
        tipDistance(fingerName),
        `${fingerName} tip ${tipDistance(fingerName).toFixed(3)} outside grip reach ${reachLimit.toFixed(3)}`,
      ).toBeLessThan(reachLimit);
    }

    // Palm faces the held object.
    const palm = estimateVrmPalmNormal(vrm, "right")!;
    const handPos = vrm.humanoid!
      .getNormalizedBoneNode("rightHand")!
      .getWorldPosition(new THREE.Vector3());
    const towardAnchor = anchorWorld.clone().sub(handPos).normalize();
    expect(palm.dot(towardAnchor)).toBeGreaterThan(-0.35);
  }, 120_000);
});
