import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Box3, Mesh, Triangle, Vector3, type Material, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { STUDIO_VRM_SUPPORTED_GLTF_CODEC_EXTENSIONS } from "./studio-vrm-gltf-codec-runtime";
import { STUDIO_VRM_PAINTED_PROP_ASSET_REVISIONS } from "./studio-vrm-painted-prop-revisions";
import { studioVrmPropAssetRequestUrl } from "./studio-vrm-prop-asset-runtime";
import { applyStudioVrmPropTint, supportsStudioVrmPropTint } from "./studio-vrm-prop-material";
import { isStudioVrmPropSelectable, studioVrmPropQualityNotice } from "./studio-vrm-prop-quality-policy";
import { BLENDER_PROP_GLTF_URLS, createPropInstance, parseVrmProps, propDefById } from "./studio-vrm-props";

(globalThis as unknown as { self: typeof globalThis }).self = globalThis;

type Vec3 = [number, number, number];
interface PaintedAsset {
  id: string;
  file: string;
  slot: "hand" | "head" | "body";
  bytes: number;
  sha256: string;
  triangles: number;
  texture: { width: number; height: number; mimeType: string };
  bounds: [Vec3, Vec3];
  contactAnchor: { id: string; position: Vec3 };
  proceduralBounds: [Vec3, Vec3];
  source: { service: string; finalTaskId: string; taskIds: { taskId: string }[]; generatedAt: string; sha256: string };
  qa: { verdict: "selectable" | "quarantined"; checkedAt: string; method: string; notes: string } | null;
}
interface GltfJson {
  asset: { extras?: { provenance?: Record<string, unknown> } };
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  meshes: { primitives: { indices?: number; material?: number }[] }[];
  materials: { extras?: Record<string, unknown>; doubleSided?: boolean; pbrMetallicRoughness?: { metallicFactor?: number; baseColorTexture?: unknown } }[];
  accessors: { count: number }[];
  bufferViews: { byteOffset?: number; byteLength: number }[];
  buffers: { uri?: string }[];
  images?: { uri?: string; mimeType?: string; bufferView?: number }[];
  textures?: unknown[];
  samplers?: unknown[];
}

const ROOT = join(process.cwd(), "apps/web/public/assets/3d");
const manifest = JSON.parse(readFileSync(join(ROOT, "painted-prop-manifest.json"), "utf8")) as {
  schema: string;
  rights: { license: string; basis: string; aiGenerated: boolean; notCc0: boolean };
  assets: PaintedAsset[];
};
const REPLACED_IDS = [
  "sword", "staff", "fan", "bouquet", "umbrella", "flute", "wand", "laptop", "shield", "torch", "plate", "gun",
  "crown", "surgicalCap", "faceMask", "flowerCrown", "catEars", "elfEars", "horns", "eyepatch", "earmuffs", "hairpin", "goggles",
  "wings", "backwing", "guitar", "quiver",
];
const BUDGET = { bytes: 512 * 1024, triangles: 12_000, textureSize: 1024 };
// Long/thin axis of the integrated geometry in the prop-local frame (catches a missed or extra rotation).
// 머리핀만 의도적으로 절차형 막대(+X)와 다르다: 머리 옆면 소켓에서 꽃이 바깥(+X)을 보고 집게가 옆머리를 따라 내려간다.
const AXES: Record<string, { long?: "x" | "y" | "z"; thin?: "x" | "y" | "z" }> = {
  sword: { long: "y", thin: "z" }, staff: { long: "y" }, fan: { thin: "z" }, bouquet: { long: "y" }, umbrella: { thin: "y" },
  flute: { long: "y" }, wand: { long: "y", thin: "z" }, laptop: { thin: "y" }, shield: { thin: "z" }, torch: { long: "y" },
  plate: { thin: "y" }, gun: { long: "z", thin: "x" }, crown: { thin: "y" }, faceMask: { long: "x", thin: "z" },
  flowerCrown: { thin: "y" }, catEars: { thin: "z" }, horns: { long: "x", thin: "z" }, eyepatch: { long: "x", thin: "z" },
  hairpin: { long: "y", thin: "x" }, goggles: { long: "z" }, wings: { long: "x", thin: "z" }, backwing: { long: "x", thin: "z" },
  guitar: { long: "y", thin: "z" }, quiver: { long: "y" },
};

function readGlb(bytes: Uint8Array): { json: GltfJson; bin: Uint8Array } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(view.getUint32(0, true)).toBe(0x4654_6c67);
  expect(view.getUint32(8, true)).toBe(bytes.byteLength);
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))) as GltfJson;
  const binLength = view.getUint32(20 + jsonLength, true);
  return { json, bin: bytes.subarray(28 + jsonLength, 28 + jsonLength + binLength) };
}

/** Same bytes without the embedded image, so Node's GLTFLoader never tries a browser image decode. */
function geometryOnlyGlb(bytes: Uint8Array): ArrayBuffer {
  const { json, bin } = readGlb(bytes);
  for (const material of json.materials) delete material.pbrMetallicRoughness?.baseColorTexture;
  delete json.textures;
  delete json.images;
  delete json.samplers;
  json.extensionsUsed = json.extensionsUsed?.filter((name) => name !== "EXT_texture_webp");
  json.extensionsRequired = json.extensionsRequired?.filter((name) => name !== "EXT_texture_webp");
  const text = new TextEncoder().encode(JSON.stringify(json));
  const padded = Math.ceil(text.length / 4) * 4;
  const out = new Uint8Array(28 + padded + bin.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x4654_6c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, out.length, true);
  view.setUint32(12, padded, true);
  view.setUint32(16, 0x4e4f_534a, true);
  out.set(text, 20);
  out.fill(0x20, 20 + text.length, 20 + padded);
  view.setUint32(20 + padded, bin.length, true);
  view.setUint32(24 + padded, 0x004e_4942, true);
  out.set(bin, 28 + padded);
  return out.buffer;
}

function webpDimensions(image: Uint8Array): { width: number; height: number } {
  const ascii = (offset: number) => String.fromCharCode(...image.subarray(offset, offset + 4));
  expect(ascii(0)).toBe("RIFF");
  expect(ascii(8)).toBe("WEBP");
  const view = new DataView(image.buffer, image.byteOffset, image.byteLength);
  const chunk = ascii(12);
  if (chunk === "VP8 ") return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
  if (chunk === "VP8L") {
    const bits = view.getUint32(21, true);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  expect(chunk).toBe("VP8X");
  const u24 = (offset: number) => image[offset]! | (image[offset + 1]! << 8) | (image[offset + 2]! << 16);
  return { width: u24(24) + 1, height: u24(27) + 1 };
}

const bytesOf = (asset: PaintedAsset) => readFileSync(join(ROOT, asset.file));

async function sceneOf(asset: PaintedAsset): Promise<Object3D> {
  const gltf = await new GLTFLoader().parseAsync(geometryOnlyGlb(bytesOf(asset)), "");
  gltf.scene.updateMatrixWorld(true);
  return gltf.scene;
}

function trianglesOf(scene: Object3D): Triangle[] {
  const out: Triangle[] = [];
  scene.traverse((object) => {
    const mesh = object as Mesh;
    if (mesh.isMesh !== true || !mesh.geometry.index) return;
    const position = mesh.geometry.getAttribute("position");
    const index = mesh.geometry.index;
    const at = (i: number) => new Vector3().fromBufferAttribute(position, index.getX(i)).applyMatrix4(mesh.matrixWorld);
    for (let i = 0; i < index.count; i += 3) out.push(new Triangle(at(i), at(i + 1), at(i + 2)));
  });
  return out;
}

function surfaceDistance(triangles: readonly Triangle[], point: Vector3): number {
  const closest = new Vector3();
  let best = Number.POSITIVE_INFINITY;
  for (const triangle of triangles) best = Math.min(best, triangle.closestPointToPoint(point, closest).distanceTo(point));
  return best;
}

describe("채색 텍스처 소품 팩", () => {
  it("격리됐던 절차형 소품 27종을 같은 안정 ID로 대체하고 고정 재질로 선언한다", () => {
    expect(manifest.schema).toBe("toonstudio.painted-prop-pack/1");
    expect(manifest.assets.map(({ id }) => id)).toEqual(REPLACED_IDS);
    expect(new Set(manifest.assets.map(({ file }) => file)).size).toBe(REPLACED_IDS.length);
    for (const asset of manifest.assets) {
      expect(asset.file).toMatch(/^painted_[a-z0-9_]+\.glb$/u);
      expect((BLENDER_PROP_GLTF_URLS as Readonly<Record<string, string>>)[asset.id]).toBe(`/assets/3d/${asset.file}`);
      const definition = propDefById(asset.id);
      expect(definition?.geometrySource).toEqual({ kind: "gltf", url: `/assets/3d/${asset.file}` });
      expect(definition?.defaultColor, asset.id).toBeNull();
      // 저장된 문서의 접촉 앵커는 통합 당시 절차형 정의에서 잰 값과 같아야 한다.
      expect(definition?.anchors.find(({ id }) => id === asset.contactAnchor.id)?.position).toEqual(asset.contactAnchor.position);
    }
  });

  it.each(manifest.assets)("$id: 용량·삼각형·텍스처 예산과 로더 코덱 경계를 지킨다", (asset) => {
    const bytes = bytesOf(asset);
    expect(bytes.byteLength).toBe(asset.bytes);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(asset.sha256);
    expect(bytes.byteLength).toBeLessThanOrEqual(BUDGET.bytes);
    const { json, bin } = readGlb(bytes);
    expect(json.extensionsRequired?.slice().sort()).toEqual(["EXT_texture_webp", "KHR_mesh_quantization"]);
    expect(json.extensionsUsed?.slice().sort()).toEqual(["EXT_texture_webp", "KHR_mesh_quantization"]);
    for (const name of json.extensionsUsed ?? []) {
      expect(STUDIO_VRM_SUPPORTED_GLTF_CODEC_EXTENSIONS as readonly string[]).toContain(name);
    }
    expect([...json.buffers, ...(json.images ?? [])].every((resource) => resource.uri === undefined)).toBe(true);
    expect(json.meshes).toHaveLength(1);
    expect(json.meshes[0]!.primitives).toHaveLength(1);
    expect(json.materials).toHaveLength(1);
    const triangles = json.accessors[json.meshes[0]!.primitives[0]!.indices!]!.count / 3;
    expect(triangles).toBe(asset.triangles);
    expect(triangles).toBeLessThanOrEqual(BUDGET.triangles);
    expect(json.images).toHaveLength(1);
    const image = json.images![0]!;
    expect(image.mimeType).toBe("image/webp");
    const view = json.bufferViews[image.bufferView!]!;
    const size = webpDimensions(bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength));
    expect(size).toEqual({ width: BUDGET.textureSize, height: BUDGET.textureSize });
    expect(asset.texture).toEqual({ ...size, mimeType: "image/webp" });
  });

  it.each(manifest.assets)("$id: 생성 출처와 권리 기록을 GLB와 매니페스트에 함께 남긴다", (asset) => {
    const provenance = readGlb(bytesOf(asset)).json.asset.extras?.provenance as {
      aiGenerated: boolean;
      generator: { service: string; plan: string; finalTaskId: string; taskIds: { taskId: string }[]; generatedAt: string };
      source: { sha256: string };
      rights: { license: string; basis: string };
    };
    expect(provenance.aiGenerated).toBe(true);
    expect(provenance.generator.service).toBe("Meshy AI");
    expect(provenance.generator.plan).toBe("paid");
    expect(provenance.generator.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
    expect(provenance.generator.taskIds.map(({ taskId }) => taskId)).toContain(provenance.generator.finalTaskId);
    expect(provenance.generator.finalTaskId).toBe(asset.source.finalTaskId);
    expect(provenance.source.sha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(provenance.source.sha256).toBe(asset.source.sha256);
    expect(provenance.rights.license).toBe(manifest.rights.license);
    expect(provenance.rights.basis).toContain("paid plan");
    expect(manifest.rights).toMatchObject({ aiGenerated: true, notCc0: true });
  });

  it.each(manifest.assets)("$id: 절차형 소품과 같은 로컬 좌표·축·크기에 놓인다", async (asset) => {
    const scene = await sceneOf(asset);
    const box = new Box3().setFromObject(scene);
    expect(box.min.distanceTo(new Vector3(...asset.bounds[0]))).toBeLessThan(0.001);
    expect(box.max.distanceTo(new Vector3(...asset.bounds[1]))).toBeLessThan(0.001);
    const size = box.getSize(new Vector3());
    const axes = { x: size.x, y: size.y, z: size.z };
    const ordered = (Object.keys(axes) as ("x" | "y" | "z")[]).sort((a, b) => axes[a] - axes[b]);
    if (AXES[asset.id]?.long) expect(ordered[2], `${asset.id} long axis`).toBe(AXES[asset.id]!.long);
    if (AXES[asset.id]?.thin) expect(ordered[0], `${asset.id} thin axis`).toBe(AXES[asset.id]!.thin);
    const procedural = new Box3(new Vector3(...asset.proceduralBounds[0]), new Vector3(...asset.proceduralBounds[1]));
    // 절차형 상자와 중심이 크게 어긋나거나 최대 치수가 갑자기 커지지 않아야 기존 컷의 구도가 유지된다.
    expect(box.getCenter(new Vector3()).distanceTo(procedural.getCenter(new Vector3()))).toBeLessThan(0.12);
    const proceduralSize = procedural.getSize(new Vector3());
    expect(Math.max(size.x, size.y, size.z) / Math.max(proceduralSize.x, proceduralSize.y, proceduralSize.z)).toBeGreaterThan(0.75);
    expect(Math.max(size.x, size.y, size.z) / Math.max(proceduralSize.x, proceduralSize.y, proceduralSize.z)).toBeLessThan(1.7);
    if (asset.slot !== "hand") return;
    // 손 소품은 모든 손 앵커(주·보조)가 실제 손잡이 표면 근처에 있어야 손가락 그립과 양손 IK가 맞는다.
    // 가장 먼 값은 우산의 J자 고리 중심 앵커(고리 관까지 약 2.3cm)다.
    const triangles = trianglesOf(scene);
    for (const anchor of propDefById(asset.id)!.anchors) {
      expect(surfaceDistance(triangles, new Vector3(...anchor.position)), `${asset.id}/${anchor.id}`).toBeLessThan(0.03);
    }
  });

  it("방향 기준점: 총구는 +Z, 수술모 매듭은 뒤(-Z), 엘프 귀는 좌우 대칭, 우산 고리는 -X에 있다", async () => {
    const byId = new Map(manifest.assets.map((asset) => [asset.id, asset]));
    const scene = new Map<string, Object3D>();
    for (const id of ["gun", "surgicalCap", "elfEars", "umbrella"]) scene.set(id, await sceneOf(byId.get(id)!));
    const extent = (id: string) => new Box3().setFromObject(scene.get(id)!);
    const gun = extent("gun");
    // 총구 쪽(+Z)이 손잡이 뒤쪽(-Z)보다 두 배 이상 앞으로 뻗는다.
    expect(gun.max.z).toBeGreaterThan(-gun.min.z * 2);
    const ties = trianglesOf(scene.get("surgicalCap")!).filter((triangle) => triangle.getMidpoint(new Vector3()).y < -0.012);
    expect(ties.length).toBeGreaterThan(0);
    expect(ties.every((triangle) => triangle.getMidpoint(new Vector3()).z < 0)).toBe(true);
    const ears = extent("elfEars");
    expect(Math.abs(ears.min.x + ears.max.x)).toBeLessThan(0.001);
    const hook = trianglesOf(scene.get("umbrella")!).filter((triangle) => triangle.getMidpoint(new Vector3()).y < -0.37);
    expect(hook.length).toBeGreaterThan(0);
    expect(hook.reduce((sum, triangle) => sum + triangle.getMidpoint(new Vector3()).x, 0) / hook.length).toBeLessThan(0);
  });

  it.each(manifest.assets)("$id: 완성 텍스처를 색상으로 다시 곱하지 않는다", async (asset) => {
    const { json } = readGlb(bytesOf(asset));
    expect(json.materials[0]!.extras).toEqual({ toonspectrum_tintable: false });
    expect(json.materials[0]!.pbrMetallicRoughness?.metallicFactor).toBe(0);
    expect(json.materials[0]!.doubleSided).toBe(true);
    const scene = await sceneOf(asset);
    const before: Material[] = [];
    scene.traverse((object) => {
      const mesh = object as Mesh;
      if (mesh.isMesh !== true) return;
      expect(supportsStudioVrmPropTint(mesh.material as Material, asset.id)).toBe(false);
      before.push(mesh.material as Material);
    });
    const restore = applyStudioVrmPropTint(scene, asset.id, "#ff0000");
    const after: Material[] = [];
    scene.traverse((object) => { if ((object as Mesh).isMesh === true) after.push((object as Mesh).material as Material); });
    expect(after).toEqual(before);
    restore();
    const created = createPropInstance(asset.id, `painted-${asset.id}`)!;
    expect(created.color).toBeNull();
    const legacy = parseVrmProps({ version: 2, items: [{ ...created, color: "#ff0000" }] });
    expect(legacy.items[0]?.color).toBeNull();
    // 버전 없는 V1 문서도 저장된 transform은 그대로 두고 더는 쓰지 않는 색상만 버린다.
    const transform = { bone: created.bone, position: [0.01, -0.02, 0.03], rotationDeg: [5, -10, 15], scale: 1.2 };
    const v1 = parseVrmProps({ items: [{ uid: `v1-${asset.id}`, propId: asset.id, ...transform, color: "#ff0000" }] }).items[0];
    expect(v1).toMatchObject({ ...transform, color: null });
    expect(v1?.rig).toBeUndefined();
  });

  it("시각 QA 판정과 신규 선택 정책이 일치한다", () => {
    for (const asset of manifest.assets) {
      expect(asset.qa, asset.id).not.toBeNull();
      expect(asset.qa!.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
      expect(asset.qa!.method).toContain("Chromium");
      expect(isStudioVrmPropSelectable(asset.id), asset.id).toBe(asset.qa!.verdict === "selectable");
      if (asset.qa!.verdict === "quarantined") expect(studioVrmPropQualityNotice(asset.id)).toMatch(/GLB/u);
    }
  });

  it("브라우저 요청은 커밋된 바이트의 해시로 내용 주소화된다", () => {
    expect(Object.isFrozen(STUDIO_VRM_PAINTED_PROP_ASSET_REVISIONS)).toBe(true);
    expect(Object.keys(STUDIO_VRM_PAINTED_PROP_ASSET_REVISIONS)).toHaveLength(manifest.assets.length);
    for (const asset of manifest.assets) {
      const url = `/assets/3d/${asset.file}`;
      expect(STUDIO_VRM_PAINTED_PROP_ASSET_REVISIONS[url]).toBe(asset.sha256);
      expect(studioVrmPropAssetRequestUrl(url)).toBe(`${url}?v=${asset.sha256}`);
    }
  });
});
