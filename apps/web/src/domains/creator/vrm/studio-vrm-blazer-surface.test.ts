import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { BackSide, DoubleSide, FrontSide, Mesh, MeshBasicMaterial, Raycaster, Scene, SkinnedMesh, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createStudioBg3dGltfLoader } from "../bg3d/studio-bg3d-gltf-loader";
import {
  addCharacterSurfaceInkStroke,
  createEmptyCharacterSurfaceInkDocument,
} from "../character-platform/surface-ink/character-surface-ink";
import {
  characterSurfaceAnchorFromIntersection,
  characterSurfaceAnchorPosition,
} from "../character-platform/surface-ink/character-surface-ink-pointer";
import {
  characterSurfaceTopologyRevision,
  characterSurfaceTriangle,
  reconcileCharacterSurfaceInkTopology,
} from "../character-platform/surface-ink/character-surface-ink-three-mesh";
import { characterMeshConnectivitySignature } from "../character-platform/surface-ink/character-surface-ink-transfer";
import { disposeStudioVrmAsset, loadStudioVrmAsset } from "./studio-vrm-asset-runtime";
import { repairStudioVrmBlazerSurface, studioVrmAuthoringIndex } from "./studio-vrm-blazer-surface";
import { studioVrmAuthoringPositionRows } from "./studio-vrm-authoring-positions";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";

import type { BufferGeometry, Object3D, Side } from "three";

beforeEach(() => {
  vi.stubGlobal("self", globalThis);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function uniform(file: string) {
  const bundledUrl = "/vrm/toonstudio-hero-v1/" + file + ".vrm";
  const bytes = readFileSync(join(process.cwd(), "apps/web/public", bundledUrl));
  return { bundledUrl, bytes, contentHash: "sha256:" + createHash("sha256").update(bytes).digest("hex") };
}

function part(root: Object3D, name: string) {
  const mesh = root.getObjectByName(name);
  if (!(mesh instanceof SkinnedMesh)) throw new Error(`${name} 부위가 필요합니다.`);
  return mesh;
}

function jacket(root: Object3D) {
  return part(root, "TS_HeroGar_school-blazer_main");
}

// 변형 전 모델 좌표에서 실제 삼각형을 향해 쏜다. 표정만 반영하고 카메라·스켈레톤은 고정한다.
function frontDepth(mesh: SkinnedMesh, x: number, y: number, side: Side = DoubleSide): number {
  const material = new MeshBasicMaterial({ side });
  try {
    const surface = new Mesh(mesh.geometry, material);
    if (mesh.morphTargetInfluences) surface.morphTargetInfluences = mesh.morphTargetInfluences.slice();
    const hit = new Raycaster(new Vector3(x, y, 1), new Vector3(0, 0, -1)).intersectObject(surface, false)[0];
    if (!hit) throw new Error(`${mesh.name}의 표면을 찾을 수 없습니다.`);
    return hit.point.z;
  } finally {
    material.dispose();
  }
}

function parse(loader: GLTFLoader, bytes: Uint8Array) {
  loader.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
  return loader.parseAsync(Uint8Array.from(bytes).buffer, "");
}

async function loadStage(file: string, verified = false) {
  const { bytes, bundledUrl, contentHash } = uniform(file);
  const loader = await createStudioBg3dGltfLoader(verified ? { verifiedSha256: contentHash } : {});
  const { scene: root } = await parse(loader, bytes);
  root.updateMatrixWorld(true);
  return { root, mesh: jacket(root), bundledUrl, contentHash };
}

// 닫힌 몸판의 부호 있는 부피를 확인해 삼각형과 외곽선의 안팎이 실제로 바뀌었는지 검증한다.
function signedVolume(geometry: BufferGeometry) {
  const position = geometry.getAttribute("position");
  const index = geometry.index;
  if (!index) throw new Error("삼각형 순서가 필요합니다.");
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  let volume = 0;
  for (let corner = 0; corner < 2444 * 3; corner += 3) {
    a.fromBufferAttribute(position, index.getX(corner));
    b.fromBufferAttribute(position, index.getX(corner + 1));
    c.fromBufferAttribute(position, index.getX(corner + 2));
    volume += a.dot(b.cross(c)) / 6;
  }
  return volume;
}

it.each([
  { file: "academy-male", bodyVertices: 1520 },
  { file: "academy-female", bodyVertices: 1525 },
  { file: "academy-female-blazer", bodyVertices: 1525 },
])("$file 몸판만 바꾸며 원본 메시와 스키닝·외곽선·소매를 보존한다", async ({ file, bodyVertices }) => {
  const { root, mesh, bundledUrl, contentHash } = await loadStage(file);
  const { geometry: original, material, skeleton } = mesh;
  const sourceIndex = original.index;
  if (!sourceIndex || !Array.isArray(material)) throw new Error("외곽선이 있는 교복이 필요합니다.");
  const before = signedVolume(original);
  expect(before).toBeLessThan(-0.0014);
  expect(repairStudioVrmBlazerSurface(root, { bundledUrl })).toBe(true);
  const fixed = mesh.geometry;
  const index = fixed.index;
  if (!index) throw new Error("보정 후에도 삼각형 순서가 필요합니다.");
  expect(fixed).not.toBe(original);
  expect(signedVolume(original)).toBe(before);
  expect(signedVolume(fixed)).toBeCloseTo(-before, 10);
  expect(mesh.material).toBe(material);
  expect(material.map(item => item.side)).toEqual([FrontSide, BackSide]);
  expect(mesh.skeleton).toBe(skeleton);
  expect(fixed.groups).toEqual(original.groups);
  expect(index.count).toBe(sourceIndex.count);
  expect(index.array.subarray(2444 * 3)).toEqual(sourceIndex.array.subarray(2444 * 3));
  for (const key of ["position", "uv", "skinIndex", "skinWeight"]) {
    expect(fixed.getAttribute(key).array).toEqual(original.getAttribute(key).array);
  }
  const normals = original.getAttribute("normal").array;
  expect(fixed.getAttribute("normal").array.every((value: number, i: number) =>
    value === (i < bodyVertices * 3 ? -normals[i] : normals[i]))).toBe(true);
  expect(repairStudioVrmBlazerSurface(root, { contentHash })).toBe(false);
  expect(mesh.geometry).toBe(fixed);
});

it("원본 파일의 SHA가 확인된 장면은 소유권 수집 전 보정한 메시를 사용한다", async () => {
  const { mesh, root } = await loadStage("academy-male", true);
  expect(signedVolume(mesh.geometry)).toBeGreaterThan(0.0014);
  expect(studioVrmAuthoringIndex(mesh.geometry)).not.toBe(mesh.geometry.index);
  const head = part(root, "TS_Head");
  const trim = part(root, "TS_HeroGar_school-blazer_trim");
  for (const sign of [-1, 1]) {
    const eye = part(root, sign > 0 ? "TS_Eye_L" : "TS_Eye_R");
    const iris = frontDepth(eye, sign * 0.027, 1.4345);
    expect(frontDepth(head, sign * 0.027, 1.4345)).toBeLessThan(iris - 0.001);
    const outer = frontDepth(mesh, sign * 0.095, 1.272, FrontSide);
    const lining = frontDepth(mesh, sign * 0.095, 1.272, BackSide);
    expect(outer).toBeGreaterThan(lining);
    expect(frontDepth(trim, sign * 0.0543, 1.2605)).toBeLessThan(frontDepth(mesh, sign * 0.0543, 1.2605));
  }
});

it("지후의 양쪽 눈을 따로 감고 다시 떠도 안쪽 홍채와 눈꺼풀의 앞뒤가 맞는다", async () => {
  const { bytes, bundledUrl } = uniform("academy-male");
  vi.stubGlobal("fetch", undefined);
  vi.spyOn(GLTFLoader.prototype, "loadAsync").mockImplementation(async function (this: GLTFLoader) {
    return parse(this, bytes);
  });
  const vrm = await loadStudioVrmAsset(bundledUrl);
  try {
    const head = part(vrm.scene, "TS_Head");
    const manager = vrm.expressionManager;
    if (!manager) throw new Error("양쪽 눈을 제어할 표정이 필요합니다.");
    for (const [channel, sign] of [["blinkLeft", 1], ["blinkRight", -1]] as const) {
      const eye = part(vrm.scene, sign > 0 ? "TS_Eye_L" : "TS_Eye_R");
      const iris = frontDepth(eye, sign * 0.027, 1.4345);
      const open = frontDepth(head, sign * 0.027, 1.4345);
      expect(open).toBeLessThan(iris);
      manager.setValue(channel, 1);
      manager.update();
      expect(frontDepth(head, sign * 0.027, 1.4345)).toBeGreaterThan(iris);
      manager.setValue(channel, 0);
      manager.update();
      expect(frontDepth(head, sign * 0.027, 1.4345)).toBeCloseTo(open, 7);
    }
  } finally { disposeStudioVrmAsset(vrm); }
});

it("정밀 보정은 바뀐 좌표만 보관하고 이전 펜선 지문과 본·표정·채색 속성을 유지한다", async () => {
  const { root, mesh, contentHash } = await loadStage("academy-male");
  const head = part(root, "TS_Head");
  const trim = part(root, "TS_HeroGar_school-blazer_trim");
  const parts = [head, mesh, trim];
  const before = parts.map(item => ({
    revision: characterSurfaceTopologyRevision("jihu", item),
    channels: JSON.stringify([item.userData, item.geometry.userData]),
    material: item.material, skeleton: item.skeleton,
    uv: item.geometry.attributes.uv, joints: item.geometry.attributes.skinIndex, weights: item.geometry.attributes.skinWeight,
  }));
  const morphs = head.geometry.morphAttributes.position;
  const sleeve = mesh.geometry.attributes.position.array.slice(1520 * 3);
  expect(frontDepth(head, 0.027, 1.4345)).toBeGreaterThan(frontDepth(part(root, "TS_Eye_L"), 0.027, 1.4345));
  prepareStudioVrmPortraitSurface(root, { contentHash });
  prepareStudioVrmPortraitSurface(root, { contentHash });
  expect(head.geometry.morphAttributes.position).toBe(morphs);
  expect(mesh.geometry.attributes.position.array.slice(1520 * 3)).toEqual(sleeve);
  for (const [i, item] of parts.entries()) {
    const saved = before[i];
    const rows = studioVrmAuthoringPositionRows(item.geometry);
    if (!rows?.length) throw new Error("원본 정점이 필요합니다.");
    const position = item.geometry.attributes.position;
    expect(rows.length / 4).toBeLessThan(position.count / 10);
    expect(JSON.stringify([item.userData, item.geometry.userData])).toBe(saved.channels);
    expect(item.material).toBe(saved.material);
    expect(item.skeleton).toBe(saved.skeleton);
    expect(item.geometry.attributes.uv.array).toEqual(saved.uv.array);
    expect(item.geometry.attributes.skinIndex.array).toEqual(saved.joints.array);
    expect(item.geometry.attributes.skinWeight.array).toEqual(saved.weights.array);
    expect(characterSurfaceTopologyRevision("jihu", item)).toBe(saved.revision);
    position.setX(rows[0], position.getX(rows[0]) + 0.001);
    position.needsUpdate = true;
    expect(studioVrmAuthoringPositionRows(item.geometry)).toBeUndefined();
    expect(characterSurfaceTopologyRevision("jihu", item)).not.toBe(saved.revision);
  }
});

it("변경된 얼굴이나 다른 메시가 공유한 위치 버퍼에는 정밀 보정을 적용하지 않는다", async () => {
  const { root, mesh, contentHash } = await loadStage("academy-male");
  const head = part(root, "TS_Head");
  const position = head.geometry.attributes.position;
  position.setZ(0, position.getZ(0) + 0.001);
  prepareStudioVrmPortraitSurface(root, { contentHash });
  expect(studioVrmAuthoringPositionRows(head.geometry)).toBeUndefined();
  expect(studioVrmAuthoringPositionRows(mesh.geometry)).toBeUndefined();
  const second = await loadStage("academy-male");
  const copy = part(second.root, "TS_Head");
  second.root.add(new Mesh(copy.geometry, copy.material));
  prepareStudioVrmPortraitSurface(second.root, { contentHash });
  expect(studioVrmAuthoringPositionRows(copy.geometry)).toBeUndefined();
  expect(studioVrmAuthoringPositionRows(second.mesh.geometry)).toBeUndefined();
});

it("작업실의 VRM 로더도 같은 기하 보정을 적용한다", async () => {
  const { bytes, bundledUrl } = uniform("academy-female");
  vi.stubGlobal("fetch", undefined);
  vi.spyOn(GLTFLoader.prototype, "loadAsync").mockImplementation(async function (this: GLTFLoader) {
    return parse(this, bytes);
  });
  const vrm = await loadStudioVrmAsset(bundledUrl);
  try {
    expect(signedVolume(jacket(vrm.scene).geometry)).toBeGreaterThan(0.0014);
  } finally {
    disposeStudioVrmAsset(vrm);
  }
});

it("외부 파일·다른 파일의 해시·같은 이름과 정점 수의 변경된 원본에는 손대지 않는다", async () => {
  const { root, mesh, bundledUrl, contentHash } = await loadStage("academy-male");
  const original = mesh.geometry;
  expect(repairStudioVrmBlazerSurface(root, { bundledUrl: "blob:my-character" })).toBe(false);
  expect(repairStudioVrmBlazerSurface(root, { bundledUrl: "https://example.org" + bundledUrl })).toBe(false);
  expect(repairStudioVrmBlazerSurface(root, { contentHash: uniform("academy-female").contentHash })).toBe(false);
  const position = original.getAttribute("position");
  position.setX(0, position.getX(0) + 0.001);
  expect(repairStudioVrmBlazerSurface(root, { bundledUrl })).toBe(false);
  expect(repairStudioVrmBlazerSurface(root, { contentHash })).toBe(false);
  expect(mesh.geometry).toBe(original);
  expect(studioVrmAuthoringIndex(original)).toBe(original.index);
});

it("기존 표면 펜선과 다시 찍은 점은 같은 원고 좌표를 쓰고 실제 인덱스 변경은 감지한다", async () => {
  const { root, mesh, bundledUrl } = await loadStage("academy-male");
  const scene = new Scene();
  scene.add(root);
  scene.updateMatrixWorld(true);
  const index = mesh.geometry.index;
  if (!index) throw new Error("원래 삼각형이 필요합니다.");
  const faceIndex = 681;
  const point = new Vector3();
  [0.2, 0.3, 0.5].forEach((weight, corner) => {
    const vertex = mesh.getVertexPosition(index.getX(faceIndex * 3 + corner), new Vector3());
    point.addScaledVector(vertex, weight);
  });
  const hit = { distance: 1, point: mesh.localToWorld(point), object: mesh, faceIndex };
  const anchor = characterSurfaceAnchorFromIntersection(hit, "jihu", 0.6);
  if (!anchor) throw new Error("몸판 위의 펜선이 필요합니다.");
  const document = addCharacterSurfaceInkStroke(createEmptyCharacterSurfaceInkDocument(), "default", {
    strokeId: "ink", meshAssetId: anchor.meshAssetId, topologyRevision: anchor.topologyRevision,
    anchors: [anchor, { ...anchor, barycentric: [0, 1, 0] }],
    style: {
      color: "#111111", widthMode: "surface", baseWidth: 0.02, opacity: 1, taperStart: 0, taperEnd: 0,
      pressureWidth: 0, pressureOpacity: 0, smoothing: 0, surfaceOffset: 0.001, cap: "round", join: "round", frontFacesOnly: true,
    },
    status: "valid",
  });
  const signature = characterMeshConnectivitySignature(mesh);
  const position = characterSurfaceAnchorPosition(anchor, scene);
  const triangle = characterSurfaceTriangle(mesh, faceIndex);
  expect(position).not.toBeNull();
  expect(repairStudioVrmBlazerSurface(root, { bundledUrl })).toBe(true);
  // 다른 인스턴스가 공유하던 원본의 순서를 다시 편집해도 이 장면에는 영향이 없다.
  index.setX(0, index.getX(1));
  index.needsUpdate = true;
  expect(characterMeshConnectivitySignature(mesh)).toBe(signature);
  expect(characterSurfaceTriangle(mesh, faceIndex)?.positions).toEqual(triangle?.positions);
  expect(characterSurfaceAnchorPosition(anchor, scene)).toEqual(position);
  expect(characterSurfaceAnchorFromIntersection(hit, "jihu", 0.6)).toEqual(anchor);
  expect(reconcileCharacterSurfaceInkTopology(document, "jihu", scene)).toBe(document);
  const edited = mesh.geometry.index;
  if (!edited) throw new Error("보정된 삼각형이 필요합니다.");
  edited.setX(0, edited.getX(1));
  edited.needsUpdate = true;
  expect(studioVrmAuthoringIndex(mesh.geometry)).toBe(edited);
  expect(characterSurfaceTopologyRevision("jihu", mesh)).not.toBe(anchor.topologyRevision);
});
