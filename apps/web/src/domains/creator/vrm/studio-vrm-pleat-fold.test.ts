import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { Box3, Color, FileLoader, Matrix4, Ray, SkinnedMesh, Texture, Vector3, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController, isStudioBg3dThreeTwoBoneIkChainSupported,
} from "../bg3d/studio-background-3d-rig";
import { createStudioBg3dGltfLoader } from "../bg3d/studio-bg3d-gltf-loader";
import { characterSurfaceTopologyRevision } from "../character-platform/surface-ink/character-surface-ink-three-mesh";
import { disposeStudioVrmAsset, loadStudioVrmAsset } from "./studio-vrm-asset-runtime";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { prepareStudioVrmPleatFold } from "./studio-vrm-pleat-fold";
import { mirrorStudioVrmPoseBones } from "./studio-vrm-pose-editing";
import { findPoseById } from "./studio-vrm-poser-helpers";
import { applyPoseToVrm } from "./studio-vrm-poser-utils";
import { fitStudioVrmPresetToBody, retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";

const uniforms = ["Sendagaya_Shino.vrm", "Sendagaya_Shibu.vrm"];
beforeEach(() => { vi.stubGlobal("self", globalThis); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function cloth(root: Object3D) {
  const skirt = root.getObjectByName("Bodybaked_6");
  const body = root.getObjectByName("Bodybaked");
  if (!(skirt instanceof SkinnedMesh) || !(body instanceof SkinnedMesh)) throw new Error("교복 주름과 몸판 누락");
  return { skirt, body };
}

function panels(mesh: SkinnedMesh, thighs = false) {
  const { index, attributes: { position } } = mesh.geometry;
  if (!index) throw new Error("원본 삼각형이 필요합니다.");
  const points = new Map<number, Vector3>();
  function point(i: number) {
    const cached = points.get(i);
    if (cached) return cached;
    const p = mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld);
    points.set(i, p);
    return p;
  }
  const result = [];
  for (let i = 0; i < index.count; i += 3) {
    const face = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    // 가슴·척추에 고정된 셔츠 안쪽 봉제선은 허벅지를 덮는 천에 포함되지 않는다.
    if (!thighs && face.every(j => position.getY(j) >= 1)) continue;
    if (thighs && (face.every(j => position.getY(j) >= 1.032) || face.every(j => position.getY(j) <= 0.55)
      || face.some(j => Math.abs(position.getX(j)) >= 0.187))) continue;
    const vertices = face.map(point);
    result.push({ vertices, bounds: new Box3().setFromPoints(vertices) });
  }
  return result;
}

// 스킨 가중치 계산과 독립적으로 실제 자세에서 양쪽의 삼각형 변을 검사한다.
function crossings(root: Object3D) {
  root.updateMatrixWorld(true);
  const { skirt, body } = cloth(root);
  const legs = panels(body, true);
  const ray = new Ray(), hit = new Vector3();
  function pierces(a: Vector3[], b: Vector3[]) {
    for (let k = 0; k < 3; k++) {
      ray.origin.copy(a[k]);
      const length = ray.direction.subVectors(a[(k + 1) % 3], a[k]).length();
      if (length < 1e-6) continue;
      ray.direction.normalize();
      if (ray.intersectTriangle(b[0], b[1], b[2], false, hit) && hit.distanceTo(ray.origin) < length - 1e-6) return true;
    }
    return false;
  }
  let count = 0;
  for (const panel of panels(skirt)) {
    for (const leg of legs) {
      if (leg.bounds.intersectsBox(panel.bounds)
        && (pierces(leg.vertices, panel.vertices) || pierces(panel.vertices, leg.vertices))) count++;
    }
  }
  return count;
}

function pose(vrm: VRM, id: string, mirrored = false) {
  const preset = findPoseById(id);
  if (!preset) throw new Error(id);
  const authored = mirrored ? mirrorStudioVrmPoseBones(preset.bones, "all") : preset.bones;
  const bones = fitStudioVrmPresetToBody(vrm, preset, { bones: retargetStudioVrmPresetPose(vrm, authored) }, { mirrored });
  applyPoseToVrm(vrm, bones, 0);
  vrm.update(0);
  vrm.scene.updateMatrixWorld(true);
}

it.each(uniforms)("%s 앉기·달리기·점프에서 허벅지가 주름을 관통하지 않고, 반전과 원위치를 반복해도 접힘이 남지 않는다", async file => {
  const vrm = await loadBundledCharacter(file);
  try {
    VRMUtils.combineSkeletons(vrm.scene);
    const { skirt, body } = cloth(vrm.scene);
    const keep = body.geometry.attributes.skinWeight;
    const original = skirt.geometry.attributes.skinWeight;
    const topology = characterSurfaceTopologyRevision("bottom", skirt);
    const joints = [...(vrm.springBoneManager?.joints ?? [])];
    pose(vrm, "sit");
    expect(crossings(vrm.scene)).toBeGreaterThan(30);
    function neutral() {
      applyPoseToVrm(vrm, {}, 0);
      vrm.update(0);
      vrm.scene.updateMatrixWorld(true);
      vrm.springBoneManager?.reset();
      vrm.scene.updateMatrixWorld(true);
    }
    neutral();
    const before = panels(skirt).flatMap(p => p.vertices);
    const source = { bundledUrl: "/vrm/" + file };
    const highlight = sheen(skirt);

    prepareStudioVrmPleatFold(vrm.scene, source, vrm.springBoneManager);
    const weights = skirt.geometry.attributes.skinWeight;
    expect(weights).not.toBe(original);
    expect(highlight.r).toBeGreaterThan(0);
    expect(sheen(skirt).r).toBeCloseTo(highlight.r * 0.025);
    const upper = skirt.geometry.attributes.position;
    for (const i of new Set(skirt.geometry.index?.array)) {
      if (upper.getY(i) < 1) continue;
      for (let k = 0; k < 4; k++) expect(weights.getComponent(i, k)).toBe(original.getComponent(i, k));
    }
    expect(body.geometry.attributes.skinWeight).toBe(keep);
    expect(characterSurfaceTopologyRevision("bottom", skirt)).toBe(topology);
    expect([...(vrm.springBoneManager?.joints ?? [])].every((j, i) => j === joints[i])).toBe(true);
    expect(vrm.springBoneManager?.joints.size).toBe(joints.length);
    expect(joints.length).toBeGreaterThan(0);
    for (const i of new Set(skirt.geometry.index?.array)) {
      const sum = weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i);
      expect(sum).toBeCloseTo(1, 5);
    }
    for (const id of ["sit", "xp_chair_sit", "run", "run2", "jump", "xp_kneel"]) {
      for (const mirrored of [false, true]) {
        pose(vrm, id, mirrored);
        expect(crossings(vrm.scene), id + (mirrored ? " 좌우 반전" : "")).toBe(0);
      }
    }
    pose(vrm, "xp_chair_sit");
    vrm.springBoneManager?.reset();
    for (let frame = 0; frame < 24; frame++) {
      vrm.update(1 / 60);
      vrm.scene.updateMatrixWorld(true);
    }
    expect(crossings(vrm.scene)).toBe(0);
    neutral();
    const restored = panels(skirt).flatMap(p => p.vertices);
    expect(Math.max(...restored.map((p, i) => before[i].distanceTo(p)))).toBeLessThan(0.0001);
    prepareStudioVrmPleatFold(vrm.scene, source, vrm.springBoneManager);
    expect(skirt.geometry.attributes.skinWeight).toBe(weights);
  } finally { disposeStudioVrmAsset(vrm); }
});

function sample(file: string) {
  const data = readFileSync(join(process.cwd(), "apps/web/public/vrm", file));
  return {
    bytes: Uint8Array.from(data).buffer,
    contentHash: "sha256:" + createHash("sha256").update(data).digest("hex"),
  };
}

function withoutMaps(loader: GLTFLoader) {
  return loader.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
}

function sheen(skirt: SkinnedMesh) {
  const material = [skirt.material].flat()[0];
  if (!("matcapFactor" in material) || !(material.matcapFactor instanceof Color)) throw new Error("반사광 없음");
  return material.matcapFactor.clone();
}

it.each(uniforms)("%s 인증된 장면을 두 번 복제해도 원본의 관절 번호와 각 인물의 접힘이 독립적이다", async file => {
  const { bytes, contentHash } = sample(file);
  const plain = (await withoutMaps(await createStudioBg3dGltfLoader()).parseAsync(bytes, "")).scene;
  const root = (await withoutMaps(await createStudioBg3dGltfLoader({ verifiedSha256: contentHash })).parseAsync(bytes, "")).scene;
  const initial = collectStudioBg3dThreeJoints(plain);
  expect(collectStudioBg3dThreeJoints(root)).toEqual(initial);
  expect(cloth(root).skirt.material).toHaveProperty("type", [cloth(plain).skirt.material].flat()[0].type);
  const first = clone(root), second = clone(first);
  const rig = createStudioBg3dThreePoseController(first);
  const kick = createStudioBg3dThreePoseController(second);
  const thigh = initial.find(j => j.name === "J_Bip_L_UpperLeg");
  const front = initial.find(j => j.name === "J_Sec_L_SkirtFront" && j.parentKey === thigh?.key);
  const hips = initial.find(j => j.key === thigh?.parentKey);
  const opposite = initial.find(j => j.name === "J_Bip_R_UpperLeg");
  if (!thigh || !opposite || !front || !hips) throw new Error("원본의 관절 연결 누락");
  expect(isStudioBg3dThreeTwoBoneIkChainSupported({
    root: first, instanceWorldMatrix: new Matrix4(),
    upperJointKey: hips.key, middleJointKey: thigh.key, endJointKey: front.key,
  })).toBe(true);
  const origin = (scene: Object3D) => scene.getObjectByName(front.name)!.getWorldPosition(new Vector3());
  const rest = origin(root);
  const lifted = (jointKey: string) => ({
    jointKey, rotationOffset: [Math.sin(0.65), 0, 0, Math.cos(0.65)] as const,
  });
  rig.applyFromRestPose({ enabled: true, weight: 1, joints: [lifted(thigh.key), lifted(opposite.key)] });
  expect(crossings(first)).toBe(0);
  const seated = origin(first);
  expect(seated.distanceTo(rest)).toBeGreaterThan(0.04);
  kick.applyFromRestPose({ enabled: true, weight: 1, joints: [lifted(opposite.key)] });
  expect(origin(first).distanceTo(seated)).toBeLessThan(1e-6);
  expect(origin(second).distanceTo(rest)).toBeLessThan(1e-6);
  expect(origin(root).distanceTo(rest)).toBeLessThan(1e-6);
  rig.applyFromRestPose(undefined);
  expect(origin(first).distanceTo(rest)).toBeLessThan(1e-6);
});

it("작업실의 내장 파일과 첨부 파일을 같은 자세로 불러온다", async () => {
  const { bytes } = sample(uniforms[0]);
  vi.stubGlobal("fetch", undefined);
  const parse = GLTFLoader.prototype.parseAsync;
  vi.spyOn(GLTFLoader.prototype, "parseAsync").mockImplementation(function (this: GLTFLoader, input, path) {
    return parse.call(withoutMaps(this), input, path);
  });
  vi.spyOn(GLTFLoader.prototype, "loadAsync").mockImplementation(function (this: GLTFLoader) {
    return this.parseAsync(bytes.slice(0), "");
  });
  vi.spyOn(FileLoader.prototype, "loadAsync").mockResolvedValue(bytes.slice(0));
  for (const url of ["/vrm/" + uniforms[0], "blob:pleats"]) {
    const vrm = await loadStudioVrmAsset(url);
    try {
      pose(vrm, "xp_chair_sit");
      expect(crossings(vrm.scene)).toBe(0);
    } finally { disposeStudioVrmAsset(vrm); }
  }
});

it("외부 모델, 같은 이름으로 덮어쓴 형상, 다른 뼈대는 건드리지 않는다", async () => {
  const { bytes } = sample(uniforms[0]);
  const { scene } = await withoutMaps(new GLTFLoader()).parseAsync(bytes, "");
  const { skirt } = cloth(scene);
  const front = scene.getObjectByName("J_Sec_L_SkirtFront")!;
  const { skinWeight, position } = skirt.geometry.attributes;
  const source = { bundledUrl: "/vrm/" + uniforms[0] };
  const parent = front.parent;
  prepareStudioVrmPleatFold(scene, { bundledUrl: "https://example.org" + source.bundledUrl });
  prepareStudioVrmPleatFold(scene, { contentHash: "sha256:" + "0".repeat(64) });
  const saved = position.getX(0);
  position.setX(0, saved + 0.001);
  prepareStudioVrmPleatFold(scene, source);
  position.setX(0, saved);
  skirt.skeleton.bones.reverse();
  prepareStudioVrmPleatFold(scene, source);
  expect(skirt.geometry.attributes.skinWeight).toBe(skinWeight);
  expect(front.parent).toBe(parent);
});
