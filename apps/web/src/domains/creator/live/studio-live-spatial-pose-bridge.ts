/**
 * 3D 공간 포즈(`TSSP` 36바이트 바이너리 데이터그램) 송수신 리프 중재자.
 *
 * `bg3d/` 계층이 Three.js·Yjs·WebTransport·TSCR 스트림을 직접 import하지 않도록
 * `./studio-live-spatial-pose-datagram`만 의존한다.
 * - 송신: WebTransport 바이너리 싱크 우선(사전 할당 36바이트 스크래치 + 32비트 순환 시퀀스),
 *   미등록/실패 시 TSCR 퍼블리셔 폴백.
 * - 필터: 종류별 `33ms`(~30Hz) 스로틀 + 데드밴드(위치 `< 0.0005` AND `|q1·q2| > 0.9999996`
 *   AND `scalarParam` 동일 시 스킵), `>= 250ms` 유휴 후 변경 시 즉시 전송.
 * - 수신: 리스너별 `try/catch` 격리, 카메라 따라가기 플래그 기본값 `false`.
 */

import {
  encodeStudioSpatialPoseDatagram,
  STUDIO_SPATIAL_POSE_DATAGRAM_BYTES,
  type StudioSpatialPoseDatagram,
  type StudioSpatialPoseKind,
} from "./studio-live-spatial-pose-datagram";

export const STUDIO_SPATIAL_POSE_THROTTLE_MS = 33 as const;
export const STUDIO_SPATIAL_POSE_IDLE_SETTLE_MS = 250 as const;
export const STUDIO_SPATIAL_POSE_POSITION_DEADBAND = 0.0005 as const;
export const STUDIO_SPATIAL_POSE_QUATERNION_DOT_DEADBAND = 0.9999996 as const;

const POSITION_DEADBAND_SQ =
  STUDIO_SPATIAL_POSE_POSITION_DEADBAND * STUDIO_SPATIAL_POSE_POSITION_DEADBAND;
const QUAT_MIN_NORM_SQ = 1e-24;
const U16_MAX = 0xffff;

export type StudioSpatialPosePublishInput = Omit<
  StudioSpatialPoseDatagram,
  "actorId" | "sequence"
>;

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

interface PerKindPublishState {
  hasSent: boolean;
  lastSentMs: number;
  lastX: number;
  lastY: number;
  lastZ: number;
  lastQx: number;
  lastQy: number;
  lastQz: number;
  lastQw: number;
  lastScalarParam: number;
}

const createEmptyPublishState = (): PerKindPublishState => ({
  hasSent: false, lastSentMs: 0,
  lastX: 0, lastY: 0, lastZ: 0,
  lastQx: 0, lastQy: 0, lastQz: 0, lastQw: 1,
  lastScalarParam: 0,
});

function resetPublishState(state: PerKindPublishState): void {
  state.hasSent = false;
  state.lastSentMs = 0;
  state.lastX = 0; state.lastY = 0; state.lastZ = 0;
  state.lastQx = 0; state.lastQy = 0; state.lastQz = 0; state.lastQw = 1;
  state.lastScalarParam = 0;
}

const publishStateByKind: Readonly<Record<StudioSpatialPoseKind, PerKindPublishState>> = {
  "camera-orbit": createEmptyPublishState(),
  "gizmo-transform": createEmptyPublishState(),
  "light-rig": createEmptyPublishState(),
};

interface RegisteredTscrPublisher {
  readonly publish: StudioSpatialPoseTscrPublisher;
  readonly localActorId: number | null;
}

const webTransportSinks: StudioSpatialPoseWebTransportSink[] = [];
const tscrPublishers: RegisteredTscrPublisher[] = [];
const remoteListeners = new Set<StudioRemoteSpatialPoseListener>();
const cameraFollowListeners = new Set<() => void>();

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

let cameraFollowEnabled = false;
let webTransportSequence = 0;

function resetAllPublishStates(): void {
  resetPublishState(publishStateByKind["camera-orbit"]);
  resetPublishState(publishStateByKind["gizmo-transform"]);
  resetPublishState(publishStateByKind["light-rig"]);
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
  if (cameraFollowListeners.size === 0) return;
  for (const listener of [...cameraFollowListeners]) {
    try {
      listener();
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
  return () => {
    cameraFollowListeners.delete(listener);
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
  const state = publishStateByKind[input.kind];
  if (!state) return false;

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

  if (state.hasSent) {
    const dx = px - state.lastX, dy = py - state.lastY, dz = pz - state.lastZ;
    const posDistSq = dx * dx + dy * dy + dz * dz;
    const quatDot = Math.abs(
      nqx * state.lastQx + nqy * state.lastQy + nqz * state.lastQz + nqw * state.lastQw,
    );
    if (
      posDistSq < POSITION_DEADBAND_SQ &&
      quatDot > STUDIO_SPATIAL_POSE_QUATERNION_DOT_DEADBAND &&
      scalarParam === state.lastScalarParam
    ) {
      return false;
    }
    const elapsedMs = timestamp - state.lastSentMs;
    if (elapsedMs >= 0 && elapsedMs < STUDIO_SPATIAL_POSE_THROTTLE_MS) {
      return false;
    }
  }

  let delivered = false;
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

  if (!delivered) {
    for (let i = tscrPublishers.length - 1; i >= 0; i -= 1) {
      try {
        if (tscrPublishers[i]!.publish(input)) {
          delivered = true;
          break;
        }
      } catch {
        // 실패한 퍼블리셔는 무시하고 다음 등록본을 시도한다.
      }
    }
  }

  if (!delivered) return false;
  state.hasSent = true;
  state.lastSentMs = timestamp;
  state.lastX = px; state.lastY = py; state.lastZ = pz;
  state.lastQx = nqx; state.lastQy = nqy; state.lastQz = nqz; state.lastQw = nqw;
  state.lastScalarParam = scalarParam;
  return true;
}

export function dispatchRemoteStudioSpatialPose(pose: StudioSpatialPoseDatagram): void {
  if (remoteListeners.size === 0) return;
  for (const listener of [...remoteListeners]) {
    try {
      listener(pose);
    } catch {
      // 개별 리스너 예외가 다른 원격 포즈 구독자를 중단하지 않는다.
    }
  }
}

export function subscribeRemoteStudioSpatialPose(
  listener: StudioRemoteSpatialPoseListener,
): () => void {
  remoteListeners.add(listener);
  return () => {
    remoteListeners.delete(listener);
  };
}

export function resetStudioSpatialPoseBridgeForTests(): void {
  webTransportSinks.length = 0;
  tscrPublishers.length = 0;
  remoteListeners.clear();
  cameraFollowEnabled = false;
  webTransportSequence = 0;
  resetAllPublishStates();
  const listeners = [...cameraFollowListeners];
  cameraFollowListeners.clear();
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // 테스트 리셋 중 개별 리스너 예외를 격리한다.
    }
  }
}
