/**
 * 3D 공간 포즈(`TSSP` 36바이트 바이너리 데이터그램) 송수신 리프 중재자.
 *
 * `bg3d/` 계층이 Three.js·Yjs·WebTransport·TSCR 스트림을 직접 import하지 않도록
 * `./studio-live-spatial-pose-datagram`만 의존한다.
 * - 송신: WebTransport 바이너리 싱크 우선(사전 할당 36바이트 스크래치 + 32비트 순환 시퀀스),
 *   미등록/실패 시 TSCR 퍼블리셔 폴백.
 * - 적응형 스로틀 & 16슬롯 평면 테이블: WebTransport 활성 시 `8ms`(~120Hz), WebSocket/TSCR 전용 시 `33ms`(~30Hz).
 *   `(kindCode << 16) | (scalarParam & 0xffff)` 키 16슬롯 고정 테이블로 다중 기즈모·다중 본 동시 드래그 기아를 방지한다.
 * - VRM 관절 포즈(`vrm-joint-pose`): CRDT/실행 취소 기록 없이 휘발성 바이너리만 송수신하며 엄격한 자기 반향 차단을 적용한다.
 * - 수신: 리스너별 `try/catch` 격리, 카메라 따라가기 플래그 기본값 `false`.
 */

import {
  encodeStudioSpatialPoseDatagram,
  getStudioSpatialPoseKindCode,
  packVrmJointPoseScalarParam,
  STUDIO_SPATIAL_POSE_DATAGRAM_BYTES,
  unpackVrmJointPoseScalarParam,
  type StudioSpatialPoseDatagram,
  type StudioSpatialPoseKind,
  type StudioSpatialPoseQuaternion,
  type StudioSpatialPoseVector3,
} from "./studio-live-spatial-pose-datagram";

export const STUDIO_SPATIAL_POSE_WEBTRANSPORT_THROTTLE_MS = 8 as const;
export const STUDIO_SPATIAL_POSE_THROTTLE_MS = 33 as const;
export const STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT = 16 as const;
export const STUDIO_SPATIAL_POSE_IDLE_SETTLE_MS = 250 as const;
export const STUDIO_SPATIAL_POSE_POSITION_DEADBAND = 0.0005 as const;
export const STUDIO_SPATIAL_POSE_QUATERNION_DOT_DEADBAND = 0.9999996 as const;

const POSITION_DEADBAND_SQ =
  STUDIO_SPATIAL_POSE_POSITION_DEADBAND * STUDIO_SPATIAL_POSE_POSITION_DEADBAND;
const QUAT_MIN_NORM_SQ = 1e-24;
const U16_MAX = 0xffff;
const TSCR_FALLBACK_THROTTLE_MS = STUDIO_SPATIAL_POSE_THROTTLE_MS;

export type StudioSpatialPosePublishInput = Omit<
  StudioSpatialPoseDatagram,
  "actorId" | "sequence"
>;

export interface StudioVrmJointPosePublishInput {
  readonly avatarTag: number;
  readonly humanoidBoneIndex: number;
  readonly position?: StudioSpatialPoseVector3;
  readonly quaternion: StudioSpatialPoseQuaternion;
}

export interface StudioRemoteVrmJointPoseEvent {
  readonly senderPeerId: number;
  readonly sequence: number;
  readonly avatarTag: number;
  readonly humanoidBoneIndex: number;
  readonly position: StudioSpatialPoseVector3;
  readonly quaternion: StudioSpatialPoseQuaternion;
  readonly scalarParam: number;
}

export type StudioRemoteVrmJointPoseListener = (
  event: StudioRemoteVrmJointPoseEvent,
) => void;

export interface StudioRemoteVrmJointPoseSubscriptionOptions {
  readonly localPeerId?: number;
}

export interface StudioSpatialPoseWebTransportSink {
  readonly actorId: number;
  readonly sendBinaryPose: (bytes: Uint8Array) => boolean;
}

export type StudioSpatialPoseTscrPublisher = (
  input: StudioSpatialPosePublishInput,
) => boolean;

export type StudioRemoteSpatialPoseListener = (
  pose: StudioSpatialPoseDatagram,
) => void;

// 16슬롯 무할당 평면 스로틀/데드밴드 테이블 (`key = (kindCode << 16) | (scalarParam & 0xffff)`).
const slotKeys = new Int32Array(STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT).fill(-1);
const slotLastSentMs = new Float64Array(STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT);
const slotLastTscrSentMs = new Float64Array(STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT).fill(
  Number.NEGATIVE_INFINITY,
);
const slotLastX = new Float64Array(STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT);
const slotLastY = new Float64Array(STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT);
const slotLastZ = new Float64Array(STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT);
const slotLastQx = new Float64Array(STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT);
const slotLastQy = new Float64Array(STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT);
const slotLastQz = new Float64Array(STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT);
const slotLastQw = new Float64Array(STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT).fill(1);
const slotLastScalar = new Int32Array(STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT);
let slotEvictionCursor = 0;

interface RegisteredTscrPublisher {
  readonly publish: StudioSpatialPoseTscrPublisher;
  readonly localActorId: number | null;
}

interface RegisteredVrmJointPoseListener {
  readonly listener: StudioRemoteVrmJointPoseListener;
  readonly localPeerId: number | null;
}

const webTransportSinks: StudioSpatialPoseWebTransportSink[] = [];
const tscrPublishers: RegisteredTscrPublisher[] = [];
const remoteListeners = new Set<StudioRemoteSpatialPoseListener>();
let remoteListenersSnapshot: readonly StudioRemoteSpatialPoseListener[] = [];
const remoteVrmJointListeners = new Set<RegisteredVrmJointPoseListener>();
let remoteVrmJointListenersSnapshot: readonly RegisteredVrmJointPoseListener[] = [];
const cameraFollowListeners = new Set<() => void>();
let cameraFollowListenersSnapshot: readonly (() => void)[] = [];

function normalizeOptionalActorId(actorId: number | undefined): number | null {
  if (
    typeof actorId !== "number"
    || !Number.isInteger(actorId)
    || actorId < 0
    || actorId > 0xffff_ffff
  ) {
    return null;
  }
  return actorId >>> 0;
}

const scratchDatagramBytes = new Uint8Array(STUDIO_SPATIAL_POSE_DATAGRAM_BYTES);
const scratchPosition = { x: 0, y: 0, z: 0 };
const scratchQuaternion = { x: 0, y: 0, z: 0, w: 1 };
const scratchDatagram: {
  kind: StudioSpatialPoseKind;
  actorId: number;
  sequence: number;
  position: { x: number; y: number; z: number };
  quaternion: { x: number; y: number; z: number; w: number };
  scalarParam: number;
} = {
  kind: "camera-orbit",
  actorId: 0,
  sequence: 0,
  position: scratchPosition,
  quaternion: scratchQuaternion,
  scalarParam: 0,
};

const scratchVrmJointPosition = { x: 0, y: 0, z: 0 };
const scratchVrmJointQuaternion = { x: 0, y: 0, z: 0, w: 1 };
const scratchVrmJointInput: {
  kind: "vrm-joint-pose";
  position: { x: number; y: number; z: number };
  quaternion: { x: number; y: number; z: number; w: number };
  scalarParam: number;
} = {
  kind: "vrm-joint-pose",
  position: scratchVrmJointPosition,
  quaternion: scratchVrmJointQuaternion,
  scalarParam: 0,
};

let cameraFollowEnabled = false;
let webTransportSequence = 0;

function resetAllPublishStates(): void {
  slotKeys.fill(-1);
  slotLastSentMs.fill(0);
  slotLastTscrSentMs.fill(Number.NEGATIVE_INFINITY);
  slotLastX.fill(0);
  slotLastY.fill(0);
  slotLastZ.fill(0);
  slotLastQx.fill(0);
  slotLastQy.fill(0);
  slotLastQz.fill(0);
  slotLastQw.fill(1);
  slotLastScalar.fill(0);
  slotEvictionCursor = 0;
}

/** 활성 전송 계층에 맞는 스로틀 간격을 반환한다(WebTransport: `8ms`, TSCR/WS: `33ms`). */
export function getActiveStudioSpatialPoseThrottleMs(): number {
  return webTransportSinks.length > 0
    ? STUDIO_SPATIAL_POSE_WEBTRANSPORT_THROTTLE_MS
    : STUDIO_SPATIAL_POSE_THROTTLE_MS;
}

function selectThrottleEvictionSlot(): number {
  let chosen = slotEvictionCursor;
  let oldestMs = slotLastSentMs[chosen]!;
  for (let offset = 1; offset < STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT; offset += 1) {
    const idx = (slotEvictionCursor + offset) & (STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT - 1);
    const ts = slotLastSentMs[idx]!;
    if (ts < oldestMs) {
      oldestMs = ts;
      chosen = idx;
    }
  }
  slotEvictionCursor = (chosen + 1) & (STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT - 1);
  return chosen;
}

function readDefaultNowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

export function registerSpatialPoseWebTransportSink(
  sink: StudioSpatialPoseWebTransportSink,
): () => void {
  webTransportSinks.push(sink);
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const index = webTransportSinks.lastIndexOf(sink);
    if (index !== -1) webTransportSinks.splice(index, 1);
    if (webTransportSinks.length === 0 && tscrPublishers.length === 0) {
      resetAllPublishStates();
    }
  };
}

export function registerSpatialPoseTscrPublisher(
  publish: StudioSpatialPoseTscrPublisher,
  localActorId?: number,
): () => void {
  const entry: RegisteredTscrPublisher = {
    publish,
    localActorId: normalizeOptionalActorId(localActorId),
  };
  tscrPublishers.push(entry);
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const index = tscrPublishers.lastIndexOf(entry);
    if (index !== -1) tscrPublishers.splice(index, 1);
    if (webTransportSinks.length === 0 && tscrPublishers.length === 0) {
      resetAllPublishStates();
    }
  };
}

export function isLocalStudioSpatialPoseActor(actorId: number): boolean {
  if (
    typeof actorId !== "number"
    || !Number.isInteger(actorId)
    || actorId < 0
    || actorId > 0xffff_ffff
  ) {
    return false;
  }
  const normalized = actorId >>> 0;
  for (let i = 0; i < webTransportSinks.length; i += 1) {
    const sinkActor = webTransportSinks[i]!.actorId;
    if (
      typeof sinkActor === "number"
      && Number.isInteger(sinkActor)
      && sinkActor >= 0
      && sinkActor <= 0xffff_ffff
      && (sinkActor >>> 0) === normalized
    ) {
      return true;
    }
  }
  for (let i = 0; i < tscrPublishers.length; i += 1) {
    const pubActor = tscrPublishers[i]!.localActorId;
    if (pubActor !== null && pubActor === normalized) {
      return true;
    }
  }
  return false;
}

export function hasActiveStudioSpatialPoseTransport(): boolean {
  return webTransportSinks.length > 0 || tscrPublishers.length > 0;
}

function notifyCameraFollowListeners(): void {
  const snapshot = cameraFollowListenersSnapshot;
  if (snapshot.length === 0) return;
  for (let i = 0; i < snapshot.length; i += 1) {
    try {
      snapshot[i]!();
    } catch {
      // 개별 리스너 예외가 다른 시점 따라가기 구독자 통지를 중단하지 않는다.
    }
  }
}

export function isStudioSpatialCameraFollowEnabled(): boolean {
  return cameraFollowEnabled;
}

export function setStudioSpatialCameraFollowEnabled(enabled: boolean): void {
  const next = Boolean(enabled);
  if (cameraFollowEnabled === next) return;
  cameraFollowEnabled = next;
  notifyCameraFollowListeners();
}

export function subscribeStudioSpatialCameraFollow(listener: () => void): () => void {
  cameraFollowListeners.add(listener);
  cameraFollowListenersSnapshot = [...cameraFollowListeners];
  return () => {
    if (cameraFollowListeners.delete(listener)) {
      cameraFollowListenersSnapshot = [...cameraFollowListeners];
    }
  };
}

/**
 * 로컬 공간 포즈를 활성 전송 계층(WebTransport 우선, TSCR 폴백)으로 발행한다.
 * 등록된 전송이 없으면 O(1)·무할당으로 즉시 `false`를 반환한다.
 */
export function publishLocalStudioSpatialPose(
  input: StudioSpatialPosePublishInput,
  nowMs?: number,
): boolean {
  if (webTransportSinks.length === 0 && tscrPublishers.length === 0) return false;
  const kindCode = getStudioSpatialPoseKindCode(input.kind);
  if (kindCode === undefined) return false;

  const { x: px, y: py, z: pz } = input.position;
  const { x: qx, y: qy, z: qz, w: qw } = input.quaternion;
  const normSq = qx * qx + qy * qy + qz * qz + qw * qw;
  if (
    !Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz) ||
    !Number.isFinite(normSq) || normSq <= QUAT_MIN_NORM_SQ ||
    !Number.isFinite(input.scalarParam) || input.scalarParam < 0 || input.scalarParam > U16_MAX
  ) {
    return false;
  }

  const timestamp = nowMs !== undefined ? nowMs : readDefaultNowMs();
  if (!Number.isFinite(timestamp)) return false;

  const invNorm = 1 / Math.sqrt(normSq);
  const nqx = qx * invNorm, nqy = qy * invNorm, nqz = qz * invNorm, nqw = qw * invNorm;
  const scalarParam = Math.round(input.scalarParam);
  // gizmo-transform(1) · vrm-joint-pose(3)은 scalarParam에 엔티티/아바타·본 태그를 담으므로
  // (kindCode << 16) | (scalarParam & 0xffff)로 엔티티별 독립 슬롯을 배정해 다중 조작 기아를 막는다.
  // camera-orbit(0) · light-rig(2)은 scalarParam에 연속 값(FOV·조도)이 실리므로 kind 단위로 스로틀한다.
  const entityTag =
    kindCode === 1 || kindCode === 3 ? (scalarParam & U16_MAX) : 0;
  const slotKey = (kindCode << 16) | entityTag;

  let slot = -1;
  let emptySlot = -1;
  for (let i = 0; i < STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT; i += 1) {
    const existingKey = slotKeys[i]!;
    if (existingKey === slotKey) {
      slot = i;
      break;
    }
    if (emptySlot === -1 && existingKey === -1) {
      emptySlot = i;
    }
  }

  if (slot !== -1) {
    const dx = px - slotLastX[slot]!;
    const dy = py - slotLastY[slot]!;
    const dz = pz - slotLastZ[slot]!;
    const posDistSq = dx * dx + dy * dy + dz * dz;
    const quatDot = Math.abs(
      nqx * slotLastQx[slot]! + nqy * slotLastQy[slot]!
      + nqz * slotLastQz[slot]! + nqw * slotLastQw[slot]!,
    );
    if (
      posDistSq < POSITION_DEADBAND_SQ &&
      quatDot > STUDIO_SPATIAL_POSE_QUATERNION_DOT_DEADBAND &&
      scalarParam === slotLastScalar[slot]!
    ) {
      return false;
    }
    const elapsedMs = timestamp - slotLastSentMs[slot]!;
    const throttleMs = getActiveStudioSpatialPoseThrottleMs();
    if (elapsedMs >= 0 && elapsedMs < throttleMs) {
      return false;
    }
  }

  let delivered = false;
  let deliveredViaTscr = false;
  for (let i = webTransportSinks.length - 1; i >= 0; i -= 1) {
    const sink = webTransportSinks[i]!;
    const nextSequence = (webTransportSequence + 1) >>> 0;
    scratchDatagram.kind = input.kind;
    scratchDatagram.actorId = sink.actorId >>> 0;
    scratchDatagram.sequence = nextSequence;
    scratchPosition.x = px; scratchPosition.y = py; scratchPosition.z = pz;
    scratchQuaternion.x = nqx; scratchQuaternion.y = nqy; scratchQuaternion.z = nqz; scratchQuaternion.w = nqw;
    scratchDatagram.scalarParam = scalarParam;
    try {
      const encoded = encodeStudioSpatialPoseDatagram(scratchDatagram, scratchDatagramBytes);
      if (sink.sendBinaryPose(encoded)) {
        webTransportSequence = nextSequence;
        delivered = true;
        break;
      }
    } catch {
      // 실패한 싱크는 다음 싱크 또는 TSCR 퍼블리셔로 폴백한다.
    }
  }

  if (!delivered && tscrPublishers.length > 0) {
    const tscrElapsedMs =
      slot !== -1 ? timestamp - slotLastTscrSentMs[slot]! : Number.POSITIVE_INFINITY;
    const tscrThrottled =
      slot !== -1 && tscrElapsedMs >= 0 && tscrElapsedMs < TSCR_FALLBACK_THROTTLE_MS;
    if (!tscrThrottled) {
      for (let i = tscrPublishers.length - 1; i >= 0; i -= 1) {
        try {
          const clonedPayload: StudioSpatialPosePublishInput = {
            kind: input.kind,
            position: { ...input.position },
            quaternion: { ...input.quaternion },
            scalarParam: input.scalarParam,
          };
          if (tscrPublishers[i]!.publish(clonedPayload)) {
            delivered = true;
            deliveredViaTscr = true;
            break;
          }
        } catch {
          // 실패한 퍼블리셔는 무시하고 다음 등록본을 시도한다.
        }
      }
    }
  }

  if (!delivered) return false;
  if (slot === -1) {
    slot = emptySlot !== -1 ? emptySlot : selectThrottleEvictionSlot();
    slotKeys[slot] = slotKey;
    slotLastTscrSentMs[slot] = Number.NEGATIVE_INFINITY;
  }
  slotLastSentMs[slot] = timestamp;
  if (deliveredViaTscr) {
    slotLastTscrSentMs[slot] = timestamp;
  }
  slotLastX[slot] = px; slotLastY[slot] = py; slotLastZ[slot] = pz;
  slotLastQx[slot] = nqx; slotLastQy[slot] = nqy; slotLastQz[slot] = nqz; slotLastQw[slot] = nqw;
  slotLastScalar[slot] = scalarParam;
  return true;
}

/**
 * VRM 휴머노이드 관절 드래그 포즈를 CRDT·실행 취소 기록 없이 휘발성 `vrm-joint-pose`(`kind=3`)로 발행한다.
 * 사전 할당 스크래치를 재사용하므로 120Hz 핫루프에서 힙 할당이 0건이다.
 */
export function publishVrmJointPose(
  input: StudioVrmJointPosePublishInput,
  nowMs?: number,
): boolean {
  if (webTransportSinks.length === 0 && tscrPublishers.length === 0) return false;
  const pos = input.position;
  scratchVrmJointPosition.x = pos ? pos.x : 0;
  scratchVrmJointPosition.y = pos ? pos.y : 0;
  scratchVrmJointPosition.z = pos ? pos.z : 0;
  scratchVrmJointQuaternion.x = input.quaternion.x;
  scratchVrmJointQuaternion.y = input.quaternion.y;
  scratchVrmJointQuaternion.z = input.quaternion.z;
  scratchVrmJointQuaternion.w = input.quaternion.w;
  scratchVrmJointInput.scalarParam = packVrmJointPoseScalarParam(
    input.avatarTag,
    input.humanoidBoneIndex,
  );
  return publishLocalStudioSpatialPose(scratchVrmJointInput, nowMs);
}

export function dispatchRemoteStudioSpatialPose(pose: StudioSpatialPoseDatagram): void {
  const listeners = remoteListenersSnapshot;
  const vrmListeners = pose.kind === "vrm-joint-pose" ? remoteVrmJointListenersSnapshot : null;
  if (listeners.length === 0 && (vrmListeners === null || vrmListeners.length === 0)) return;
  for (let i = 0; i < listeners.length; i += 1) {
    try {
      listeners[i]!(pose);
    } catch {
      // 개별 리스너 예외가 다른 원격 포즈 구독자를 중단하지 않는다.
    }
  }
  if (vrmListeners !== null && vrmListeners.length > 0) {
    const senderPeerId = pose.actorId >>> 0;
    if (isLocalStudioSpatialPoseActor(senderPeerId)) return;
    const { avatarTag, humanoidBoneIndex } = unpackVrmJointPoseScalarParam(pose.scalarParam);
    const event: StudioRemoteVrmJointPoseEvent = {
      senderPeerId,
      sequence: pose.sequence,
      avatarTag,
      humanoidBoneIndex,
      position: pose.position,
      quaternion: pose.quaternion,
      scalarParam: pose.scalarParam,
    };
    for (let i = 0; i < vrmListeners.length; i += 1) {
      const entry = vrmListeners[i]!;
      if (entry.localPeerId !== null && entry.localPeerId === senderPeerId) continue;
      try {
        entry.listener(event);
      } catch {
        // 개별 VRM 관절 포즈 구독자 예외를 격리한다.
      }
    }
  }
}

export function subscribeRemoteStudioSpatialPose(
  listener: StudioRemoteSpatialPoseListener,
): () => void {
  remoteListeners.add(listener);
  remoteListenersSnapshot = [...remoteListeners];
  return () => {
    if (remoteListeners.delete(listener)) {
      remoteListenersSnapshot = [...remoteListeners];
    }
  };
}

/**
 * 원격 휘발성 `"vrm-joint-pose"` 스트림을 구독한다.
 * `senderPeerId === localPeerId` 또는 등록된 로컬 전송 액터와 일치하는 자기 반향 패킷은 무조건 차단한다.
 */
export function subscribeRemoteVrmJointPose(
  listener: StudioRemoteVrmJointPoseListener,
  options?: StudioRemoteVrmJointPoseSubscriptionOptions,
): () => void {
  const entry: RegisteredVrmJointPoseListener = {
    listener,
    localPeerId: normalizeOptionalActorId(options?.localPeerId),
  };
  remoteVrmJointListeners.add(entry);
  remoteVrmJointListenersSnapshot = [...remoteVrmJointListeners];
  return () => {
    if (remoteVrmJointListeners.delete(entry)) {
      remoteVrmJointListenersSnapshot = [...remoteVrmJointListeners];
    }
  };
}

export function resetStudioSpatialPoseBridgeForTests(): void {
  webTransportSinks.length = 0;
  tscrPublishers.length = 0;
  remoteListeners.clear();
  remoteListenersSnapshot = [];
  remoteVrmJointListeners.clear();
  remoteVrmJointListenersSnapshot = [];
  cameraFollowEnabled = false;
  webTransportSequence = 0;
  resetAllPublishStates();
  const listeners = cameraFollowListenersSnapshot;
  cameraFollowListeners.clear();
  cameraFollowListenersSnapshot = [];
  for (let i = 0; i < listeners.length; i += 1) {
    try {
      listeners[i]!();
    } catch {
      // 테스트 리셋 중 개별 리스너 예외를 격리한다.
    }
  }
}
