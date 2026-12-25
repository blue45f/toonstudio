import { studioVrmExportError } from "./studio-vrm-export-error";
import type { StudioVrmExportGlbLayout } from "./studio-vrm-export-glb-container";
import type {
  StudioVrmExportExpressions,
  StudioVrmExportFirstPersonAnnotation,
  StudioVrmExportHumanoidBones,
  StudioVrmExportMeta,
  StudioVrmExportMToonParams,
  StudioVrmExportSpringBoneConfig,
} from "./studio-vrm-export-vrm-extension";
import type { StudioVrmExportLookAt } from "./studio-vrm-export-look-at";

/** Stable, version-free generator string. A timestamp here would break byte determinism. */
export const STUDIO_VRM_EXPORT_GENERATOR = "ToonStudio Studio VRM Exporter";

export const STUDIO_VRM_EXPORT_MAX_NODES = 4_096;
export const STUDIO_VRM_EXPORT_MAX_MESH_PRIMITIVES = 2_048;
export const STUDIO_VRM_EXPORT_MAX_VERTICES_PER_PRIMITIVE = 1_000_000;
export const STUDIO_VRM_EXPORT_MAX_MORPH_TARGETS_PER_MESH = 512;

const GLTF_ARRAY_BUFFER = 34962;
const GLTF_ELEMENT_ARRAY_BUFFER = 34963;
const COMPONENT_FLOAT = 5126;
const COMPONENT_UNSIGNED_SHORT = 5123;
const COMPONENT_UNSIGNED_INT = 5125;
const UNSIGNED_SHORT_LIMIT = 65_536;

export type StudioVrmExportImageMimeType = "image/png" | "image/jpeg" | "image/webp";
export type StudioVrmExportAlphaMode = "OPAQUE" | "MASK" | "BLEND";

type NumberSource = readonly number[] | Float32Array | Float64Array;
type IndexSource = readonly number[] | Uint8Array | Uint16Array | Uint32Array;

export interface StudioVrmExportNode {
  readonly name?: string;
  readonly translation?: readonly [number, number, number];
  /** XYZW quaternion, matching glTF node rotation order. */
  readonly rotation?: readonly [number, number, number, number];
  readonly scale?: readonly [number, number, number];
  readonly children?: readonly number[];
  readonly mesh?: number;
  readonly skin?: number;
}

export interface StudioVrmExportMorphTarget {
  readonly name?: string;
  readonly positions: NumberSource;
  readonly normals?: NumberSource;
}

export interface StudioVrmExportPrimitive {
  /** VEC3, three floats per vertex. Required — a primitive without POSITION is not exportable. */
  readonly positions: NumberSource;
  readonly normals?: NumberSource;
  /** VEC2 texture coordinates for TEXCOORD_0. */
  readonly uvs?: NumberSource;
  /** VEC4 unsigned-short joint indices for JOINTS_0. */
  readonly joints?: readonly number[] | Uint16Array;
  /** VEC4 float skin weights for WEIGHTS_0. */
  readonly weights?: NumberSource;
  readonly indices?: IndexSource;
  readonly material?: number;
  readonly targets?: readonly StudioVrmExportMorphTarget[];
}

export interface StudioVrmExportMesh {
  readonly name?: string;
  readonly primitives: readonly StudioVrmExportPrimitive[];
}

export interface StudioVrmExportSkin {
  readonly joints: readonly number[];
  readonly skeleton?: number;
  /** Column-major 4x4 matrices, 16 floats per joint. */
  readonly inverseBindMatrices?: NumberSource;
}

export interface StudioVrmExportImage {
  readonly name?: string;
  readonly mimeType: StudioVrmExportImageMimeType;
  readonly bytes: Uint8Array;
}

export interface StudioVrmExportSampler {
  readonly magFilter?: number;
  readonly minFilter?: number;
  readonly wrapS?: number;
  readonly wrapT?: number;
}

export interface StudioVrmExportTexture {
  readonly source: number;
  readonly sampler?: number;
}

export interface StudioVrmExportMaterial {
  readonly name?: string;
  readonly baseColorFactor?: readonly [number, number, number, number];
  readonly baseColorTexture?: number;
  readonly metallicFactor?: number;
  readonly roughnessFactor?: number;
  readonly emissiveFactor?: readonly [number, number, number];
  readonly alphaMode?: StudioVrmExportAlphaMode;
  readonly alphaCutoff?: number;
  readonly doubleSided?: boolean;
  readonly mtoon?: StudioVrmExportMToonParams;
}

export interface StudioVrmExportSceneSnapshot {
  readonly meta: StudioVrmExportMeta;
  readonly humanoidBones: StudioVrmExportHumanoidBones;
  readonly nodes: readonly StudioVrmExportNode[];
  /** Explicit scene roots. Defaults to every node that no other node lists as a child. */
  readonly roots?: readonly number[];
  readonly meshes?: readonly StudioVrmExportMesh[];
  readonly skins?: readonly StudioVrmExportSkin[];
  readonly materials?: readonly StudioVrmExportMaterial[];
  readonly textures?: readonly StudioVrmExportTexture[];
  readonly samplers?: readonly StudioVrmExportSampler[];
  readonly images?: readonly StudioVrmExportImage[];
  readonly expressions?: StudioVrmExportExpressions;
  readonly firstPerson?: readonly StudioVrmExportFirstPersonAnnotation[];
  /** `VRMC_vrm.lookAt`. 생략하면 시선을 정의하지 않는다(로더가 시선을 만들지 않는다). */
  readonly lookAt?: StudioVrmExportLookAt;
  readonly springBone?: StudioVrmExportSpringBoneConfig;
}

export interface StudioVrmExportStats {
  readonly nodes: number;
  readonly meshes: number;
  readonly primitives: number;
  readonly accessors: number;
  readonly bufferViews: number;
  readonly materials: number;
  readonly textures: number;
  readonly images: number;
  readonly skins: number;
  readonly morphTargets: number;
  readonly springs: number;
  readonly binByteLength: number;
  readonly extensionsUsed: readonly string[];
}

export interface StudioVrmExportPlan {
  readonly json: Record<string, unknown>;
  readonly binary: Uint8Array<ArrayBuffer>;
  readonly layout: StudioVrmExportGlbLayout;
  readonly stats: StudioVrmExportStats;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Runtime "this really is an object" guard that deliberately does **not** narrow the argument:
 * narrowing a typed snapshot field to `Record<string, unknown>` would erase the declared member
 * types the rest of the planner depends on.
 */
type ShapeFailureCode =
  | "invalid-snapshot"
  | "mesh-invalid"
  | "material-invalid"
  | "texture-invalid"
  | "image-invalid"
  | "skin-invalid"
  | "node-tree-invalid";

export function assertRecord(value: unknown, code: ShapeFailureCode): void {
  if (!isRecord(value)) throw studioVrmExportError(code);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isIndex(value: unknown, exclusiveMax: number): value is number {
  return (
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < exclusiveMax
  );
}

export function optionalName(value: unknown, code: "invalid-snapshot" | "material-invalid"): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw studioVrmExportError(code);
  const normalized = value.normalize("NFC").trim();
  return normalized.length > 0 ? normalized.slice(0, 256) : undefined;
}

export function readNumbers(source: unknown, code: "mesh-invalid" | "skin-invalid"): Float32Array {
  if (source instanceof Float32Array) return Float32Array.from(source);
  if (source instanceof Float64Array) return Float32Array.from(source);
  if (!Array.isArray(source)) throw studioVrmExportError(code);
  const result = new Float32Array(source.length);
  for (let index = 0; index < source.length; index += 1) {
    const value = source[index];
    if (!isFiniteNumber(value)) throw studioVrmExportError(code);
    result[index] = value;
  }
  return result;
}

function readIndices(source: unknown, vertexCount: number): Uint32Array {
  const typed =
    source instanceof Uint8Array || source instanceof Uint16Array || source instanceof Uint32Array
      ? source
      : Array.isArray(source)
        ? (source as readonly number[])
        : null;
  if (!typed) throw studioVrmExportError("mesh-invalid");
  const length = typed.length;
  const result = new Uint32Array(length);
  for (let index = 0; index < length; index += 1) {
    const value = typed[index];
    if (!isIndex(value, vertexCount)) throw studioVrmExportError("mesh-invalid");
    result[index] = value;
  }
  return result;
}

function readJoints(source: unknown, jointCount: number): Uint16Array {
  const typed =
    source instanceof Uint16Array ? source : Array.isArray(source) ? (source as readonly number[]) : null;
  if (!typed) throw studioVrmExportError("mesh-invalid");
  const result = new Uint16Array(typed.length);
  for (let index = 0; index < typed.length; index += 1) {
    const value = typed[index];
    if (!isIndex(value, Math.max(jointCount, 1))) throw studioVrmExportError("mesh-invalid");
    result[index] = value;
  }
  return result;
}

function float32Bytes(values: Float32Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(values.byteLength);
  const view = new DataView(bytes.buffer);
  // Explicit little-endian writes: glTF mandates LE and the host may be big-endian.
  for (let index = 0; index < values.length; index += 1) {
    view.setFloat32(index * 4, values[index] as number, true);
  }
  return bytes;
}

function uint16Bytes(values: Uint16Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(values.byteLength);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < values.length; index += 1) {
    view.setUint16(index * 2, values[index] as number, true);
  }
  return bytes;
}

function uint32Bytes(values: Uint32Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(values.byteLength);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < values.length; index += 1) {
    view.setUint32(index * 4, values[index] as number, true);
  }
  return bytes;
}

function componentMinMax(values: Float32Array, components: number): {
  readonly min: number[];
  readonly max: number[];
} {
  const min = new Array<number>(components).fill(Number.POSITIVE_INFINITY);
  const max = new Array<number>(components).fill(Number.NEGATIVE_INFINITY);
  for (let index = 0; index < values.length; index += 1) {
    const slot = index % components;
    const value = values[index] as number;
    if (value < (min[slot] as number)) min[slot] = value;
    if (value > (max[slot] as number)) max[slot] = value;
  }
  return { min, max };
}

export class GltfBufferPacker {
  private readonly chunks: Uint8Array[] = [];
  private cursor = 0;
  readonly bufferViews: Record<string, unknown>[] = [];
  readonly accessors: Record<string, unknown>[] = [];

  pushView(data: Uint8Array, target?: number): number {
    if (data.byteLength === 0) throw studioVrmExportError("accessor-empty");
    // Every view starts 4-byte aligned, which satisfies the alignment rule for every component
    // type glTF allows (1, 2 and 4 byte components) without per-accessor arithmetic.
    const padding = (4 - (this.cursor % 4)) % 4;
    if (padding > 0) {
      this.chunks.push(new Uint8Array(padding));
      this.cursor += padding;
    }
    const byteOffset = this.cursor;
    this.chunks.push(data);
    this.cursor += data.byteLength;
    const view: Record<string, unknown> = { buffer: 0, byteLength: data.byteLength };
    if (byteOffset > 0) view.byteOffset = byteOffset;
    if (target !== undefined) view.target = target;
    this.bufferViews.push(view);
    return this.bufferViews.length - 1;
  }

  pushAccessor(accessor: Record<string, unknown>): number {
    this.accessors.push(accessor);
    return this.accessors.length - 1;
  }

  get byteLength(): number {
    return this.cursor;
  }

  concat(): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(this.cursor);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }
}

export function pushFloatAccessor(
  packer: GltfBufferPacker,
  values: Float32Array,
  components: number,
  type: "VEC2" | "VEC3" | "VEC4" | "MAT4",
  options: { readonly target?: number; readonly withBounds?: boolean },
  code: "mesh-invalid" | "skin-invalid",
): number {
  if (values.length === 0 || values.length % components !== 0) {
    throw studioVrmExportError(values.length === 0 ? "accessor-empty" : code);
  }
  const count = values.length / components;
  const bufferView = packer.pushView(float32Bytes(values), options.target);
  const accessor: Record<string, unknown> = {
    bufferView,
    componentType: COMPONENT_FLOAT,
    count,
    type,
  };
  if (options.withBounds) {
    const bounds = componentMinMax(values, components);
    accessor.min = bounds.min;
    accessor.max = bounds.max;
  }
  return packer.pushAccessor(accessor);
}

export interface PlannedMesh {
  readonly def: Record<string, unknown>;
  readonly morphTargetCount: number;
  readonly primitiveCount: number;
}

export function planPrimitive(
  packer: GltfBufferPacker,
  primitive: StudioVrmExportPrimitive,
  materialCount: number,
  skinJointCount: number,
): { readonly def: Record<string, unknown>; readonly targetCount: number } {
  assertRecord(primitive, "mesh-invalid");
  const positions = readNumbers(primitive.positions, "mesh-invalid");
  if (positions.length === 0) throw studioVrmExportError("accessor-empty");
  if (positions.length % 3 !== 0) throw studioVrmExportError("accessor-length-mismatch");
  const vertexCount = positions.length / 3;
  if (vertexCount > STUDIO_VRM_EXPORT_MAX_VERTICES_PER_PRIMITIVE) {
    throw studioVrmExportError("mesh-invalid", { vertexCount });
  }

  const attributes: Record<string, number> = {
    POSITION: pushFloatAccessor(
      packer,
      positions,
      3,
      "VEC3",
      { target: GLTF_ARRAY_BUFFER, withBounds: true },
      "mesh-invalid",
    ),
  };

  if (primitive.normals !== undefined) {
    const normals = readNumbers(primitive.normals, "mesh-invalid");
    if (normals.length !== positions.length) throw studioVrmExportError("accessor-length-mismatch");
    attributes.NORMAL = pushFloatAccessor(
      packer,
      normals,
      3,
      "VEC3",
      { target: GLTF_ARRAY_BUFFER },
      "mesh-invalid",
    );
  }
  if (primitive.uvs !== undefined) {
    const uvs = readNumbers(primitive.uvs, "mesh-invalid");
    if (uvs.length !== vertexCount * 2) throw studioVrmExportError("accessor-length-mismatch");
    attributes.TEXCOORD_0 = pushFloatAccessor(
      packer,
      uvs,
      2,
      "VEC2",
      { target: GLTF_ARRAY_BUFFER },
      "mesh-invalid",
    );
  }
  if (primitive.joints !== undefined || primitive.weights !== undefined) {
    if (primitive.joints === undefined || primitive.weights === undefined) {
      throw studioVrmExportError("mesh-invalid");
    }
    const joints = readJoints(primitive.joints, skinJointCount);
    const weights = readNumbers(primitive.weights, "mesh-invalid");
    if (joints.length !== vertexCount * 4 || weights.length !== vertexCount * 4) {
      throw studioVrmExportError("accessor-length-mismatch");
    }
    const jointsView = packer.pushView(uint16Bytes(joints), GLTF_ARRAY_BUFFER);
    attributes.JOINTS_0 = packer.pushAccessor({
      bufferView: jointsView,
      componentType: COMPONENT_UNSIGNED_SHORT,
      count: vertexCount,
      type: "VEC4",
    });
    attributes.WEIGHTS_0 = pushFloatAccessor(
      packer,
      weights,
      4,
      "VEC4",
      { target: GLTF_ARRAY_BUFFER },
      "mesh-invalid",
    );
  }

  const def: Record<string, unknown> = { attributes };

  if (primitive.indices !== undefined) {
    const indices = readIndices(primitive.indices, vertexCount);
    if (indices.length === 0) throw studioVrmExportError("accessor-empty");
    if (indices.length % 3 !== 0) throw studioVrmExportError("accessor-length-mismatch");
    const useShort = vertexCount < UNSIGNED_SHORT_LIMIT;
    const bufferView = packer.pushView(
      useShort ? uint16Bytes(Uint16Array.from(indices)) : uint32Bytes(indices),
      GLTF_ELEMENT_ARRAY_BUFFER,
    );
    def.indices = packer.pushAccessor({
      bufferView,
      componentType: useShort ? COMPONENT_UNSIGNED_SHORT : COMPONENT_UNSIGNED_INT,
      count: indices.length,
      type: "SCALAR",
    });
  }

  if (primitive.material !== undefined) {
    if (!isIndex(primitive.material, materialCount)) throw studioVrmExportError("material-invalid");
    def.material = primitive.material;
  }

  let targetCount = 0;
  if (primitive.targets !== undefined) {
    if (!Array.isArray(primitive.targets)) throw studioVrmExportError("mesh-invalid");
    if (primitive.targets.length > STUDIO_VRM_EXPORT_MAX_MORPH_TARGETS_PER_MESH) {
      throw studioVrmExportError("mesh-invalid");
    }
    const targets = primitive.targets.map((target) => {
      assertRecord(target, "mesh-invalid");
      const targetPositions = readNumbers(target.positions, "mesh-invalid");
      if (targetPositions.length !== positions.length) {
        throw studioVrmExportError("accessor-length-mismatch");
      }
      const entry: Record<string, number> = {
        POSITION: pushFloatAccessor(
          packer,
          targetPositions,
          3,
          "VEC3",
          { target: GLTF_ARRAY_BUFFER, withBounds: true },
          "mesh-invalid",
        ),
      };
      if (target.normals !== undefined) {
        const targetNormals = readNumbers(target.normals, "mesh-invalid");
        if (targetNormals.length !== positions.length) {
          throw studioVrmExportError("accessor-length-mismatch");
        }
        entry.NORMAL = pushFloatAccessor(
          packer,
          targetNormals,
          3,
          "VEC3",
          { target: GLTF_ARRAY_BUFFER },
          "mesh-invalid",
        );
      }
      return entry;
    });
    if (targets.length > 0) {
      def.targets = targets;
      targetCount = targets.length;
    }
  }

  return { def, targetCount };
}
