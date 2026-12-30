import { isStudioHumanoidBoneName, STUDIO_HUMANOID_BONE_NAMES } from "./humanoid-bones";
import type { PoseBoneMap, Vec3 } from "./studio-vrm-pose-preset";
import {
  multiplyRotation,
  REST_ROTATION,
  rigRotation,
  sampleRotation,
  unitRotation,
  type VrmaRotation,
  type VrmaRotationTrack,
} from "./studio-vrm-vrma-rotation";

const GLB_MAGIC = 0x46546c67; // glTF
const GLB_CHUNK_JSON = 0x4e4f534a;
const GLB_CHUNK_BIN = 0x004e4942;
const FLOAT = 5126;
const MAX_BYTES = 32 * 1024 * 1024;
const MAX_METADATA_BYTES = 4 * 1024 * 1024;
// 뷰와 접근자를 여러 관절에서 다시 참조해도 읽는 회전 행 수와 탐색 막대 크기는 제한한다.
const MAX_ROTATION_ROWS = MAX_BYTES / 16;
const MAX_TIMES = 200_000;

/** 모션을 읽지 못한 까닭. 문구는 studio-vrm-canvas-drop-i18n.ts에서 정한다. */
export type StudioVrmaDropErrorId =
  | "format"
  | "header"
  | "truncated"
  | "noMetadata"
  | "brokenMetadata"
  | "noHumanoid"
  | "noKeyframes";

type MotionFailure = { readonly ok: false; readonly errorId: StudioVrmaDropErrorId };

export type StudioVrmaDropParseResult =
  | { readonly ok: true; readonly bones: PoseBoneMap; readonly boneCount: number }
  | MotionFailure;

export interface StudioVrmaMotionClip {
  /** 첫 회전 키가 0초다. 원본 영상의 시작 시각과 위치 이동은 반영하지 않는다. */
  readonly duration: number;
  readonly times: readonly number[];
  readonly sample: (seconds: number) => Map<string, VrmaRotation>;
}

export type StudioVrmaMotionResult =
  | { readonly ok: true; readonly clip: StudioVrmaMotionClip }
  | MotionFailure;

class VrmaReadError extends Error {
  constructor(readonly errorId: StudioVrmaDropErrorId) {
    super(errorId);
  }
}

function reject(errorId: StudioVrmaDropErrorId = "brokenMetadata"): never {
  throw new VrmaReadError(errorId);
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function object(value: unknown, reason?: StudioVrmaDropErrorId): JsonObject {
  return isObject(value) ? value : reject(reason);
}

function list(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : reject();
}

function index(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : reject();
}

function readGlb(bytes: Uint8Array) {
  if (bytes.byteLength < 20 || bytes.byteLength > MAX_BYTES) reject("format");
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (data.getUint32(0, true) !== GLB_MAGIC || data.getUint32(4, true) !== 2) reject("header");
  const length = data.getUint32(8, true);
  if (length !== bytes.byteLength) reject(length > bytes.byteLength ? "truncated" : "header");

  let json: Uint8Array | undefined;
  let binary: Uint8Array | undefined;
  let cursor = 12;
  while (cursor < length) {
    if (cursor + 8 > length) reject("truncated");
    const size = data.getUint32(cursor, true);
    const type = data.getUint32(cursor + 4, true);
    const start = cursor + 8;
    const end = start + size;
    if (end > length) reject("truncated");
    if (size % 4 !== 0) reject();
    if (cursor === 12 && type !== GLB_CHUNK_JSON) reject("noMetadata");
    if (type === GLB_CHUNK_JSON) {
      if (json || size > MAX_METADATA_BYTES) reject();
      json = bytes.subarray(start, end);
    } else if (type === GLB_CHUNK_BIN) {
      if (binary) reject();
      binary = bytes.subarray(start, end);
    }
    cursor = end;
  }
  if (!json) reject("noMetadata");
  const doc = object(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json)));
  if (doc.asset !== undefined && object(doc.asset).version !== "2.0") reject("header");
  if (doc.buffers !== undefined) {
    const buffers = list(doc.buffers);
    const buffer = object(buffers[0]);
    const size = index(buffer.byteLength);
    // 본문 뒤의 GLB 정렬 바이트는 회전 데이터로 읽지 않는다. 외부 파일은 열지 않는다.
    if (buffers.length !== 1 || buffer.uri !== undefined || !binary) reject();
    if (size > binary.byteLength || binary.byteLength - size > 3) reject("truncated");
    binary = binary.subarray(0, size);
  }
  return { doc, binary };
}

/** glTF의 시간은 float32, 회전은 float32 또는 정규화된 8/16비트 정수다. */
function accessor(doc: JsonObject, binary: Uint8Array, id: unknown, kind: "SCALAR" | "VEC4") {
  const entry = object(list(doc.accessors)[index(id)]);
  const view = object(list(doc.bufferViews)[index(entry.bufferView)]);
  if (entry.type !== kind || entry.sparse !== undefined || view.buffer !== 0) reject();
  const component = entry.componentType;
  const float = component === FLOAT;
  const word = component === 5122 || component === 5123;
  const byte = component === 5120 || component === 5121;
  if (float ? entry.normalized !== undefined && entry.normalized !== false
    : kind !== "VEC4" || (!word && !byte) || entry.normalized !== true) reject();

  const count = index(entry.count);
  const size = float ? 4 : word ? 2 : 1;
  const width = (kind === "SCALAR" ? 1 : 4) * size;
  const start = view.byteOffset === undefined ? 0 : index(view.byteOffset);
  const length = index(view.byteLength);
  const offset = entry.byteOffset === undefined ? 0 : index(entry.byteOffset);
  const stride = view.byteStride === undefined ? width : index(view.byteStride);
  if (count < 1 || count > MAX_ROTATION_ROWS || stride < width || stride > 252 || stride % 4 !== 0
    || start % size !== 0 || offset % size !== 0 || start + length > binary.byteLength
    || offset + (count - 1) * stride + width > length) reject();
  const data = new DataView(binary.buffer, binary.byteOffset + start + offset, length - offset);
  function read(row: number, column = 0): number {
    const address = row * stride + column * size;
    switch (component) {
      case 5120: return Math.max(-1, data.getInt8(address) / 127);
      case 5121: return data.getUint8(address) / 255;
      case 5122: return Math.max(-1, data.getInt16(address, true) / 32767);
      case 5123: return data.getUint16(address, true) / 65535;
      default: return data.getFloat32(address, true);
    }
  }
  return { count, read };
}

function nodeRotation(node: JsonObject): VrmaRotation {
  // 회전 키를 갖는 glTF 노드는 행렬이 아닌 TRS로 표현한다.
  if (node.matrix !== undefined) reject();
  if (node.rotation === undefined) return REST_ROTATION;
  const q = list(node.rotation);
  if (q.length !== 4) reject();
  const [x, y, z, w] = q;
  if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number" || typeof w !== "number") reject();
  return unitRotation([x, y, z, w]);
}

function readRig(doc: JsonObject) {
  const extension = object(object(doc.extensions, "noHumanoid").VRMC_vrm_animation, "noHumanoid");
  const bones = object(object(extension.humanoid, "noHumanoid").humanBones, "noHumanoid");
  const nodes = list(doc.nodes);
  if (nodes.length > 65_536) reject();
  const names = new Map<number, string>();
  for (const name of STUDIO_HUMANOID_BONE_NAMES) {
    if (bones[name] === undefined) continue;
    const id = index(object(bones[name]).node);
    if (id >= nodes.length || names.has(id)) reject();
    names.set(id, name);
  }
  if (!names.size) reject("noHumanoid");

  // 휴머노이드에 등록되지 않은 중간 노드도 자식의 기본 좌표축에 영향을 준다.
  const parents = new Int32Array(nodes.length).fill(-1);
  const children = nodes.map((raw, id) => {
    const node = object(raw);
    if (node.children === undefined) return [];
    return list(node.children).map(child => {
      const target = index(child);
      if (target >= nodes.length || parents[target] !== -1) reject();
      parents[target] = id;
      return target;
    });
  });
  const order = nodes.map((_, id) => id).filter(id => parents[id] === -1);
  const world: VrmaRotation[] = [];
  const parentRest = (id: number) => parents[id] < 0 ? REST_ROTATION : world[parents[id]];
  for (const id of order) {
    const local = nodeRotation(object(nodes[id]));
    world[id] = unitRotation(multiplyRotation(parentRest(id), local));
    for (const child of children[id]) order.push(child);
  }
  if (order.length !== nodes.length) reject();
  return { nodes, names, world, parentRest };
}

interface BoneMotion {
  readonly name: string;
  readonly parentRest: VrmaRotation;
  readonly worldRest: VrmaRotation;
  readonly track?: VrmaRotationTrack;
}

function readMotion(doc: JsonObject, binary: Uint8Array | undefined): StudioVrmaMotionClip {
  const rig = readRig(doc);
  if (doc.animations === undefined || !binary) reject("noKeyframes");
  const first = list(doc.animations)[0];
  if (!first) reject("noKeyframes");
  const animation = object(first);
  const samplers = list(animation.samplers);
  const channels = list(animation.channels);
  const tracks = new Map<number, VrmaRotationTrack>();
  const axes = new Map<number, Float32Array>();
  const timeline = new Set<number>();
  let remaining = MAX_ROTATION_ROWS;
  for (const raw of channels) {
    const channel = object(raw);
    const target = object(channel.target);
    if (target.path !== "rotation") continue;
    const id = index(target.node);
    if (!rig.names.has(id)) continue;
    if (tracks.has(id)) reject();
    const sampler = object(samplers[index(channel.sampler)]);
    const interpolation = sampler.interpolation === undefined ? "LINEAR" : sampler.interpolation;
    if (interpolation !== "LINEAR" && interpolation !== "STEP" && interpolation !== "CUBICSPLINE") reject();
    const output = accessor(doc, binary, sampler.output, "VEC4");
    remaining -= output.count;
    if (remaining < 0) reject();
    const cubic = interpolation === "CUBICSPLINE";
    const keyCount = cubic ? output.count / 3 : output.count;
    if (!Number.isInteger(keyCount) || keyCount > MAX_TIMES) reject();

    // 시간 접근자가 따로 없는 한 자세는 시각에 관계없이 같은 회전을 쓴다.
    let times: Float32Array;
    if (keyCount === 1 && (sampler.input === undefined || sampler.input === sampler.output)) {
      times = new Float32Array([0]);
      timeline.add(0);
    } else {
      const inputId = index(sampler.input);
      const shared = axes.get(inputId);
      if (shared) {
        times = shared;
      } else {
        const input = accessor(doc, binary, inputId, "SCALAR");
        if (input.count !== keyCount) reject();
        times = new Float32Array(input.count);
        for (let i = 0; i < times.length; i++) {
          const seconds = input.read(i);
          if (!Number.isFinite(seconds) || seconds < 0 || (i > 0 && seconds <= times[i - 1])) reject();
          times[i] = seconds;
          timeline.add(seconds);
          if (timeline.size > MAX_TIMES) reject();
        }
        axes.set(inputId, times);
      }
      if (times.length !== keyCount) reject();
    }

    const row = (i: number): VrmaRotation => [output.read(i), output.read(i, 1), output.read(i, 2), output.read(i, 3)];
    for (let i = 0; i < output.count; i++) {
      const [x, y, z, w] = row(i);
      const normSquared = x * x + y * y + z * z + w * w;
      if (!Number.isFinite(normSquared) || ((!cubic || i % 3 === 1) && normSquared < 1e-12)) reject();
    }
    tracks.set(id, { times, interpolation, row });
  }
  if (!tracks.size) reject("noKeyframes");
  const motion: BoneMotion[] = [];
  for (const [id, name] of rig.names) {
    const track = tracks.get(id);
    // 명시적으로 기본 회전이 있는 고정 관절은 정규화한 기본 자세(회전 없음)로 유지한다.
    if (!track && object(rig.nodes[id]).rotation === undefined) continue;
    motion.push({ name, parentRest: rig.parentRest(id), worldRest: rig.world[id], track });
  }

  const original = [...timeline].sort((a, b) => a - b);
  const start = original[0];
  const times = Object.freeze(original.map(seconds => seconds - start));
  const duration = times[times.length - 1];
  return {
    times, duration,
    sample(seconds) {
      const time = start + (Number.isNaN(seconds) ? 0 : Math.min(duration, Math.max(0, seconds)));
      const pose = new Map<string, VrmaRotation>();
      for (const { name, parentRest, worldRest, track } of motion) {
        pose.set(name, track ? rigRotation(parentRest, sampleRotation(track, time), worldRest) : [...REST_ROTATION]);
      }
      return pose;
    },
  };
}

/** 로컬 .vrma의 첫 번째 애니메이션을 읽는다. 파일 안의 URI를 따라가거나 모델을 불러오지 않는다. */
export async function parseStudioVrmaMotion(file: File): Promise<StudioVrmaMotionResult> {
  try {
    if (file.size > MAX_BYTES) reject("format");
    const { doc, binary } = readGlb(new Uint8Array(await file.arrayBuffer()));
    return { ok: true, clip: readMotion(doc, binary) };
  } catch (error) {
    return { ok: false, errorId: error instanceof VrmaReadError ? error.errorId : "brokenMetadata" };
  }
}

/** 정규화한 회전을 기존 원고 포즈가 쓰는 XYZ 오일러 각도(라디안)로 변환한다. */
function quaternionToEulerXyz([x, y, z, w]: VrmaRotation): Vec3 {
  const m13 = Math.max(-1, Math.min(1, 2 * (x * z + y * w)));
  const singular = Math.abs(m13) >= 0.9999999;
  const rx = singular ? Math.atan2(2 * (y * z + x * w), 1 - 2 * (x * x + z * z))
    : Math.atan2(2 * (x * w - y * z), 1 - 2 * (x * x + y * y));
  const ry = Math.asin(m13);
  const rz = singular ? 0 : Math.atan2(2 * (z * w - x * y), 1 - 2 * (y * y + z * z));
  return [rx || 0, ry || 0, rz || 0];
}

/** 캔버스에 끌어 놓은 모션도 시간 선택기와 같은 리더의 첫 자세를 쓴다. */
export async function parseStudioVrmaFirstFramePose(file: File): Promise<StudioVrmaDropParseResult> {
  const parsed = await parseStudioVrmaMotion(file);
  if (!parsed.ok) return parsed;
  const pose = parsed.clip.sample(0);
  const bones: PoseBoneMap = {};
  for (const [name, rotation] of pose) {
    if (isStudioHumanoidBoneName(name)) bones[name] = { rotation: quaternionToEulerXyz(rotation) };
  }
  return { ok: true, bones, boneCount: pose.size };
}
