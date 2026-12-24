import type { PoseBone, PoseBoneMap, Vec3 } from "./studio-vrm-poser-utils";

const GLB_MAGIC = 0x46546c67; // "glTF"
const GLB_VERSION_2 = 2;
const GLB_CHUNK_JSON = 0x4e4f534a; // "JSON"
const GLB_CHUNK_BIN = 0x004e4942; // "BIN\0"
const GLTF_COMPONENT_FLOAT = 5126;

/** 모션을 읽지 못한 까닭. 문구는 `studio-vrm-canvas-drop-i18n.ts`가 고른 언어로 붙인다. */
export type StudioVrmaDropErrorId =
  | "format"
  | "header"
  | "truncated"
  | "noMetadata"
  | "brokenMetadata"
  | "noHumanoid"
  | "noKeyframes";

export type StudioVrmaDropParseResult =
  | {
      readonly ok: true;
      readonly bones: PoseBoneMap;
      readonly boneCount: number;
    }
  | {
      readonly ok: false;
      readonly errorId: StudioVrmaDropErrorId;
    };

interface GltfNodeLike {
  readonly rotation?: readonly number[];
}

interface GltfAccessorLike {
  readonly bufferView?: number;
  readonly byteOffset?: number;
  readonly componentType?: number;
  readonly count?: number;
  readonly type?: string;
}

interface GltfBufferViewLike {
  readonly byteOffset?: number;
  readonly byteLength?: number;
  readonly byteStride?: number;
}

interface GltfAnimationChannelLike {
  readonly sampler?: number;
  readonly target?: {
    readonly node?: number;
    readonly path?: string;
  };
}

interface GltfAnimationSamplerLike {
  readonly output?: number;
}

interface GltfAnimationLike {
  readonly channels?: readonly GltfAnimationChannelLike[];
  readonly samplers?: readonly GltfAnimationSamplerLike[];
}

interface VrmaJsonDocument {
  readonly nodes?: readonly GltfNodeLike[];
  readonly accessors?: readonly GltfAccessorLike[];
  readonly bufferViews?: readonly GltfBufferViewLike[];
  readonly animations?: readonly GltfAnimationLike[];
  readonly extensions?: {
    readonly VRMC_vrm_animation?: {
      readonly humanoid?: {
        readonly humanBones?: Readonly<Record<string, { readonly node?: number }>>;
      };
    };
  };
}

function clampUnit(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

/** 단위 쿼터니언 `[x, y, z, w]`를 Three.js 기본 XYZ 오일러 각도(라디안)로 변환한다. */
function quaternionToEulerXyz(qx: number, qy: number, qz: number, qw: number): Vec3 | null {
  if (![qx, qy, qz, qw].every(Number.isFinite)) return null;
  const norm = Math.hypot(qx, qy, qz, qw);
  if (norm < 1e-6) return null;
  const x = qx / norm;
  const y = qy / norm;
  const z = qz / norm;
  const w = qw / norm;

  const m11 = 1 - 2 * (y * y + z * z);
  const m12 = 2 * (x * y - z * w);
  const m13 = 2 * (x * z + y * w);
  const m22 = 1 - 2 * (x * x + z * z);
  const m23 = 2 * (y * z - x * w);
  const m32 = 2 * (y * z + x * w);
  const m33 = 1 - 2 * (x * x + y * y);

  const ry = Math.asin(clampUnit(m13));
  let rx: number;
  let rz: number;
  if (Math.abs(m13) < 0.9999999) {
    rx = Math.atan2(-m23, m33);
    rz = Math.atan2(-m12, m11);
  } else {
    rx = Math.atan2(m32, m22);
    rz = 0;
  }
  return [rx === 0 ? 0 : rx, ry === 0 ? 0 : ry, rz === 0 ? 0 : rz];
}

function readFirstQuaternionFromAccessor(
  doc: VrmaJsonDocument,
  binChunk: Uint8Array | null,
  accessorIndex: number,
): readonly [number, number, number, number] | null {
  if (!binChunk) return null;
  const accessor = doc.accessors?.[accessorIndex];
  if (
    !accessor ||
    accessor.componentType !== GLTF_COMPONENT_FLOAT ||
    accessor.type !== "VEC4" ||
    typeof accessor.count !== "number" ||
    accessor.count < 1 ||
    typeof accessor.bufferView !== "number"
  ) {
    return null;
  }
  const view = doc.bufferViews?.[accessor.bufferView];
  if (!view) return null;
  const offset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  if (offset < 0 || offset + 16 > binChunk.byteLength) return null;
  const dv = new DataView(binChunk.buffer, binChunk.byteOffset + offset, 16);
  return [
    dv.getFloat32(0, true),
    dv.getFloat32(4, true),
    dv.getFloat32(8, true),
    dv.getFloat32(12, true),
  ];
}

/**
 * 끌어 놓은 `.vrma`(glTF 2.0 `VRMC_vrm_animation`) 파일에서 첫 프레임 휴머노이드 포즈를 추출한다.
 * 손상되었거나 `VRMC_vrm_animation` 확장이 없으면 예외를 던지지 않고 까닭의 이름을 돌려준다.
 */
export async function parseStudioVrmaFirstFramePose(file: File): Promise<StudioVrmaDropParseResult> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength < 20) {
    return {
      ok: false,
      errorId: "format",
    };
  }
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (header.getUint32(0, true) !== GLB_MAGIC || header.getUint32(4, true) !== GLB_VERSION_2) {
    return {
      ok: false,
      errorId: "header",
    };
  }
  const declaredLength = header.getUint32(8, true);
  if (declaredLength > bytes.byteLength) {
    return {
      ok: false,
      errorId: "truncated",
    };
  }

  let cursor = 12;
  let jsonBytes: Uint8Array | null = null;
  let binChunk: Uint8Array | null = null;
  while (cursor + 8 <= declaredLength) {
    const chunkLen = header.getUint32(cursor, true);
    const chunkType = header.getUint32(cursor + 4, true);
    const chunkStart = cursor + 8;
    const chunkEnd = chunkStart + chunkLen;
    if (chunkEnd > declaredLength) break;
    if (chunkType === GLB_CHUNK_JSON && !jsonBytes) {
      jsonBytes = bytes.subarray(chunkStart, chunkEnd);
    } else if (chunkType === GLB_CHUNK_BIN && !binChunk) {
      binChunk = bytes.subarray(chunkStart, chunkEnd);
    }
    cursor = chunkEnd;
  }

  if (!jsonBytes) {
    return {
      ok: false,
      errorId: "noMetadata",
    };
  }

  let doc: VrmaJsonDocument;
  try {
    doc = JSON.parse(new TextDecoder("utf-8").decode(jsonBytes)) as VrmaJsonDocument;
  } catch {
    return {
      ok: false,
      errorId: "brokenMetadata",
    };
  }

  const humanBones = doc.extensions?.VRMC_vrm_animation?.humanoid?.humanBones;
  if (!humanBones || typeof humanBones !== "object") {
    return {
      ok: false,
      errorId: "noHumanoid",
    };
  }

  const firstAnim = doc.animations?.[0];
  const animRotationByNode = new Map<number, readonly [number, number, number, number]>();
  if (firstAnim?.channels && firstAnim.samplers) {
    for (const channel of firstAnim.channels) {
      if (channel.target?.path !== "rotation" || typeof channel.target.node !== "number") continue;
      const sampler = typeof channel.sampler === "number" ? firstAnim.samplers[channel.sampler] : undefined;
      if (typeof sampler?.output !== "number") continue;
      const quat = readFirstQuaternionFromAccessor(doc, binChunk, sampler.output);
      if (quat) animRotationByNode.set(channel.target.node, quat);
    }
  }

  const bones: Record<string, PoseBone> = {};
  let boneCount = 0;
  for (const [boneName, mapping] of Object.entries(humanBones)) {
    const nodeIndex = mapping?.node;
    if (typeof nodeIndex !== "number") continue;
    const animQuat = animRotationByNode.get(nodeIndex);
    const nodeRot = doc.nodes?.[nodeIndex]?.rotation;
    const quat =
      animQuat ??
      (Array.isArray(nodeRot) && nodeRot.length === 4
        ? ([nodeRot[0]!, nodeRot[1]!, nodeRot[2]!, nodeRot[3]!] as const)
        : null);
    if (!quat) continue;
    const euler = quaternionToEulerXyz(quat[0], quat[1], quat[2], quat[3]);
    if (!euler) continue;
    bones[boneName] = { rotation: euler };
    boneCount += 1;
  }

  if (boneCount === 0) {
    return {
      ok: false,
      errorId: "noKeyframes",
    };
  }

  return { ok: true, bones: bones as PoseBoneMap, boneCount };
}
