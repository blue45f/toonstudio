import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Box3, Mesh, Triangle, Vector3, type Material, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { listStudioObjectInsertItems } from "../workspace/object-insert-catalog";

import { STUDIO_VRM_SUPPORTED_GLTF_CODEC_EXTENSIONS } from "./studio-vrm-gltf-codec-runtime";
import { isAiGeneratedVrmPropId } from "./studio-vrm-prop-assets";
import { studioVrmPropAssetRequestUrl } from "./studio-vrm-prop-asset-runtime";
import { applyStudioVrmPropTint, supportsStudioVrmPropTint } from "./studio-vrm-prop-material";
import { isStudioVrmPropSelectable } from "./studio-vrm-prop-quality-policy";
import { createPropInstance, parseVrmProps, propDefById } from "./studio-vrm-props";
import { STUDIO_VRM_TRIPO_PROP_ASSET_REVISIONS } from "./studio-vrm-tripo-prop-revisions";

(globalThis as unknown as { self: typeof globalThis }).self = globalThis;

type Vec3 = [number, number, number];
interface TripoAsset {
  id: string;
  file: string;
  slot: "hand" | "head";
  bytes: number;
  sha256: string;
  triangles: number;
  texture: { width: number; height: number; mimeType: string };
  bounds: [Vec3, Vec3];
  contactAnchor: { id: string; position: Vec3 };
  source: { service: string; plan: string; taskId: string; modelId: string; generatedAt: string; sha256: string; prompt: string };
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
const manifest = JSON.parse(readFileSync(join(ROOT, "tripo-prop-manifest.json"), "utf8")) as {
  schema: string;
  generator: { service: string; plan: string };
  rights: { license: string; basis: string; aiGenerated: boolean; notCc0: boolean; thirdPartyRedistribution: boolean };
  assets: TripoAsset[];
};
const TRIPO_IDS = [
  "gat", "binyeo", "tiara", "strawHat", "gradCap", "bunnyEars",
  "rose", "giftBox", "briefcase", "shoppingBag", "archeryBow", "teddyBear",
];
const BUDGET = { bytes: 512 * 1024, triangles: 12_000, textureSize: 1024 };
// 통합 좌표계의 가장 긴·얇은 축(회전 누락·중복을 잡는다). 머리 소품은 GLB 원점이 착용점, 손 소품은 쥐는 점이다.
const AXES: Record<string, { long?: "x" | "y" | "z"; thin?: "x" | "y" | "z" }> = {
  gat: { thin: "y" }, binyeo: { long: "x", thin: "z" }, tiara: { long: "x" }, strawHat: { thin: "y" }, gradCap: { thin: "y" },
  bunnyEars: { long: "y", thin: "z" }, rose: { long: "y" }, giftBox: { long: "y" }, briefcase: { long: "x", thin: "z" },
  shoppingBag: { long: "y", thin: "z" }, archeryBow: { long: "y", thin: "x" }, teddyBear: { long: "y" },
};
// 아바타 키 1.6m 기준 실물 감각의 최대 치수 범위(m).
const SIZE: Record<string, [number, number]> = {
  gat: [0.34, 0.46], binyeo: [0.2, 0.3], tiara: [0.17, 0.25], strawHat: [0.36, 0.46], gradCap: [0.28, 0.36], bunnyEars: [0.24, 0.34],
  rose: [0.24, 0.32], giftBox: [0.16, 0.24], briefcase: [0.36, 0.44], shoppingBag: [0.36, 0.46], archeryBow: [1.0, 1.2], teddyBear: [0.22, 0.3],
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

const bytesOf = (asset: TripoAsset) => readFileSync(join(ROOT, asset.file));
const byId = new Map(manifest.assets.map((asset) => [asset.id, asset]));

async function sceneOf(asset: TripoAsset): Promise<Object3D> {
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

const midpoints = (triangles: readonly Triangle[]) => triangles.map((triangle) => triangle.getMidpoint(new Vector3()));
const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

describe("Tripo 채색 소품 팩", () => {
  it("새 안정 ID 12종을 GLB 경로·고정 재질·접촉 앵커와 함께 등록한다", () => {
    expect(manifest.schema).toBe("toonstudio.tripo-prop-pack/1");
    expect(manifest.assets.map(({ id }) => id)).toEqual(TRIPO_IDS);
    expect(new Set(manifest.assets.map(({ file }) => file)).size).toBe(TRIPO_IDS.length);
    for (const asset of manifest.assets) {
      expect(asset.file).toMatch(/^tripo_[a-z0-9_]+\.glb$/u);
      expect(isAiGeneratedVrmPropId(asset.id)).toBe(true);
      const definition = propDefById(asset.id);
      expect(definition?.geometrySource).toEqual({ kind: "gltf", url: `/assets/3d/${asset.file}` });
      expect(definition?.category).toBe(asset.slot);
      expect(definition?.defaultColor, asset.id).toBeNull();
      expect(definition?.anchors.find(({ id }) => id === asset.contactAnchor.id)?.position).toEqual(asset.contactAnchor.position);
    }
  });

  it("3D 삽입 목록에 Tripo 소품의 실제 에셋과 AI 생성 표시를 연결한다", () => {
    const catalog = listStudioObjectInsertItems();
    for (const { id, file } of manifest.assets) {
      expect(catalog.find((item) => item.kind === "vrm-prop" && item.sourceId === id)).toMatchObject({
        aiGenerated: true,
        assetUrl: `/assets/3d/${file}`,
      });
    }
  });

  it.each(manifest.assets)("$id: 용량·삼각형·텍스처 예산과 로더 코덱 경계를 지킨다", (asset) => {
    const bytes = bytesOf(asset);
    expect(bytes.byteLength).toBe(asset.bytes);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(asset.sha256);
    expect(bytes.byteLength).toBeLessThanOrEqual(BUDGET.bytes);
    const { json, bin } = readGlb(bytes);
    // Tripo 원본의 EXT_meshopt_compression은 풀고 양자화만 남겼다.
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

  it.each(manifest.assets)("$id: 생성 출처와 유료 구독 권리 근거를 GLB와 매니페스트에 함께 남긴다", (asset) => {
    const provenance = readGlb(bytesOf(asset)).json.asset.extras?.provenance as {
      aiGenerated: boolean;
      propId: string;
      generator: { service: string; plan: string; taskId: string; modelId: string; generatedAt: string };
      prompt: string;
      source: { sha256: string };
      rights: { license: string; basis: string };
    };
    expect(provenance.aiGenerated).toBe(true);
    expect(provenance.propId).toBe(asset.id);
    expect(provenance.generator).toMatchObject({ service: "Tripo Studio", plan: "paid subscription" });
    expect(provenance.generator.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
    expect(provenance.generator.taskId).toBe(asset.source.taskId);
    expect(provenance.generator.modelId).toBe(asset.source.modelId);
    expect(provenance.prompt).toBe(asset.source.prompt);
    expect(provenance.source.sha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(provenance.source.sha256).toBe(asset.source.sha256);
    expect(provenance.rights.license).toBe(manifest.rights.license);
    expect(provenance.rights.basis).toContain("§5.2.2");
    expect(manifest.rights.basis).toContain("§5.2.2");
    expect(manifest.generator).toMatchObject({ service: "Tripo Studio", plan: "paid subscription" });
    expect(manifest.rights).toMatchObject({ aiGenerated: true, notCc0: true, thirdPartyRedistribution: false });
  });

  it.each(manifest.assets)("$id: 착용·파지 원점 기준 좌표와 축·크기를 지킨다", async (asset) => {
    const scene = await sceneOf(asset);
    const box = new Box3().setFromObject(scene);
    expect(box.min.distanceTo(new Vector3(...asset.bounds[0]))).toBeLessThan(0.001);
    expect(box.max.distanceTo(new Vector3(...asset.bounds[1]))).toBeLessThan(0.001);
    const size = box.getSize(new Vector3());
    const axes = { x: size.x, y: size.y, z: size.z };
    const ordered = (Object.keys(axes) as ("x" | "y" | "z")[]).sort((a, b) => axes[a] - axes[b]);
    if (AXES[asset.id]?.long) expect(ordered[2], `${asset.id} long axis`).toBe(AXES[asset.id]!.long);
    if (AXES[asset.id]?.thin) expect(ordered[0], `${asset.id} thin axis`).toBe(AXES[asset.id]!.thin);
    const [min, max] = SIZE[asset.id]!;
    expect(Math.max(size.x, size.y, size.z), `${asset.id} size`).toBeGreaterThan(min);
    expect(Math.max(size.x, size.y, size.z), `${asset.id} size`).toBeLessThan(max);
    // 착용점·쥐는 점은 원점이며 소품 상자 안(받침면은 1mm 허용)에 있어야 소켓에서 떠 보이지 않는다.
    expect(box.clone().expandByScalar(0.001).containsPoint(new Vector3(0, 0, 0)), `${asset.id} origin`).toBe(true);
    if (asset.slot !== "hand") return;
    // 손 소품은 손 앵커가 실제 손잡이·받침면 3cm 안에 있어야 손가락 그립이 맞는다. 머리 소품 원점은 모자 입구 중심이라
    // 표면에서 떨어져 있고, 실제 자리는 머리 표면 실측 소켓(studio-vrm-head-surface.test.ts)이 검증한다.
    const triangles = trianglesOf(scene);
    for (const anchor of propDefById(asset.id)!.anchors) {
      expect(surfaceDistance(triangles, new Vector3(...anchor.position)), `${asset.id}/${anchor.id}`).toBeLessThan(0.03);
    }
  });

  it("방향 기준점: 비녀 꽃은 +X에서 뒤(-Z)를 보고, 활줄은 -Z, 서류 가방 잠금쇠는 +Z, 가방·쇼핑백은 손 아래로 매달린다", async () => {
    const scenes = new Map<string, Object3D>();
    for (const id of ["binyeo", "archeryBow", "briefcase", "shoppingBag", "bunnyEars", "rose"]) scenes.set(id, await sceneOf(byId.get(id)!));
    const extent = (id: string) => new Box3().setFromObject(scenes.get(id)!);
    const binyeo = extent("binyeo");
    // 꽃 장식이 달린 +X 끝이 핀 끝(-X)보다 두껍다.
    const binyeoTriangles = midpoints(trianglesOf(scenes.get("binyeo")!));
    const thickness = (sign: 1 | -1) => {
      const end = binyeoTriangles.filter((point) => sign * point.x > binyeo.max.x * 0.6 * (sign > 0 ? 1 : -binyeo.min.x / binyeo.max.x));
      return Math.max(...end.map((point) => point.y)) - Math.min(...end.map((point) => point.y));
    };
    expect(thickness(1)).toBeGreaterThan(thickness(-1) * 2);
    // 활줄은 손잡이 뒤쪽(-Z) 멀리 있고 활 등은 +Z다.
    const bow = extent("archeryBow");
    expect(-bow.min.z).toBeGreaterThan(bow.max.z * 2);
    // 서류 가방·쇼핑백 몸체는 손잡이(원점) 아래로 매달린다.
    for (const id of ["briefcase", "shoppingBag"]) {
      const bag = extent(id);
      expect(bag.max.y, id).toBeLessThan(0.02);
      expect(bag.min.y, id).toBeLessThan(-0.3);
    }
    expect(extent("briefcase").max.z).toBeGreaterThan(-extent("briefcase").min.z);
    // 토끼 귀 머리띠는 좌우 대칭이고 띠 끝이 눈높이 근처(원점 아래 13cm 안)에서 멈춘다.
    const ears = extent("bunnyEars");
    expect(Math.abs(ears.min.x + ears.max.x)).toBeLessThan(0.001);
    expect(ears.min.y).toBeGreaterThan(-0.13);
    // 장미는 꽃이 위(+Y)에 있고 쥐는 줄기는 원점 아래로 길게 뻗는다.
    const rose = extent("rose");
    expect(rose.max.y).toBeGreaterThan(0.05);
    expect(rose.min.y).toBeLessThan(-0.2);
    const stem = midpoints(trianglesOf(scenes.get("rose")!)).filter((point) => point.y < -0.1);
    expect(Math.max(...stem.map((point) => Math.hypot(point.x, point.z)))).toBeLessThan(0.01);
    expect(Math.abs(mean(stem.map((point) => point.x)))).toBeLessThan(0.002);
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
    const created = createPropInstance(asset.id, `tripo-${asset.id}`)!;
    expect(created.color).toBeNull();
    expect(parseVrmProps({ version: 2, items: [{ ...created, color: "#ff0000" }] }).items[0]?.color).toBeNull();
  });

  it("시각 QA 판정과 신규 선택 정책이 일치한다", () => {
    for (const asset of manifest.assets) {
      expect(asset.qa, asset.id).not.toBeNull();
      expect(asset.qa!.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
      expect(asset.qa!.method).toContain("Chromium");
      expect(isStudioVrmPropSelectable(asset.id), asset.id).toBe(asset.qa!.verdict === "selectable");
    }
  });

  it("브라우저 요청은 커밋된 바이트의 해시로 내용 주소화된다", () => {
    expect(Object.isFrozen(STUDIO_VRM_TRIPO_PROP_ASSET_REVISIONS)).toBe(true);
    expect(Object.keys(STUDIO_VRM_TRIPO_PROP_ASSET_REVISIONS)).toHaveLength(manifest.assets.length);
    for (const asset of manifest.assets) {
      const url = `/assets/3d/${asset.file}`;
      expect(STUDIO_VRM_TRIPO_PROP_ASSET_REVISIONS[url]).toBe(asset.sha256);
      expect(studioVrmPropAssetRequestUrl(url)).toBe(`${url}?v=${asset.sha256}`);
    }
  });
});
