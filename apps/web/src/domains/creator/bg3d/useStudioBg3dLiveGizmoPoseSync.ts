import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { Euler, Object3D, Quaternion, Vector3 } from "three";

import {
  hasActiveStudioSpatialPoseTransport,
  isLocalStudioSpatialPoseActor,
  publishLocalStudioSpatialPose,
  subscribeRemoteStudioSpatialPose,
} from "../live/studio-live-spatial-pose-bridge";
import type { StudioSpatialPoseDatagram } from "../live/studio-live-spatial-pose-datagram";
import {
  computeStudioSpatialEntityTag16,
  StudioSpatialPoseInterpolator,
} from "../live/studio-live-spatial-pose-interpolator";

export const STUDIO_BG3D_GIZMO_AXIS_MIN = -10 as const;
export const STUDIO_BG3D_GIZMO_AXIS_MAX = 10 as const;

// 공동 편집자가 취소하거나 연결을 끊어 확정 배치가 오지 않아도 마지막 미리보기가 남지 않는다.
const REMOTE_PREVIEW_IDLE_MS = 2_000;
const QUAT_MIN_NORM_SQ = 1e-24;
const _upAxis = new Vector3(0, 1, 0);
const _scratchQuat = new Quaternion();
const _scratchYawQuat = new Quaternion();
const _scratchEuler = new Euler(0, 0, 0, "YXZ");
const _scratchPublishPos = { x: 0, y: 0, z: 0 };
const _scratchPublishQuat = { x: 0, y: 0, z: 0, w: 1 };
const _scratchPublishInput = {
  kind: "gizmo-transform" as const,
  position: _scratchPublishPos,
  quaternion: _scratchPublishQuat,
  scalarParam: 1,
};
const _scratchIncomingPos = { x: 0, y: 0, z: 0 };
const _scratchIncomingQuat = { x: 0, y: 0, z: 0, w: 1 };
const _scratchIncomingPose: {
  kind: "gizmo-transform";
  actorId: number;
  sequence: number;
  position: { x: number; y: number; z: number };
  quaternion: { x: number; y: number; z: number; w: number };
  scalarParam: number;
} = {
  kind: "gizmo-transform",
  actorId: 0,
  sequence: 0,
  position: _scratchIncomingPos,
  quaternion: _scratchIncomingQuat,
  scalarParam: 1,
};

export interface StudioBg3dLiveGizmoPoseSyncOptions {
  readonly entityKey: string;
  readonly placementHash: string;
  readonly proxyObject: Object3D | null;
  readonly draggingRef: RefObject<boolean>;
  readonly invalidate: () => void;
  readonly enabled: boolean;
  readonly localActorId?: number | null;
  readonly onRemotePreviewEnd?: () => void;
}

export interface StudioBg3dLiveGizmoPoseSyncHandle {
  readonly entityTag16: number;
  /** 로컬 기즈모 드래그 중 `gizmo-transform` 휘발성 포즈를 무할당·33ms 스로틀로 발행한다. */
  readonly publishDragPose: (object: Object3D | null | undefined, nowMs?: number) => boolean;
  /** 로컬 드래그 시작·권위 커밋·잠금·언마운트 시 원격 미리보기 보간과 대기 rAF를 즉시 중단한다. */
  readonly cancelRemotePreview: () => void;
}

function readNowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function clampGizmoAxis(value: number): number {
  return Math.min(STUDIO_BG3D_GIZMO_AXIS_MAX, Math.max(STUDIO_BG3D_GIZMO_AXIS_MIN, value));
}

function normalizeRadians(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  let angle = rad % (Math.PI * 2);
  if (angle > Math.PI) angle -= Math.PI * 2;
  if (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

function projectHorizontalYaw(qx: number, qy: number, qz: number, qw: number): number | null {
  const normSq = qx * qx + qy * qy + qz * qz + qw * qw;
  if (
    !Number.isFinite(qx) || !Number.isFinite(qy) || !Number.isFinite(qz) || !Number.isFinite(qw) ||
    !Number.isFinite(normSq) || normSq <= QUAT_MIN_NORM_SQ
  ) {
    return null;
  }
  _scratchQuat.set(qx, qy, qz, qw).normalize();
  if (
    !Number.isFinite(_scratchQuat.x) || !Number.isFinite(_scratchQuat.y) ||
    !Number.isFinite(_scratchQuat.z) || !Number.isFinite(_scratchQuat.w)
  ) {
    return null;
  }
  _scratchEuler.setFromQuaternion(_scratchQuat, "YXZ");
  return Number.isFinite(_scratchEuler.y) ? normalizeRadians(_scratchEuler.y) : null;
}

function isSameActor(remoteActorId: number, localActorId: number | null | undefined): boolean {
  return (
    typeof localActorId === "number" &&
    Number.isInteger(localActorId) &&
    localActorId >= 0 &&
    localActorId <= 0xffff_ffff &&
    (remoteActorId >>> 0) === (localActorId >>> 0)
  );
}

/**
 * 공유 3D 캐릭터 기즈모 프록시와 실시간 `gizmo-transform` 데이터그램 브리지를 동기화한다.
 * - 송신: 로컬 드래그 중 CRDT/히스토리/SQLite 기록 없이 `entityTag16` 포즈를 33ms 스로틀로 발행한다.
 * - 수신: 비드래그·활성 상태에서 같은 `entityTag16`의 원격 포즈를 `[-10, 10]` 클램프와
 *   수평 요(`Euler("YXZ").y`) 투영으로 보간해 `proxyObject`에 미리보기 반영한다.
 */
export function useStudioBg3dLiveGizmoPoseSync(
  options: StudioBg3dLiveGizmoPoseSyncOptions,
): StudioBg3dLiveGizmoPoseSyncHandle {
  const liveRef = useRef(options);
  liveRef.current = options;

  const entityTag16 = useMemo(
    () => computeStudioSpatialEntityTag16(options.entityKey),
    [options.entityKey],
  );
  const entityTag16Ref = useRef(entityTag16);
  entityTag16Ref.current = entityTag16;

  const interpolatorRef = useRef<StudioSpatialPoseInterpolator | null>(null);
  const expiryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastSampleMsRef = useRef(0);

  const getInterpolator = useCallback((): StudioSpatialPoseInterpolator => {
    if (!interpolatorRef.current) {
      interpolatorRef.current = new StudioSpatialPoseInterpolator();
    }
    return interpolatorRef.current;
  }, []);

  const cancelPendingRaf = useCallback(() => {
    if (rafIdRef.current !== null) {
      if (typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(rafIdRef.current);
      }
      rafIdRef.current = null;
    }
  }, []);

  const cancelRemotePreview = useCallback(() => {
    cancelPendingRaf();
    interpolatorRef.current?.reset();
    if (expiryRef.current !== null) {
      clearTimeout(expiryRef.current);
      expiryRef.current = null;
      liveRef.current.onRemotePreviewEnd?.();
      liveRef.current.invalidate();
    }
  }, [cancelPendingRaf]);

  const isDocumentHidden = (): boolean =>
    typeof document !== "undefined" &&
    (document.hidden === true || document.visibilityState === "hidden");

  const applyPoseToProxy = useCallback((pose: StudioSpatialPoseDatagram): boolean => {
    const current = liveRef.current;
    const proxy = current.proxyObject;
    if (!current.enabled || isDocumentHidden() || current.draggingRef.current === true || !proxy) {
      return false;
    }
    const { x: rx, y: ry, z: rz } = pose.position;
    if (!Number.isFinite(rx) || !Number.isFinite(ry) || !Number.isFinite(rz)) return false;
    const yaw = projectHorizontalYaw(
      pose.quaternion.x, pose.quaternion.y, pose.quaternion.z, pose.quaternion.w,
    );
    if (yaw === null) return false;
    proxy.position.set(clampGizmoAxis(rx), clampGizmoAxis(ry), clampGizmoAxis(rz));
    proxy.rotation.set(0, yaw, 0);
    proxy.updateMatrixWorld(true);
    current.invalidate();
    return true;
  }, []);

  const publishDragPose = useCallback(
    (object: Object3D | null | undefined, nowMs?: number): boolean => {
      const current = liveRef.current;
      if (
        !object || !current.enabled || current.draggingRef.current !== true ||
        !hasActiveStudioSpatialPoseTransport()
      ) {
        return false;
      }
      const { x: px, y: py, z: pz } = object.position;
      const { x: qx, y: qy, z: qz, w: qw } = object.quaternion;
      const qNormSq = qx * qx + qy * qy + qz * qz + qw * qw;
      if (
        !Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz) ||
        !Number.isFinite(qx) || !Number.isFinite(qy) || !Number.isFinite(qz) || !Number.isFinite(qw) ||
        !Number.isFinite(qNormSq) || qNormSq <= QUAT_MIN_NORM_SQ
      ) {
        return false;
      }
      _scratchQuat.set(qx, qy, qz, qw).normalize();
      _scratchPublishPos.x = clampGizmoAxis(px);
      _scratchPublishPos.y = clampGizmoAxis(py);
      _scratchPublishPos.z = clampGizmoAxis(pz);
      _scratchPublishQuat.x = _scratchQuat.x; _scratchPublishQuat.y = _scratchQuat.y;
      _scratchPublishQuat.z = _scratchQuat.z; _scratchPublishQuat.w = _scratchQuat.w;
      _scratchPublishInput.scalarParam = entityTag16Ref.current;
      return publishLocalStudioSpatialPose(_scratchPublishInput, nowMs);
    },
    [],
  );

  useLayoutEffect(() => {
    cancelRemotePreview();
  }, [options.entityKey, options.placementHash, cancelRemotePreview]);

  const active = options.enabled && options.proxyObject !== null;

  useEffect(() => {
    if (!active) {
      cancelRemotePreview();
      return;
    }

    const stepFrame = (rafTimestamp: number) => {
      rafIdRef.current = null;
      const current = liveRef.current;
      if (
        !current.enabled ||
        isDocumentHidden() ||
        current.draggingRef.current === true ||
        !current.proxyObject
      ) {
        cancelRemotePreview();
        return;
      }
      const interpolator = interpolatorRef.current;
      if (!interpolator || interpolator.isSettled()) return;
      const wallNow = readNowMs();
      const stepNow =
        Number.isFinite(rafTimestamp) && rafTimestamp >= lastSampleMsRef.current
          ? Math.max(rafTimestamp, wallNow)
          : wallNow;
      const stepped = interpolator.step(stepNow);
      if (!stepped) return;
      applyPoseToProxy(stepped);
      if (!interpolator.isSettled() && typeof globalThis.requestAnimationFrame === "function") {
        rafIdRef.current = globalThis.requestAnimationFrame(stepFrame);
      }
    };

    const unsubscribe = subscribeRemoteStudioSpatialPose((pose: StudioSpatialPoseDatagram) => {
      if (pose.kind !== "gizmo-transform" || pose.scalarParam !== entityTag16Ref.current) return;
      const current = liveRef.current;
      if (
        !current.enabled ||
        isDocumentHidden() ||
        current.draggingRef.current === true ||
        !current.proxyObject
      ) {
        return;
      }
      if (isSameActor(pose.actorId, current.localActorId) || isLocalStudioSpatialPoseActor(pose.actorId)) {
        return;
      }
      const { x: rx, y: ry, z: rz } = pose.position;
      if (!Number.isFinite(rx) || !Number.isFinite(ry) || !Number.isFinite(rz)) return;
      const yaw = projectHorizontalYaw(
        pose.quaternion.x, pose.quaternion.y, pose.quaternion.z, pose.quaternion.w,
      );
      if (yaw === null) return;

      _scratchYawQuat.setFromAxisAngle(_upAxis, yaw);
      _scratchIncomingPose.actorId = pose.actorId;
      _scratchIncomingPose.sequence = pose.sequence;
      _scratchIncomingPos.x = clampGizmoAxis(rx);
      _scratchIncomingPos.y = clampGizmoAxis(ry);
      _scratchIncomingPos.z = clampGizmoAxis(rz);
      _scratchIncomingQuat.x = _scratchYawQuat.x; _scratchIncomingQuat.y = _scratchYawQuat.y;
      _scratchIncomingQuat.z = _scratchYawQuat.z; _scratchIncomingQuat.w = _scratchYawQuat.w;
      _scratchIncomingPose.scalarParam = entityTag16Ref.current;

      const nowMs = readNowMs();
      const interpolator = getInterpolator();
      const outcome = interpolator.pushSample(_scratchIncomingPose, nowMs);
      if (outcome === "rejected") return;
      lastSampleMsRef.current = nowMs;
      if (current.onRemotePreviewEnd) {
        if (expiryRef.current !== null) clearTimeout(expiryRef.current);
        expiryRef.current = setTimeout(cancelRemotePreview, REMOTE_PREVIEW_IDLE_MS);
      }

      if (outcome === "snapped") {
        cancelPendingRaf();
        const snapped = interpolator.getCurrentPose();
        if (snapped) applyPoseToProxy(snapped);
        return;
      }
      if (typeof globalThis.requestAnimationFrame !== "function") {
        const converged = interpolator.step(nowMs + 10_000) ?? interpolator.getCurrentPose();
        if (converged) applyPoseToProxy(converged);
        return;
      }
      if (!interpolator.isSettled() && rafIdRef.current === null) {
        rafIdRef.current = globalThis.requestAnimationFrame(stepFrame);
      }
    });

    const onVisibilityChange = () => {
      if (isDocumentHidden()) cancelRemotePreview();
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }

    return () => {
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      unsubscribe();
      cancelRemotePreview();
    };
  }, [active, applyPoseToProxy, cancelPendingRaf, cancelRemotePreview, entityTag16, getInterpolator]);

  return useMemo(
    () => ({ entityTag16, publishDragPose, cancelRemotePreview }),
    [entityTag16, publishDragPose, cancelRemotePreview],
  );
}
