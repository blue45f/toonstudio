/**
 * 고정 36바이트 바이너리 공간 포즈 데이터그램(`TSSP`) 코덱과 순서 필터.
 *
 * 카메라 궤도(`camera-orbit`)·기즈모 변환(`gizmo-transform`)·조명 리깅(`light-rig`)의
 * 휘발성 공간 상태를 JSON 파싱·힙 할당 없이 36바이트 고정 와이어 패킷으로 송수신한다.
 *
 * 와이어 레이아웃(Big-Endian, 총 36바이트):
 * - [0..4]   magic "TSSP" (0x54, 0x53, 0x53, 0x50)
 * - [4]      kind u8 (0 = camera-orbit, 1 = gizmo-transform, 2 = light-rig, 3 = vrm-joint-pose)
 * - [5]      flags u8 (bits 0..1 = 생략한 최대 절대값 쿼터니언 축 0..3, bits 2..7 = 0)
 * - [6..8]   crc16 u16 (CRC-16/CCITT-FALSE, [0..6] + [8..36] 대상)
 * - [8..12]  actorId u32
 * - [12..16] sequence u32
 * - [16..28] position (x, y, z: 3×float32)
 * - [28..34] 단위 쿼터니언 3축 압축(3×int16, ±1/√2 범위를 ±32767로 양자화)
 * - [34..36] scalarParam u16 (카메라 FOV*100, 엔티티 태그, 조도, 또는 VRM 아바타10b|본6b)
 */

export const STUDIO_SPATIAL_POSE_DATAGRAM_BYTES = 36 as const;
export const STUDIO_SPATIAL_POSE_MAGIC_0 = 0x54; // 'T'
export const STUDIO_SPATIAL_POSE_MAGIC_1 = 0x53; // 'S'
export const STUDIO_SPATIAL_POSE_MAGIC_2 = 0x53; // 'S'
export const STUDIO_SPATIAL_POSE_MAGIC_3 = 0x50; // 'P'
export const STUDIO_SPATIAL_POSE_MAX_TRACKED_ACTORS = 256 as const;
export const STUDIO_VRM_JOINT_POSE_AVATAR_TAG_MASK = 0x3ff as const;
export const STUDIO_VRM_JOINT_POSE_BONE_INDEX_MASK = 0x3f as const;

const QUAT_QUANTIZE_MAX = 32_767;
const INV_SQRT2 = Math.SQRT1_2;
const QUAT_MIN_NORM_SQ = 1e-24;
const U32_MAX = 0xffff_ffff;
const U16_MAX = 0xffff;
const U32_HALF_WINDOW = 0x8000_0000;

export type StudioSpatialPoseKind =
  | "camera-orbit"
  | "gizmo-transform"
  | "light-rig"
  | "vrm-joint-pose";

export interface StudioVrmJointPoseScalarParts {
  readonly avatarTag: number;
  readonly humanoidBoneIndex: number;
}

export interface StudioSpatialPoseVector3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface StudioSpatialPoseQuaternion {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface StudioSpatialPoseDatagram {
  readonly kind: StudioSpatialPoseKind;
  readonly actorId: number;
  readonly sequence: number;
  readonly position: StudioSpatialPoseVector3;
  readonly quaternion: StudioSpatialPoseQuaternion;
  readonly scalarParam: number;
}

const KIND_TO_CODE: Readonly<Record<StudioSpatialPoseKind, number>> = {
  "camera-orbit": 0,
  "gizmo-transform": 1,
  "light-rig": 2,
  "vrm-joint-pose": 3,
};
const CODE_TO_KIND: readonly StudioSpatialPoseKind[] = [
  "camera-orbit",
  "gizmo-transform",
  "light-rig",
  "vrm-joint-pose",
];

/** 공간 포즈 종류에 대응하는 와이어 코드(`0..=3`)를 반환한다. */
export function getStudioSpatialPoseKindCode(kind: StudioSpatialPoseKind): number | undefined {
  return KIND_TO_CODE[kind];
}

/**
 * 10비트 아바타 태그(`0..=1023`)와 6비트 VRM 휴머노이드 본 인덱스(`0..=63`)를
 * 16비트 `scalarParam`에 비트 패킹한다(`(avatarTag10 << 6) | humanoidBoneIndex6`).
 */
export function packVrmJointPoseScalarParam(
  avatarTag10: number,
  humanoidBoneIndex6: number,
): number {
  const tag = (Number.isFinite(avatarTag10) ? Math.trunc(avatarTag10) : 0) & STUDIO_VRM_JOINT_POSE_AVATAR_TAG_MASK;
  const bone = (Number.isFinite(humanoidBoneIndex6) ? Math.trunc(humanoidBoneIndex6) : 0) & STUDIO_VRM_JOINT_POSE_BONE_INDEX_MASK;
  return ((tag << 6) | bone) & U16_MAX;
}

/** 16비트 `scalarParam`에서 10비트 아바타 태그와 6비트 VRM 휴머노이드 본 인덱스를 복원한다. */
export function unpackVrmJointPoseScalarParam(
  scalarParam: number,
): StudioVrmJointPoseScalarParts {
  const packed = (Number.isFinite(scalarParam) ? Math.trunc(scalarParam) : 0) & U16_MAX;
  return {
    avatarTag: (packed >>> 6) & STUDIO_VRM_JOINT_POSE_AVATAR_TAG_MASK,
    humanoidBoneIndex: packed & STUDIO_VRM_JOINT_POSE_BONE_INDEX_MASK,
  };
}

const CRC16_TABLE = (() => {
  const table = new Uint16Array(256);
  for (let byte = 0; byte < 256; byte += 1) {
    let crc = byte << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
    table[byte] = crc;
  }
  return table;
})();

function computeDatagramCrc16(bytes: Uint8Array): number {
  let crc = 0xffff;
  for (let i = 0; i < 6; i += 1) {
    crc = ((crc << 8) ^ CRC16_TABLE[((crc >>> 8) ^ bytes[i]!) & 0xff]!) & 0xffff;
  }
  for (let i = 8; i < STUDIO_SPATIAL_POSE_DATAGRAM_BYTES; i += 1) {
    crc = ((crc << 8) ^ CRC16_TABLE[((crc >>> 8) ^ bytes[i]!) & 0xff]!) & 0xffff;
  }
  return crc;
}

function assertU32(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0 || value > U32_MAX) {
    throw new RangeError(`Spatial pose ${label} must be an unsigned 32-bit integer.`);
  }
  return value >>> 0;
}

function assertFiniteFloat32(value: number, label: string): number {
  if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value))) {
    throw new RangeError(`Spatial pose ${label} must be a finite float32.`);
  }
  return value;
}

function quantizeQuatComponent(component: number): number {
  const clamped = Math.max(-INV_SQRT2, Math.min(INV_SQRT2, component));
  return Math.round((clamped / INV_SQRT2) * QUAT_QUANTIZE_MAX);
}

/** 4바이트 매직(`TSSP`)과 정확한 36바이트 길이만 O(1)로 확인한다. */
export function isStudioSpatialPoseDatagram(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength === STUDIO_SPATIAL_POSE_DATAGRAM_BYTES &&
    bytes[0] === STUDIO_SPATIAL_POSE_MAGIC_0 &&
    bytes[1] === STUDIO_SPATIAL_POSE_MAGIC_1 &&
    bytes[2] === STUDIO_SPATIAL_POSE_MAGIC_2 &&
    bytes[3] === STUDIO_SPATIAL_POSE_MAGIC_3
  );
}

/**
 * 공간 포즈를 고정 36바이트 `TSSP` 바이너리 데이터그램으로 인코딩한다.
 * `out`으로 36바이트 버퍼를 넘기면 힙 할당 없이 제자리에서 기록한다.
 */
export function encodeStudioSpatialPoseDatagram(
  pose: StudioSpatialPoseDatagram,
  out?: Uint8Array,
): Uint8Array {
  const kindCode = KIND_TO_CODE[pose.kind];
  if (kindCode === undefined) {
    throw new RangeError(`Unsupported spatial pose kind: ${String(pose.kind)}`);
  }
  const actorId = assertU32(pose.actorId, "actorId");
  const sequence = assertU32(pose.sequence, "sequence");
  const px = assertFiniteFloat32(pose.position.x, "position.x");
  const py = assertFiniteFloat32(pose.position.y, "position.y");
  const pz = assertFiniteFloat32(pose.position.z, "position.z");

  const { x: qx, y: qy, z: qz, w: qw } = pose.quaternion;
  if (!Number.isFinite(qx) || !Number.isFinite(qy) || !Number.isFinite(qz) || !Number.isFinite(qw)) {
    throw new RangeError("Spatial pose quaternion components must be finite.");
  }
  const normSq = qx * qx + qy * qy + qz * qz + qw * qw;
  if (normSq <= QUAT_MIN_NORM_SQ) {
    throw new RangeError("Spatial pose quaternion must have non-zero norm.");
  }
  if (!Number.isFinite(pose.scalarParam) || pose.scalarParam < 0 || pose.scalarParam > U16_MAX) {
    throw new RangeError("Spatial pose scalarParam must be within uint16 [0..65535].");
  }
  if (out !== undefined && out.byteLength !== STUDIO_SPATIAL_POSE_DATAGRAM_BYTES) {
    throw new RangeError(
      `Spatial pose output buffer must be exactly ${STUDIO_SPATIAL_POSE_DATAGRAM_BYTES} bytes.`,
    );
  }

  const invNorm = 1 / Math.sqrt(normSq);
  const c0 = qx * invNorm;
  const c1 = qy * invNorm;
  const c2 = qz * invNorm;
  const c3 = qw * invNorm;
  const a0 = Math.abs(c0);
  const a1 = Math.abs(c1);
  const a2 = Math.abs(c2);
  const a3 = Math.abs(c3);

  let dropIndex = 0;
  let maxAbs = a0;
  if (a1 > maxAbs) { maxAbs = a1; dropIndex = 1; }
  if (a2 > maxAbs) { maxAbs = a2; dropIndex = 2; }
  if (a3 > maxAbs) { dropIndex = 3; }

  const droppedValue = dropIndex === 0 ? c0 : dropIndex === 1 ? c1 : dropIndex === 2 ? c2 : c3;
  const sign = droppedValue < 0 ? -1 : 1;
  const qA = quantizeQuatComponent((dropIndex === 0 ? c1 : c0) * sign);
  const qB = quantizeQuatComponent((dropIndex <= 1 ? c2 : c1) * sign);
  const qC = quantizeQuatComponent((dropIndex <= 2 ? c3 : c2) * sign);

  const target = out ?? new Uint8Array(STUDIO_SPATIAL_POSE_DATAGRAM_BYTES);
  target[0] = STUDIO_SPATIAL_POSE_MAGIC_0;
  target[1] = STUDIO_SPATIAL_POSE_MAGIC_1;
  target[2] = STUDIO_SPATIAL_POSE_MAGIC_2;
  target[3] = STUDIO_SPATIAL_POSE_MAGIC_3;
  target[4] = kindCode;
  target[5] = dropIndex & 0x03;

  const view = new DataView(target.buffer, target.byteOffset, target.byteLength);
  view.setUint32(8, actorId, false);
  view.setUint32(12, sequence, false);
  view.setFloat32(16, px, false);
  view.setFloat32(20, py, false);
  view.setFloat32(24, pz, false);
  view.setInt16(28, qA, false);
  view.setInt16(30, qB, false);
  view.setInt16(32, qC, false);
  view.setUint16(34, Math.round(pose.scalarParam), false);
  view.setUint16(6, computeDatagramCrc16(target), false);
  return target;
}

/**
 * 36바이트 `TSSP` 데이터그램을 검증·디코딩한다.
 * 매직·길이·종류·예약 플래그·CRC16·유한 좌표·단위 쿼터니언 중 하나라도 어긋나면 `null`을 반환한다.
 */
export function decodeStudioSpatialPoseDatagram(
  bytes: Uint8Array,
): StudioSpatialPoseDatagram | null {
  if (!isStudioSpatialPoseDatagram(bytes)) return null;
  const kind = CODE_TO_KIND[bytes[4]!];
  const flags = bytes[5]!;
  if (kind === undefined || (flags & 0xfc) !== 0) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (computeDatagramCrc16(bytes) !== view.getUint16(6, false)) return null;

  const actorId = view.getUint32(8, false);
  const sequence = view.getUint32(12, false);
  const x = view.getFloat32(16, false);
  const y = view.getFloat32(20, false);
  const z = view.getFloat32(24, false);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;

  const rawA = view.getInt16(28, false);
  const rawB = view.getInt16(30, false);
  const rawC = view.getInt16(32, false);
  if (rawA < -QUAT_QUANTIZE_MAX || rawB < -QUAT_QUANTIZE_MAX || rawC < -QUAT_QUANTIZE_MAX) {
    return null;
  }

  const a = (rawA / QUAT_QUANTIZE_MAX) * INV_SQRT2;
  const b = (rawB / QUAT_QUANTIZE_MAX) * INV_SQRT2;
  const c = (rawC / QUAT_QUANTIZE_MAX) * INV_SQRT2;
  const sumSq = a * a + b * b + c * c;
  if (sumSq > 1) return null;
  const dropped = Math.sqrt(Math.max(0, 1 - sumSq));

  const dropIndex = flags & 0x03;
  const quaternion: StudioSpatialPoseQuaternion =
    dropIndex === 0
      ? { x: dropped, y: a, z: b, w: c }
      : dropIndex === 1
        ? { x: a, y: dropped, z: b, w: c }
        : dropIndex === 2
          ? { x: a, y: b, z: dropped, w: c }
          : { x: a, y: b, z: c, w: dropped };

  return {
    kind,
    actorId,
    sequence,
    position: { x, y, z },
    quaternion,
    scalarParam: view.getUint16(34, false),
  };
}

/**
 * 참여자(`actorId`)별 32비트 순환 시퀀스 필터.
 * 역순·지연·중복 데이터그램을 드롭하고 추적 참여자 수를 최대 256명(LRU)으로 제한한다.
 */
export class SpatialPoseSequenceWindow {
  private readonly maxActors: number;
  private readonly latestByActor = new Map<number, number>();

  constructor(maxActors: number = STUDIO_SPATIAL_POSE_MAX_TRACKED_ACTORS) {
    if (!Number.isInteger(maxActors) || maxActors < 1) {
      throw new RangeError("maxActors must be a positive integer.");
    }
    this.maxActors = Math.min(maxActors, STUDIO_SPATIAL_POSE_MAX_TRACKED_ACTORS);
  }

  get size(): number {
    return this.latestByActor.size;
  }

  getLastSequence(actorId: number): number | undefined {
    return this.latestByActor.get(actorId >>> 0);
  }

  accept(actorId: number, sequence: number): boolean {
    const actor = actorId >>> 0;
    const seq = sequence >>> 0;
    const previous = this.latestByActor.get(actor);
    if (previous !== undefined) {
      const delta = (seq - previous) >>> 0;
      if (delta === 0 || delta >= U32_HALF_WINDOW) return false;
      this.latestByActor.delete(actor);
      this.latestByActor.set(actor, seq);
      return true;
    }
    if (this.latestByActor.size >= this.maxActors) {
      const oldestActor = this.latestByActor.keys().next().value;
      if (oldestActor !== undefined) this.latestByActor.delete(oldestActor);
    }
    this.latestByActor.set(actor, seq);
    return true;
  }

  reset(actorId?: number): void {
    if (actorId === undefined) {
      this.latestByActor.clear();
      return;
    }
    this.latestByActor.delete(actorId >>> 0);
  }
}
