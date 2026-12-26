import { readFileSync } from "node:fs";
import { join } from "node:path";

import { VRM, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { Mesh, SkinnedMesh, Texture, Vector3, type BufferGeometry, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createStudioBg3dGltfLoader } from "../bg3d/studio-bg3d-gltf-loader";
import { characterSurfaceTopologyRevision } from "../character-platform/surface-ink/character-surface-ink-three-mesh";
import { studioVrmAuthoringPositionRows } from "./studio-vrm-authoring-positions";
import { prepareStudioVrmHandContour } from "./studio-vrm-hand-contour";
import { createStudioVrmHandPose } from "./studio-vrm-hand-poses";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";
import { buildStudioVrmSpawnPose } from "./studio-vrm-poser-helpers";
import { applyFingerRotations, applyPoseToVrm } from "./studio-vrm-poser-utils";
import { identifyStudioVrmAttachment } from "./studio-vrm-portrait-source";

const source = { bundledUrl: "/vrm/sample.vrm" };
const bytes = readFileSync(join(process.cwd(), "apps/web/public", source.bundledUrl));
beforeEach(() => { vi.stubGlobal("self", globalThis); });
afterEach(() => { vi.unstubAllGlobals(); });

function load(loader = new GLTFLoader()) {
  loader.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
  return loader.parseAsync(Uint8Array.from(bytes).buffer, "");
}

function body(root: Object3D) {
  const mesh = root.getObjectByName("Body_1");
  if (!(mesh instanceof SkinnedMesh)) throw new Error("루미의 몸 메시가 없습니다.");
  return mesh;
}

function changed(original: BufferGeometry, corrected: BufferGeometry) {
  const a = original.attributes.position, b = corrected.attributes.position;
  const indices = new Set<number>();
  const from = new Vector3(), to = new Vector3();
  for (let i = 0; i < a.count; i++) {
    const distance = from.fromBufferAttribute(a, i).distanceTo(to.fromBufferAttribute(b, i));
    if (distance === 0) continue;
    expect(distance).toBeLessThan(i >= 4400 ? 0.00107 : 0.00176);
    indices.add(i);
  }
  return indices;
}

it("루미 원고의 양손 32점만 한 번 보정하고 펜선 지문·원본 복제본·표정 모프를 보존한다", async () => {
  const { scene } = await load();
  const skin = body(scene);
  const original = skin.geometry;
  const shared = new Mesh(original, skin.material);
  scene.add(shared);
  const face = scene.getObjectByName("Face_3");
  if (!(face instanceof SkinnedMesh)) throw new Error("얼굴 메시가 없습니다.");
  const expression = face.geometry.morphAttributes.position;
  const revision = characterSurfaceTopologyRevision("lumi", skin);
  const coordinates = original.attributes.position.array.slice();
  const contentHash = await identifyStudioVrmAttachment(Uint8Array.from(bytes).buffer);
  if (!contentHash) throw new Error("원고에 연결한 루미의 해시가 없습니다.");
  prepareStudioVrmHandContour(scene, { contentHash });
  const fixed = skin.geometry;
  expect(shared.geometry).toBe(original);
  expect(original.attributes.position.array).toEqual(coordinates);
  expect(face.geometry.morphAttributes.position).toBe(expression);
  expect(fixed.attributes.position.count).toBe(5307);
  expect(fixed.index?.array).toEqual(original.index?.array);
  expect(fixed.groups).toEqual(original.groups);
  for (const name of ["normal", "uv", "skinIndex", "skinWeight"]) {
    expect(fixed.attributes[name].array).toEqual(original.attributes[name].array);
  }
  expect(changed(original, fixed).size).toBe(32);
  expect(studioVrmAuthoringPositionRows(fixed)).toHaveLength(32 * 4);
  expect(characterSurfaceTopologyRevision("lumi", skin)).toBe(revision);
  prepareStudioVrmHandContour(scene, source);
  expect(skin.geometry).toBe(fixed);
  const linked = await load(await createStudioBg3dGltfLoader({ verifiedSha256: contentHash }));
  expect(body(linked.scene).geometry.attributes.position.array).toEqual(fixed.attributes.position.array);
  fixed.attributes.position.needsUpdate = true;
  expect(characterSurfaceTopologyRevision("lumi", skin)).not.toBe(revision);
});

it("작업실의 양손을 편 자세와 주먹·브이·휴대폰·손잡이 파지에서 살펴도 이음선과 삼각형 방향을 유지한다", async () => {
  const loaded = await load(new GLTFLoader().register(parser => new VRMLoaderPlugin(parser)));
  const vrm = loaded.userData.vrm;
  if (!(vrm instanceof VRM)) throw new Error("루미 VRM이 없습니다.");
  VRMUtils.combineSkeletons(vrm.scene);
  const skin = body(vrm.scene);
  const original = skin.geometry;
  prepareStudioVrmPortraitSurface(vrm.scene, source);
  const fixed = skin.geometry;
  const moved = changed(original, fixed);
  const index = original.index;
  if (!index) throw new Error("피부 메시의 삼각형이 없습니다.");
  const affected: number[][] = [];
  for (let j = 0; j < index.count; j += 3) {
    const triangle = [index.getX(j), index.getX(j + 1), index.getX(j + 2)];
    if (triangle.some(i => moved.has(i))) affected.push(triangle);
  }
  expect(affected).toHaveLength(70);
  const point = (i: number, geometry = fixed) =>
    skin.applyBoneTransform(i, new Vector3().fromBufferAttribute(geometry.attributes.position, i)).applyMatrix4(skin.matrixWorld);
  const area = ([i, j, k]: number[], g: BufferGeometry) => {
    const origin = point(i, g);
    return point(j, g).sub(origin).cross(point(k, g).sub(origin));
  };
  const spawn = buildStudioVrmSpawnPose(vrm, "sample-vrm");
  applyPoseToVrm(vrm, spawn.bones, spawn.yOffset);
  for (const pose of ["rest", "fist", "peace", "phoneGrip", "holding"] as const) {
    applyFingerRotations(vrm, pose === "rest" ? spawn.fingerEdits : {
      ...createStudioVrmHandPose("left", pose), ...createStudioVrmHandPose("right", pose),
    });
    vrm.update(0);
    vrm.scene.updateMatrixWorld(true);
    for (const t of affected) {
      const before = area(t, original), after = area(t, fixed);
      expect(before.angleTo(after), pose).toBeLessThan(Math.PI / 8);
      expect(after.length() / before.length(), pose).toBeGreaterThan(0.7);
      expect(after.length() / before.length(), pose).toBeLessThan(1.3);
    }
    for (const [side, forearm, wrist, hand, pad, edge, nail] of [
      ["left", 220, 217, 2366, 2537, 2538, 4443], ["right", 679, 676, 3523, 3694, 3695, 5036],
    ] as const) {
      const angle = (g: BufferGeometry) => point(wrist, g).sub(point(forearm, g)).angleTo(point(hand, g).sub(point(wrist, g)));
      expect(angle(original)).toBeGreaterThan(Math.PI / 6);
      expect(angle(fixed)).toBeLessThan(Math.PI / 18);
      const thumb = vrm.humanoid.getRawBoneNode(`${side}ThumbDistal`);
      if (!thumb) throw new Error("엄지 끝마디가 없습니다.");
      const axis = point(pad).lerp(point(edge), 0.5).sub(thumb.getWorldPosition(new Vector3())).normalize();
      expect(point(nail, original).sub(point(pad)).dot(axis)).toBeGreaterThan(0);
      expect(point(nail).sub(point(pad)).dot(axis)).toBeLessThan(-0.0005);
    }
    for (const [i, j] of [[217, 2367], [676, 3524], [221, 2371], [680, 3528], [4443, 5242], [5036, 5306]]) {
      expect(point(i).distanceTo(point(j))).toBeLessThan(1e-7);
    }
  }
});

it("루미와 이름만 같은 외부 파일, 다른 모델·해시, 수정한 메시에는 손을 대지 않는다", async () => {
  const { scene } = await load();
  const skin = body(scene);
  const original = skin.geometry;
  for (const other of [{ bundledUrl: "local/sample.vrm" }, { bundledUrl: "/vrm/Vita.vrm" }, { contentHash: "sha256:" + "0".repeat(64) }]) {
    prepareStudioVrmHandContour(scene, other);
    expect(skin.geometry).toBe(original);
  }
  for (const name of ["position", "normal", "uv", "skinIndex", "skinWeight"]) {
    const a = original.attributes[name], x = a.getX(220);
    a.setX(220, x + 1);
    prepareStudioVrmHandContour(scene, source);
    expect(skin.geometry).toBe(original);
    a.setX(220, x);
  }
  skin.skeleton.bones.reverse();
  prepareStudioVrmHandContour(scene, source);
  expect(skin.geometry).toBe(original);
  skin.skeleton.bones.reverse();
  original.morphAttributes.position = [original.attributes.position];
  prepareStudioVrmHandContour(scene, source);
  expect(skin.geometry).toBe(original);
});
