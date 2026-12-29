import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import * as THREE from "three";
import { Box3, BoxGeometry, Group, Mesh, MeshStandardMaterial, Triangle, Vector3, type Material, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it, vi } from "vitest";

import { analyzeCharacterEyeHighlightRig } from "../character-platform/runtime/character-eye-highlight-surfaces";
import { listStudioObjectInsertItems } from "../workspace/object-insert-catalog";

import { countDetectedVrmHairMeshes } from "./StudioVrmAvatarForge";
import { collectStudioVrmCostumeMeshes } from "./studio-vrm-costume-runtime";
import { harmonizeStudioVrmPropObject } from "./studio-vrm-custom-part-harmonizer";
import { STUDIO_VRM_SUPPORTED_GLTF_CODEC_EXTENSIONS } from "./studio-vrm-gltf-codec-runtime";
import { resolveStudioVrmHeadwearCrownCompression } from "./studio-vrm-hair-hand-equip-refiner";
import { studioVrmHeadwearSurfaceSocket } from "./studio-vrm-head-surface";
import { STUDIO_VRM_PAINTED_PROP_ASSET_REVISIONS } from "./studio-vrm-painted-prop-revisions";
import { applyVrmCustomColors } from "./studio-vrm-poser-utils";
import {
  cloneStudioVrmPropAssetRoot,
  createStudioVrmPropAssetRuntime,
  disposeStudioVrmPropAssetRoot,
  studioVrmPropAssetRequestUrl,
} from "./studio-vrm-prop-asset-runtime";
import { PAINTED_PROP_GLTF_URLS } from "./studio-vrm-prop-assets";
import { applyStudioVrmPropTint, supportsStudioVrmPropTint } from "./studio-vrm-prop-material";
import { isStudioVrmPropSelectable, studioVrmPropQualityNotice } from "./studio-vrm-prop-quality-policy";
import { resolvePropAttachment } from "./studio-vrm-prop-rig";
import {
  BLENDER_PROP_GLTF_URLS,
  buildPropObject,
  createPropInstance,
  inspectVrmPropsDocumentForProjection,
  paintedVrmPropOriginalId,
  paintedVrmPropRevisionId,
  parseVrmProps,
  propDefById,
  serializeVrmProps,
  VRM_PROPS,
  type PropGltfGeometrySource,
} from "./studio-vrm-props";
import { buildVroidHairGroupMeshBundle } from "./studio-vroid-atelier-hair";

import type { VRM } from "@pixiv/three-vrm";

(globalThis as unknown as { self: typeof globalThis }).self = globalThis;

type Vec3 = [number, number, number];
interface PaintedAsset {
  /** 새로 고를 때 기록되는 개정 ID(`<basePropId>_painted_v1`). */
  id: string;
  /** 앵커·그립·맞춤 프로필을 물려주는 원본 소품 ID. 저장된 문서에서는 계속 절차형으로 그린다. */
  basePropId: string;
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

// 팩은 자기 폴더에 GLB와 매니페스트를 함께 둔다. assets/3d 루트의 GLB는 CC0 원본 카탈로그 전용이다.
const PACK_URL = "/assets/3d/meshy-painted-v1";
const ROOT = join(process.cwd(), "apps/web/public", PACK_URL);
const manifest = JSON.parse(readFileSync(join(ROOT, "painted-prop-manifest.json"), "utf8")) as {
  schema: string;
  rights: { license: string; basis: string; aiGenerated: boolean; notCc0: boolean };
  assets: PaintedAsset[];
};
const BASE_IDS = [
  "sword", "staff", "fan", "bouquet", "flute", "wand", "laptop", "shield", "torch", "plate", "gun",
  "crown", "surgicalCap", "faceMask", "flowerCrown", "catEars", "elfEars", "horns", "eyepatch", "earmuffs", "hairpin", "goggles",
  "wings", "backwing", "guitar", "quiver",
];
const REVISION_SUFFIX = "_painted_v1";
// 머리 본 기본점 대신 실측 머리 표면에 앉는 머리 소품(얼굴 소켓을 쓰는 마스크·안대·고글 제외).
const HEAD_SURFACE_BASE_IDS = ["crown", "surgicalCap", "flowerCrown", "catEars", "elfEars", "horns", "earmuffs", "hairpin"];
const FACE_SOCKET_BASE_IDS = ["faceMask", "eyepatch", "goggles"];
const BUDGET = { bytes: 512 * 1024, triangles: 12_000, textureSize: 1024 };
// Long/thin axis of the integrated geometry in the prop-local frame, keyed by base prop ID (catches a missed or extra rotation).
// 머리핀만 의도적으로 절차형 막대(+X)와 다르다: 머리 옆면 소켓에서 꽃이 바깥(+X)을 보고 집게가 옆머리를 따라 내려간다.
const AXES: Record<string, { long?: "x" | "y" | "z"; thin?: "x" | "y" | "z" }> = {
  sword: { long: "y", thin: "z" }, staff: { long: "y" }, fan: { thin: "z" }, bouquet: { long: "y" },
  flute: { long: "y" }, wand: { long: "y", thin: "z" }, laptop: { thin: "y" }, shield: { thin: "z" }, torch: { long: "y" },
  plate: { thin: "y" }, gun: { long: "z", thin: "x" }, crown: { thin: "y" }, faceMask: { long: "x", thin: "z" },
  flowerCrown: { thin: "y" }, catEars: { thin: "z" }, horns: { long: "x", thin: "z" }, eyepatch: { long: "x", thin: "z" },
  hairpin: { long: "y", thin: "x" }, goggles: { long: "z" }, wings: { long: "x", thin: "z" }, backwing: { long: "x", thin: "z" },
  guitar: { long: "y", thin: "z" }, quiver: { long: "y" },
};

const metrics: Parameters<typeof resolvePropAttachment>[2] = {
  avatarHeight: 1.65, hand: 0.075, leftHand: 0.075, rightHand: 0.075,
  head: 0.16, eyeDistance: 0.064, shoulder: 0.32, hip: 0.18,
  handSockets: {
    rightHand: { position: [0.021, 0.013, 0.009], rotationQuaternion: [0, 0, 0, 1], rotationDeg: [0, 0, 0], source: "measured" },
    leftHand: { position: [-0.021, 0.013, 0.009], rotationQuaternion: [0, 0, 0, 1], rotationDeg: [0, 0, 0], source: "measured" },
  },
  // 정수리 높이까지 잰 머리 표면: 머리 소품은 본 기본점이 아니라 이 표면 위 안착점을 쓴다.
  faceSocket: {
    position: [0, 0.06, 0.075], rotationQuaternion: [0, 0, 0, 1], rotationDeg: [0, 0, 0], source: "measured",
    surfaceMeasured: true, surfaceCrownHeight: 0.12,
  },
  boneWorldPositions: {},
  sources: { hand: "measured", head: "measured", shoulder: "measured", hip: "measured", avatarHeight: "measured", eyeDistance: "measured" },
  missingBones: [],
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

/**
 * 머리 본에 붙인 소품을 캐릭터 장면의 이름 기반 패스(사용자 색 · 포지와 셰이퍼 VRoid 헤어의 원본 헤어 교체 ·
 * 원본 의상 수집 · 눈 하이라이트)가 어떻게 읽는지 모은다. 화면과 같은 순서로 MToon 통합을 먼저 거친다.
 */
function characterSceneReading(prop: Object3D, propId: string) {
  const scene = new Group();
  const bone = new Group();
  bone.name = "Normalized_J_Bip_C_Head";
  scene.add(bone);
  bone.add(prop);
  const restore = harmonizeStudioVrmPropObject(prop, null, { propId });
  scene.updateMatrixWorld(true);
  const vrm = { scene } as unknown as VRM;
  const bodies: Mesh[] = [];
  const outlines: Mesh[] = [];
  prop.traverse((node) => {
    const mesh = node as Mesh;
    if (mesh.isMesh !== true) return;
    ((mesh.material as Material & { isOutline?: boolean }).isOutline === true ? outlines : bodies).push(mesh);
  });
  const lit = (mesh: Mesh) => (mesh.material as MeshStandardMaterial).color.getHexString();
  const before = bodies.map(lit);
  applyVrmCustomColors(vrm, { body: "#ff0000", face: "#00ff00", hair: "#0000ff", tops: "#ffff00", bottoms: "#00ffff" });
  const costume = collectStudioVrmCostumeMeshes(vrm);
  // 셰이퍼 VRoid 헤어는 만들 때 장면의 원본 헤어를 숨기고, 폐기할 때 되돌린다.
  const shaperHair = buildVroidHairGroupMeshBundle({ group: "twintail" }, vrm);
  const shaperHairHidden = shaperHair.hiddenOriginalHairCount;
  shaperHair.dispose();
  const reading = {
    bodyNames: [...new Set(bodies.map((mesh) => mesh.name))],
    bodyMaterials: [...new Set(bodies.map((mesh) => (mesh.material as Material).name))],
    outlineNames: [...new Set(outlines.map((mesh) => mesh.name))],
    recolored: bodies.filter((mesh, index) => lit(mesh) !== before[index]).length,
    replaceableHair: countDetectedVrmHairMeshes(vrm),
    shaperHairHidden,
    costumeBodies: costume.filter(({ mesh }) => bodies.includes(mesh)).length,
    costumeOutlineSlots: [...new Set(costume.filter(({ mesh }) => outlines.includes(mesh)).map(({ slot }) => slot))],
    eyeDraws: analyzeCharacterEyeHighlightRig({ scene }).draws.length,
  };
  restore();
  return reading;
}

describe("채색 텍스처 소품 팩", () => {
  it("격리된 절차형 소품 26종에 채색 개정 ID를 더하고 원본 정의는 건드리지 않는다", () => {
    expect(manifest.schema).toBe("toonstudio.painted-prop-pack/1");
    expect(manifest.assets.map(({ basePropId }) => basePropId)).toEqual(BASE_IDS);
    expect(manifest.assets.map(({ id }) => id)).toEqual(BASE_IDS.map((id) => `${id}${REVISION_SUFFIX}`));
    expect(Object.keys(PAINTED_PROP_GLTF_URLS)).toEqual(BASE_IDS);
    expect(new Set(manifest.assets.map(({ file }) => file)).size).toBe(BASE_IDS.length);
    const stableUrls = BLENDER_PROP_GLTF_URLS as Readonly<Record<string, string>>;
    for (const asset of manifest.assets) {
      const url = `${PACK_URL}/${asset.file}`;
      expect(asset.file).toMatch(/^painted_[a-z0-9_]+\.glb$/u);
      expect((PAINTED_PROP_GLTF_URLS as Readonly<Record<string, string>>)[asset.basePropId]).toBe(url);
      // 원본 ID의 지오메트리 출처 표에는 어느 쪽 ID로도 끼어들지 않는다.
      expect(stableUrls[asset.basePropId], asset.basePropId).toBeUndefined();
      expect(stableUrls[asset.id], asset.id).toBeUndefined();

      const base = propDefById(asset.basePropId)!;
      const revision = propDefById(asset.id)!;
      expect(base.id).toBe(asset.basePropId);
      expect(base.geometrySource, asset.basePropId).toEqual({ kind: "procedural" });
      expect(base.defaultColor, asset.basePropId).toMatch(/^#[0-9a-f]{6}$/u);
      expect(revision.id).toBe(asset.id);
      expect(revision.geometrySource).toEqual({ kind: "gltf", url });
      expect(revision.defaultColor, asset.id).toBeNull();
      expect(revision.label).toBe(`${base.label} · 채색형`);
      // 색상을 바꾸라는 안내만 고쳐 쓰고, 그 밖의 부착 본·기본 좌표·앵커·그립·맞춤·착용 소켓은 원본 그대로다.
      expect(revision.hint).not.toMatch(/색상|색으로|색을/u);
      if (!["bouquet", "crown"].includes(asset.basePropId)) expect(revision.hint).toBe(base.hint);
      expect({
        ...revision, id: base.id, label: base.label, hint: base.hint, defaultColor: base.defaultColor, geometrySource: base.geometrySource,
      }).toEqual(base);
      // 매니페스트의 접촉 앵커는 통합 당시 원본 정의에서 잰 값과 같아야 한다.
      expect(revision.anchors.find(({ id }) => id === asset.contactAnchor.id)?.position).toEqual(asset.contactAnchor.position);

      // 새로 고르는 목록에는 개정만 나오고, 원본은 저장된 문서를 위해 해석만 된다.
      expect(VRM_PROPS.filter(({ id }) => id === asset.id)).toHaveLength(1);
      expect(VRM_PROPS.some(({ id }) => id === asset.basePropId)).toBe(false);
      expect(paintedVrmPropRevisionId(asset.basePropId)).toBe(asset.id);
      expect(paintedVrmPropRevisionId(asset.id)).toBe(asset.id);
      expect(paintedVrmPropOriginalId(asset.id)).toBe(asset.basePropId);
      expect(paintedVrmPropOriginalId(asset.basePropId)).toBe(asset.basePropId);
    }
  });

  it("채색 개정이 없는 ID는 접미사나 객체 기본 키가 있어도 그대로 둔다", () => {
    for (const id of ["cap", "blender_fox_mask_v8", "cap_painted_v1", "umbrella_painted_v1", "constructor", "toString_painted_v1", "_painted_v1", ""]) {
      expect(paintedVrmPropOriginalId(id), id).toBe(id);
      expect(paintedVrmPropRevisionId(id), id).toBe(id);
    }
    expect(propDefById("cap_painted_v1")).toBeUndefined();
    expect(propDefById("sword_painted_v1_painted_v1")).toBeUndefined();
    expect(paintedVrmPropOriginalId("sword_painted_v1_painted_v1")).toBe("sword_painted_v1_painted_v1");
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
      propId: string;
      aiGenerated: boolean;
      generator: { service: string; plan: string; finalTaskId: string; taskIds: { taskId: string }[]; generatedAt: string };
      source: { sha256: string };
      rights: { license: string; basis: string };
    };
    // GLB 바이트는 개정 ID로 나누기 전에 확정됐다. 내장 propId는 원본 소품 ID로 남는다.
    expect(provenance.propId).toBe(asset.basePropId);
    expect(asset.id).toBe(`${asset.basePropId}_painted_v1`);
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

  it.each(manifest.assets)("$id: 원본 소품과 같은 로컬 좌표·축·크기에 놓인다", async (asset) => {
    const scene = await sceneOf(asset);
    const box = new Box3().setFromObject(scene);
    expect(box.min.distanceTo(new Vector3(...asset.bounds[0]))).toBeLessThan(0.001);
    expect(box.max.distanceTo(new Vector3(...asset.bounds[1]))).toBeLessThan(0.001);
    const size = box.getSize(new Vector3());
    const axes = { x: size.x, y: size.y, z: size.z };
    const ordered = (Object.keys(axes) as ("x" | "y" | "z")[]).sort((a, b) => axes[a] - axes[b]);
    const axis = AXES[asset.basePropId];
    if (axis?.long) expect(ordered[2], `${asset.id} long axis`).toBe(axis.long);
    if (axis?.thin) expect(ordered[0], `${asset.id} thin axis`).toBe(axis.thin);
    const procedural = new Box3(new Vector3(...asset.proceduralBounds[0]), new Vector3(...asset.proceduralBounds[1]));
    // 원본의 절차형 상자와 중심이 크게 어긋나거나 최대 치수가 갑자기 달라지면 물려받은 기본 좌표·맞춤 배율이 맞지 않는다.
    expect(box.getCenter(new Vector3()).distanceTo(procedural.getCenter(new Vector3()))).toBeLessThan(0.12);
    const proceduralSize = procedural.getSize(new Vector3());
    expect(Math.max(size.x, size.y, size.z) / Math.max(proceduralSize.x, proceduralSize.y, proceduralSize.z)).toBeGreaterThan(0.75);
    expect(Math.max(size.x, size.y, size.z) / Math.max(proceduralSize.x, proceduralSize.y, proceduralSize.z)).toBeLessThan(1.7);
    if (asset.slot !== "hand") return;
    // 손 소품은 물려받은 모든 손 앵커(주·보조)가 실제 손잡이 표면 근처에 있어야 손가락 그립과 양손 IK가 맞는다.
    const triangles = trianglesOf(scene);
    for (const anchor of propDefById(asset.id)!.anchors) {
      expect(surfaceDistance(triangles, new Vector3(...anchor.position)), `${asset.id}/${anchor.id}`).toBeLessThan(0.03);
    }
  });

  it("방향 기준점: 총구는 +Z, 수술모 매듭은 뒤(-Z), 엘프 귀는 좌우 대칭이다", async () => {
    const byId = new Map(manifest.assets.map((asset) => [asset.basePropId, asset]));
    const scene = new Map<string, Object3D>();
    for (const id of ["gun", "surgicalCap", "elfEars"]) scene.set(id, await sceneOf(byId.get(id)!));
    const extent = (id: string) => new Box3().setFromObject(scene.get(id)!);
    const gun = extent("gun");
    // 총구 쪽(+Z)이 손잡이 뒤쪽(-Z)보다 두 배 이상 앞으로 뻗는다.
    expect(gun.max.z).toBeGreaterThan(-gun.min.z * 2);
    const ties = trianglesOf(scene.get("surgicalCap")!).filter((triangle) => triangle.getMidpoint(new Vector3()).y < -0.012);
    expect(ties.length).toBeGreaterThan(0);
    expect(ties.every((triangle) => triangle.getMidpoint(new Vector3()).z < 0)).toBe(true);
    const ears = extent("elfEars");
    expect(Math.abs(ears.min.x + ears.max.x)).toBeLessThan(0.001);
  });

  it("우산은 채색 팩에 넣지 않고 펼친 우산 절차형 모델과 색 틴트를 그대로 둔다", () => {
    expect((BLENDER_PROP_GLTF_URLS as Readonly<Record<string, string>>).umbrella).toBeUndefined();
    expect((PAINTED_PROP_GLTF_URLS as Readonly<Record<string, string>>).umbrella).toBeUndefined();
    expect(propDefById("umbrella_painted_v1")).toBeUndefined();
    expect(VRM_PROPS.some(({ id }) => id === "umbrella")).toBe(true);
    expect(propDefById("umbrella")?.geometrySource.kind).not.toBe("gltf");
    expect(propDefById("umbrella")?.defaultColor).toBe("#1e293b");
    expect(isStudioVrmPropSelectable("umbrella")).toBe(false);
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
    expect(created).toMatchObject({ propId: asset.id, color: null });
    // 손으로 색을 적어 넣은 문서를 열어도 완성 텍스처에는 색을 싣지 않는다.
    expect(parseVrmProps({ version: 2, items: [{ ...created, color: "#ff0000" }] }).items).toEqual([created]);
    expect(inspectVrmPropsDocumentForProjection(serializeVrmProps([created])).status).toBe("ready");
  });

  it.each(manifest.assets)("$basePropId: 저장된 문서의 원본 ID는 절차형 정의·색상·좌표를 그대로 유지한다", (asset) => {
    const base = propDefById(asset.basePropId)!;
    for (const version of [undefined, 1, 2]) {
      const item = {
        uid: `saved-${asset.basePropId}`, propId: asset.basePropId, bone: base.defaultBone,
        position: [0.01, -0.02, 0.03], rotationDeg: [5, -10, 15], scale: 1.2, color: "#ff0000",
      };
      const saved = { ...(version === undefined ? {} : { version }), items: [item] };
      const before = structuredClone(saved);
      const restored = parseVrmProps(saved).items[0]!;
      // 개정 ID로 바꿔 쓰지 않고, 저장한 색과 transform을 한 값도 다시 해석하지 않는다.
      expect(restored).toEqual(item);
      expect(saved).toEqual(before);
      const attachment = resolvePropAttachment(base, restored, metrics);
      expect(attachment.usesSmartRig).toBe(false);
      expect(attachment).toMatchObject({ position: item.position, rotationDeg: item.rotationDeg, scale: item.scale });
      expect(parseVrmProps(serializeVrmProps([restored])).items).toEqual([restored]);
    }

    // 스마트 리그로 저장한 원본도 색과 리그 편집값을 그대로 돌려받고, 새로 고른 개정과 한 문서에 함께 산다.
    const smart = createPropInstance(asset.basePropId, `smart-${asset.basePropId}`)!;
    expect(smart).toMatchObject({ propId: asset.basePropId, color: base.defaultColor });
    smart.color = "#ff0000";
    smart.rig!.deltaPosition = [0.01, -0.02, 0.03];
    smart.rig!.deltaRotationDeg = [10, -20, 30];
    smart.rig!.deltaScale = 1.1;
    const revision = createPropInstance(asset.id, `new-${asset.basePropId}`)!;
    const mixed = serializeVrmProps([smart, revision]);
    expect(parseVrmProps(mixed).items).toEqual([smart, revision]);
    expect(inspectVrmPropsDocumentForProjection(mixed).status).toBe("ready");
  });

  it.each(manifest.assets)("$id: 원본과 같은 접점·맞춤 배율로 부착된다", (asset) => {
    const original = resolvePropAttachment(
      propDefById(asset.basePropId)!, createPropInstance(asset.basePropId, `rig-${asset.basePropId}`)!, metrics,
    );
    const painted = resolvePropAttachment(propDefById(asset.id)!, createPropInstance(asset.id, `rig-${asset.id}`)!, metrics);
    expect(painted.usesSmartRig).toBe(true);
    expect(painted).toEqual(original);
  });

  it("머리 표면 안착 프로필과 수술모의 머리카락 눌림은 원본 것을 물려받는다", () => {
    const socket = metrics.faceSocket;
    for (const baseId of HEAD_SURFACE_BASE_IDS) {
      const revisionId = `${baseId}${REVISION_SUFFIX}`;
      const seated = studioVrmHeadwearSurfaceSocket(baseId, "head", socket);
      expect(seated, baseId).not.toBeNull();
      expect(studioVrmHeadwearSurfaceSocket(revisionId, "head", socket), revisionId).toEqual(seated);
      // 부착 해석기도 머리 본 기본점이 아니라 그 안착점에 앵커를 놓는다.
      const attachment = resolvePropAttachment(propDefById(revisionId)!, createPropInstance(revisionId, `seat-${baseId}`)!, metrics);
      expect(new Vector3(...attachment.socketPosition).distanceTo(new Vector3(...seated!.position)), revisionId).toBeLessThan(1e-9);
      expect(attachment.socketSource).toBe("measured");
    }
    for (const baseId of FACE_SOCKET_BASE_IDS) {
      const revisionId = `${baseId}${REVISION_SUFFIX}`;
      expect(propDefById(revisionId)?.wearSocket, revisionId).toBe("face");
      expect(studioVrmHeadwearSurfaceSocket(revisionId, "head", socket), revisionId).toBeNull();
    }
    expect(studioVrmHeadwearSurfaceSocket("cap_painted_v1", "head", socket)).toBeNull();

    const cap = resolveStudioVrmHeadwearCrownCompression("surgicalCap_painted_v1", "head", 1);
    expect(cap.active).toBe(true);
    expect(cap).toEqual(resolveStudioVrmHeadwearCrownCompression("surgicalCap", "head", 1));
    expect(resolveStudioVrmHeadwearCrownCompression("surgicalCap_painted_v1", "neck", 1).active).toBe(false);
    expect(resolveStudioVrmHeadwearCrownCompression("crown_painted_v1", "head", 1).active).toBe(false);
  });

  it("시각 QA 판정과 신규 선택 정책이 일치한다", () => {
    for (const asset of manifest.assets) {
      expect(asset.qa, asset.id).not.toBeNull();
      expect(asset.qa!.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
      expect(asset.qa!.method).toContain("Chromium");
      expect(isStudioVrmPropSelectable(asset.id), asset.id).toBe(asset.qa!.verdict === "selectable");
      if (asset.qa!.verdict === "quarantined") expect(studioVrmPropQualityNotice(asset.id)).not.toBeNull();
      // 절차형 원본은 형상이 그대로라 신규 선택 격리와 그 사유도 그대로 남는다.
      expect(isStudioVrmPropSelectable(asset.basePropId), asset.basePropId).toBe(false);
      expect(studioVrmPropQualityNotice(asset.basePropId), asset.basePropId).not.toBeNull();
    }
  });

  it("3D 삽입 목록에서 Meshy 매니페스트에 있는 26종을 AI 생성 에셋으로 표시한다", () => {
    expect(manifest.rights.aiGenerated).toBe(true);
    const flagged = listStudioObjectInsertItems().filter((item) => item.aiGenerated && item.assetUrl?.startsWith(`${PACK_URL}/`));
    expect(flagged.map((item) => item.sourceId).sort()).toEqual(manifest.assets.map(({ id }) => id).sort());
    expect(flagged.every((item) => item.kind === "vrm-prop" && item.assetUrl?.startsWith(`${PACK_URL}/`))).toBe(true);
  });

  it("브라우저 요청은 커밋된 바이트의 해시로 내용 주소화된다", () => {
    expect(Object.isFrozen(STUDIO_VRM_PAINTED_PROP_ASSET_REVISIONS)).toBe(true);
    expect(Object.keys(STUDIO_VRM_PAINTED_PROP_ASSET_REVISIONS)).toHaveLength(manifest.assets.length);
    for (const asset of manifest.assets) {
      const url = `${PACK_URL}/${asset.file}`;
      expect(STUDIO_VRM_PAINTED_PROP_ASSET_REVISIONS[url]).toBe(asset.sha256);
      expect(studioVrmPropAssetRequestUrl(url)).toBe(`${url}?v=${asset.sha256}`);
    }
  });

  it("프롭 런타임이 팩 폴더의 GLB를 first-party 경로로 받아들이고 이웃 경로는 읽기 전에 거부한다", async () => {
    const loadRoot = vi.fn(async () => new Group());
    const runtime = createStudioVrmPropAssetRuntime({
      loadRoot,
      cloneRoot: async (root) => root.clone(true),
      disposeRoot: vi.fn(),
      scheduleCleanup: (callback) => queueMicrotask(callback),
    });
    for (const asset of manifest.assets) {
      const lease = await runtime.acquire(asset.id, propDefById(asset.id)!.geometrySource as PropGltfGeometrySource);
      expect(loadRoot).toHaveBeenLastCalledWith(`${PACK_URL}/${asset.file}`, expect.any(AbortSignal));
      lease.release();
    }
    expect(loadRoot).toHaveBeenCalledTimes(manifest.assets.length);
    for (const url of [
      `${PACK_URL}/nested/painted_longsword.glb`,
      `${PACK_URL}/../painted_longsword.glb`,
      `${PACK_URL}/painted_longsword.glb?v=1`,
      "/assets/3d/meshy-painted-v2/painted_longsword.glb",
      "/assets/3d/environments/painted_longsword.glb",
    ]) {
      await expect(runtime.acquire("sword_painted_v1", { kind: "gltf", url } as PropGltfGeometrySource)).rejects.toThrow("Unsupported VRM prop GLTF URL");
    }
    expect(loadRoot).toHaveBeenCalledTimes(manifest.assets.length);
  });

  it.each(manifest.assets)("$id: 캐릭터 장면의 이름 기반 패스가 절차형 원본처럼 소품으로만 읽는다", async (asset) => {
    const runtime = createStudioVrmPropAssetRuntime({
      loadRoot: async () => (await new GLTFLoader().parseAsync(geometryOnlyGlb(bytesOf(asset)), "")).scene,
      cloneRoot: cloneStudioVrmPropAssetRoot,
      disposeRoot: disposeStudioVrmPropAssetRoot,
      scheduleCleanup: (callback) => queueMicrotask(callback),
    });
    const lease = await runtime.acquire(asset.id, propDefById(asset.id)!.geometrySource as PropGltfGeometrySource);
    const base = propDefById(asset.basePropId)!;
    const procedural = buildPropObject(
      THREE as unknown as Parameters<typeof buildPropObject>[0], base, base.defaultColor,
    ) as unknown as Object3D;
    expect(lease.object.name).toBe(`prop:${asset.id}`);
    expect(procedural.name).toBe(`prop:${asset.basePropId}`);

    const painted = characterSceneReading(lease.object, asset.id);
    const original = characterSceneReading(procedural, asset.basePropId);
    // GLB의 내보내기 이름(`painted_flower_hairpin` 등)이 남으면 머리핀이 헤어로, 안대가 홍채로, 고양이 귀가 피부로 읽힌다.
    // 외곽선 이름에는 소품 ID가 들어가므로(`hairpin_painted_v1:outline`) 셰이퍼 VRoid 헤어는 이름이 아니라
    // 소품 부착 여부로 건너뛰어야 한다.
    expect(painted).toMatchObject({
      bodyNames: [""], bodyMaterials: ["prop-mtoon"], outlineNames: [`${asset.id}:outline`],
      recolored: 0, replaceableHair: 0, shaperHairHidden: 0, costumeBodies: 0, eyeDraws: 0,
    });
    // 외곽선 이름에 들어가는 소품 ID만 다르고, 그 밖에는 원본과 똑같이 읽힌다.
    expect({ ...painted, outlineNames: [`${asset.basePropId}:outline`] }).toEqual(original);
    lease.release();
  });

  it("내보내기 이름은 이 팩의 캐시 원본에서만 지우고 다른 팩의 이름은 그대로 둔다", async () => {
    const runtime = createStudioVrmPropAssetRuntime({
      loadRoot: async () => {
        const root = new Group();
        root.name = "Scene";
        const material = new MeshStandardMaterial();
        material.name = "painted_flower_hairpin_painted";
        const mesh = new Mesh(new BoxGeometry(0.01, 0.01, 0.01), material);
        mesh.name = "painted_flower_hairpin";
        root.add(mesh);
        return root;
      },
      cloneRoot: cloneStudioVrmPropAssetRoot,
      disposeRoot: disposeStudioVrmPropAssetRoot,
      scheduleCleanup: (callback) => queueMicrotask(callback),
    });
    const namesOf = (object: Object3D) => {
      const names: string[] = [];
      object.traverse((node) => {
        names.push(node.name);
        const material = (node as Mesh).material as Material | undefined;
        if (material) names.push(material.name);
      });
      return names;
    };
    const acquire = (id: string) => runtime.acquire(id, propDefById(id)!.geometrySource as PropGltfGeometrySource);
    // 구조 복제본은 노드 이름을 복사하고 재질을 공유하므로, 같은 캐시 원본에서 나온 둘째 복제본도 깨끗해야 한다.
    const leases = [await acquire("hairpin_painted_v1"), await acquire("hairpin_painted_v1")];
    for (const lease of leases) expect(namesOf(lease.object)).toEqual(["prop:hairpin_painted_v1", "", ""]);
    // 기존 팩은 이름을 읽는 곳이 있다(스마트폰은 재질 이름 `PhoneV2_AnodizedBody`로 틴트 대상을 고른다).
    for (const id of ["smartphone", "blender_fox_mask_v8"]) {
      const lease = await acquire(id);
      expect(namesOf(lease.object), id).toEqual([`prop:${id}`, "painted_flower_hairpin", "painted_flower_hairpin_painted"]);
      leases.push(lease);
    }
    for (const lease of leases) lease.release();
  });
});
