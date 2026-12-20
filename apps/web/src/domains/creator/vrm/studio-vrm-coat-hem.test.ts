import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { FileLoader, Mesh, SkinnedMesh, Texture, Vector3, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createStudioBg3dThreePoseController } from "../bg3d/studio-background-3d-rig";
import { createStudioBg3dGltfLoader } from "../bg3d/studio-bg3d-gltf-loader";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "../bg3d/studio-stage-pose-presets";
import { characterSurfaceTopologyRevision } from "../character-platform/surface-ink/character-surface-ink-three-mesh";
import { disposeStudioVrmAsset, loadStudioVrmAsset } from "./studio-vrm-asset-runtime";
import { prepareStudioVrmCoatHem } from "./studio-vrm-coat-hem";

const bundledUrl = "/vrm/toonstudio-hero-v1/rofan-duke.vrm";
const bytes = readFileSync(join(process.cwd(), "apps/web/public", bundledUrl));
const contentHash = "sha256:" + createHash("sha256").update(bytes).digest("hex");

beforeEach(() => { vi.stubGlobal("self", globalThis); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function withTextures(loader: GLTFLoader) {
  return loader.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
}

function load(loader = new GLTFLoader()) {
  return withTextures(loader).parseAsync(Uint8Array.from(bytes).buffer, "");
}

function coat(root: Object3D) {
  const trim = root.getObjectByName("TS_HeroGar_imperial-uniform-coat_trim");
  const main = root.getObjectByName("TS_HeroGar_imperial-uniform-coat_main");
  if (!(trim instanceof SkinnedMesh) || !(main instanceof SkinnedMesh)) throw new Error("카시안의 제복이 필요합니다.");
  return { trim, main };
}

function point(mesh: SkinnedMesh, index: number) {
  return mesh.getVertexPosition(index, new Vector3()).applyMatrix4(mesh.matrixWorld);
}

// 보정 함수의 단면 표와 별개로, 원래 위치에서 가장 가까운 겉감 정점을 찾는다.
// 뒤트임 사이에는 원단이 없어서 양 끝의 중점을 기준으로 따로 검사한다.
function anchors({ trim, main }: ReturnType<typeof coat>) {
  const a = trim.geometry.getAttribute("position"), b = main.geometry.getAttribute("position");
  const outer: number[] = [];
  for (const [start, end] of [[880, 1044], [1260, 1284], [1612, 1764]] as const) {
    for (let j = start; j < end; j++) outer.push(j);
  }
  const pairs: [number, number][] = [];
  const p = new Vector3(), q = new Vector3();
  for (let i = 0; i < 870; i++) {
    if (a.getY(i) > 1) continue;
    p.fromBufferAttribute(a, i);
    const nearest = outer.find(j => p.distanceToSquared(q.fromBufferAttribute(b, j)) < 0.003 ** 2);
    if (nearest !== undefined) pairs.push([i, nearest]);
  }
  expect(pairs).toHaveLength(628);
  return pairs;
}

function pose(root: Object3D, id: string) {
  const rig = createStudioBg3dThreePoseController(root);
  const preset = STUDIO_STAGE_ACTING_POSE_PRESETS.find(p => p.id === id);
  if (id === "rest") rig.applyFromRestPose(undefined);
  else {
    if (!preset) throw new Error("실제 연기 포즈가 필요합니다.");
    const canonical = rig.joints.filter(j => j.key === j.canonicalKey);
    const joints = buildStagePoseJointOverrides(canonical, preset).map(({ jointKey, rotation }) =>
      ({ jointKey, rotationOffset: rotation }));
    rig.applyFromRestPose({ enabled: true, weight: 1, joints });
  }
  root.updateMatrixWorld(true);
}

it("원고 복제본에서 T 자세·서기·착석·보행·대화로 바꿔도 양쪽 앞섶과 밑단이 옷감을 따라간다", async () => {
  const { scene: raw } = await load();
  const before = coat(raw);
  const pairs = anchors(before);
  pose(raw, "chair-seated");
  expect(point(before.trim, 637).distanceTo(point(before.main, 1269))).toBeGreaterThan(0.55);

  const { scene } = await load(await createStudioBg3dGltfLoader({ verifiedSha256: contentHash }));
  for (const id of ["rest", ...STUDIO_STAGE_ACTING_POSE_PRESETS.map(p => p.id)]) {
    const instance = clone(scene);
    expect(coat(instance).trim.geometry).toBe(coat(scene).trim.geometry);
    expect(coat(instance).trim.skeleton.bones[0]).not.toBe(coat(scene).trim.skeleton.bones[0]);
    pose(instance, id);
    const { trim, main } = coat(instance);
    const gap = Math.max(...pairs.map(([i, j]) => point(trim, i).distanceTo(point(main, j))));
    expect(gap, id).toBeLessThan(0.00221);
    for (const [start, left, right] of [[574, 903, 1260], [718, 1281, 1612]] as const) {
      const center = point(main, left).lerp(point(main, right), 0.5);
      const distances = Array.from({ length: 12 }, (_, k) => point(trim, start + k).distanceTo(center));
      expect(Math.max(...distances), id).toBeLessThan(0.008);
    }
    const floor = Math.min(...Array.from({ length: 3258 }, (_, i) => point(main, i).y));
    const lowest = Math.min(...Array.from({ length: 870 }, (_, i) => point(trim, i).y));
    expect(lowest, id).toBeGreaterThan(floor - 0.003);
  }
});

it("작업실에서 직접 열거나 원고 첨부 파일로 다시 열어도 통합된 뼈대를 따라 앉는다", async () => {
  vi.stubGlobal("fetch", undefined);
  const parse = GLTFLoader.prototype.parseAsync;
  vi.spyOn(GLTFLoader.prototype, "parseAsync").mockImplementation(function (this: GLTFLoader, input, base) {
    return parse.call(withTextures(this), input, base);
  });
  vi.spyOn(GLTFLoader.prototype, "loadAsync").mockImplementation(function (this: GLTFLoader) {
    return this.parseAsync(Uint8Array.from(bytes).buffer, "");
  });
  vi.spyOn(FileLoader.prototype, "loadAsync").mockResolvedValue(Uint8Array.from(bytes).buffer);
  for (const url of [bundledUrl, "blob:coat"]) {
    const vrm = await loadStudioVrmAsset(url);
    try {
      const { main, trim } = coat(vrm.scene);
      const before = point(main, 1269);
      pose(vrm.scene, "chair-seated");
      expect(point(main, 1269).distanceTo(before)).toBeGreaterThan(0.5);
      expect(point(trim, 637).distanceTo(point(main, 1269))).toBeLessThan(0.00221);
    } finally { disposeStudioVrmAsset(vrm); }
  }
});

it("원래 형상·펜선과 공유 복제본을 두고, 장식의 허리 아래 652개 정점만 한 번 다시 묶는다", async () => {
  const { scene } = await load();
  const { trim, main } = coat(scene);
  const original = trim.geometry;
  const other = new Mesh(original, trim.material);
  scene.add(other);
  const index = original.attributes.skinIndex.array.slice();
  const weight = original.attributes.skinWeight.array.slice();
  const shell = main.geometry.clone();
  const topology = characterSurfaceTopologyRevision("coat", trim);
  prepareStudioVrmCoatHem(scene, { contentHash });
  const fixed = trim.geometry;
  expect(fixed).not.toBe(original);
  expect(other.geometry).toBe(original);
  expect(original.attributes.skinIndex.array).toEqual(index);
  expect(original.attributes.skinWeight.array).toEqual(weight);
  expect(characterSurfaceTopologyRevision("coat", trim)).toBe(topology);
  expect(fixed.index?.array).toEqual(original.index?.array);
  for (const key of ["position", "normal", "uv", "skinIndex", "skinWeight"]) {
    expect(main.geometry.attributes[key].array).toEqual(shell.attributes[key].array);
    if (!key.startsWith("skin")) expect(fixed.attributes[key].array).toEqual(original.attributes[key].array);
  }
  const changed: number[] = [];
  for (let i = 0; i < fixed.attributes.position.count; i++) {
    const offset = 4 * i;
    if ([0, 1, 2, 3].some(k => fixed.attributes.skinIndex.array[offset + k] !== index[offset + k]
      || fixed.attributes.skinWeight.array[offset + k] !== weight[offset + k])) changed.push(i);
  }
  expect(changed).toHaveLength(652);
  expect(changed.every(i => i < 870 && fixed.attributes.position.getY(i) < 1)).toBe(true);
  prepareStudioVrmCoatHem(scene, { bundledUrl });
  expect(trim.geometry).toBe(fixed);
});

it("외부 파일·다른 해시·변경된 위치나 가중치·다른 본 순서는 보정하지 않는다", async () => {
  const { scene } = await load();
  const { trim, main } = coat(scene);
  const original = trim.geometry;
  prepareStudioVrmCoatHem(scene, { bundledUrl: "https://example.org" + bundledUrl });
  prepareStudioVrmCoatHem(scene, { contentHash: "sha256:" + "0".repeat(64) });
  expect(trim.geometry).toBe(original);
  for (const mesh of [main, trim]) {
    for (const name of ["position", "skinIndex", "skinWeight"]) {
      const a = mesh.geometry.getAttribute(name);
      const x = a.getX(637);
      a.setX(637, x + 1);
      prepareStudioVrmCoatHem(scene, { contentHash });
      expect(trim.geometry).toBe(original);
      a.setX(637, x);
    }
  }
  const bone = trim.skeleton.bones[0];
  if (!bone) throw new Error("골반 본이 누락됐습니다.");
  bone.name = "other";
  prepareStudioVrmCoatHem(scene, { contentHash });
  expect(trim.geometry).toBe(original);
});
