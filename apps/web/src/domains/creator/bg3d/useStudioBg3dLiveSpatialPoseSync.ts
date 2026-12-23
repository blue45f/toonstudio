import { useCallback, useEffect, useMemo, useRef, type RefObject } from "react";
import { Camera, PerspectiveCamera, Quaternion, Vector3 } from "three";

import {
  hasActiveStudioSpatialPoseTransport,
  isStudioSpatialCameraFollowEnabled,
  publishLocalStudioSpatialPose,
  STUDIO_SPATIAL_POSE_POSITION_DEADBAND,
  STUDIO_SPATIAL_POSE_QUATERNION_DOT_DEADBAND,
  subscribeRemoteStudioSpatialPose,
} from "../live/studio-live-spatial-pose-bridge";
import type { StudioSpatialPoseDatagram } from "../live/studio-live-spatial-pose-datagram";
import {
  STUDIO_BG3D_CAMERA_APPLICATION_MAX_COORDINATE,
  STUDIO_BG3D_CAMERA_APPLICATION_MAX_FOV_DEGREES,
  STUDIO_BG3D_CAMERA_APPLICATION_MIN_FOV_DEGREES,
  withoutStudioBg3dOrbitMomentum,
} from "./studio-bg3d-camera-application";

const REMOTE_APPLY_ECHO_GUARD_MS = 120;
const POSITION_DEADBAND_SQ =
  STUDIO_SPATIAL_POSE_POSITION_DEADBAND * STUDIO_SPATIAL_POSE_POSITION_DEADBAND;
const QUAT_MIN_NORM_SQ = 1e-24;
const U16_MAX = 0xffff;

const _scratchQuat = new Quaternion();
const _scratchForward = new Vector3();
const _scratchTarget = new Vector3();
const _scratchPosePosition = { x: 0, y: 0, z: 0 };
const _scratchPoseQuaternion = { x: 0, y: 0, z: 0, w: 1 };
const _scratchPublishInput = {
  kind: "camera-orbit" as const,
  position: _scratchPosePosition,
  quaternion: _scratchPoseQuaternion,
  scalarParam: 0,
};

export interface StudioBg3dLiveSpatialPoseOrbitControlsLike {
  readonly object?: Camera;
  readonly target: Vector3;
  enableDamping?: boolean;
  autoRotate?: boolean;
  update?: () => void;
}

export interface StudioBg3dLiveSpatialPoseSyncOptions {
  readonly camera: Camera;
  readonly controls?: StudioBg3dLiveSpatialPoseOrbitControlsLike | null;
  readonly invalidate: () => void;
  readonly captureInFlightRef?: RefObject<boolean>;
  readonly frameLocked?: boolean;
  readonly blocked: () => boolean;
  readonly localGesturingRef?: RefObject<boolean>;
  readonly isPanning?: () => boolean;
  readonly enabled?: boolean;
  readonly applyRemoteCamera?: boolean;
}

export interface StudioBg3dLiveSpatialPoseSyncHandle {
  /** 현재 카메라 상태를 무할당 스크래치로 발행한다. `useFrame`에서 안전하게 호출할 수 있다. */
  readonly publishCurrentCamera: (nowMs?: number) => boolean;
  /** 로컬 제스처가 시작되면 원격 반영 에코 억제 창을 즉시 해제한다. */
  readonly notifyLocalGestureStart: () => void;
}

interface LastRemoteAppliedPose {
  active: boolean;
  x: number; y: number; z: number;
  qx: number; qy: number; qz: number; qw: number;
  scalarParam: number;
}

function readNowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function encodeCameraFovScalarParam(camera: Camera): number {
  if (!(camera instanceof PerspectiveCamera) || !Number.isFinite(camera.fov)) return 0;
  return Math.round(Math.max(0, Math.min(U16_MAX, camera.fov * 100)));
}

function isWithinCameraCoordinateBounds(x: number, y: number, z: number): boolean {
  return (
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    Number.isFinite(z) &&
    Math.abs(x) <= STUDIO_BG3D_CAMERA_APPLICATION_MAX_COORDINATE &&
    Math.abs(y) <= STUDIO_BG3D_CAMERA_APPLICATION_MAX_COORDINATE &&
    Math.abs(z) <= STUDIO_BG3D_CAMERA_APPLICATION_MAX_COORDINATE
  );
}

/**
 * 3D 배경 카메라와 실시간 공간 포즈 브리지를 무할당으로 동기화한다.
 * - 송신: 활성 전송이 있을 때만 `"camera-orbit"` 포즈를 발행한다(미연결 시 O(1) 조기 종료).
 * - 수신: `applyRemoteCamera` 또는 전역 카메라 따라가기 플래그가 켜진 경우에만
 *   로컬 제스처·패닝·촬영·프레임 잠금이 아닐 때 `withoutStudioBg3dOrbitMomentum`으로
 *   카메라를 갱신하고 `invalidate()`를 호출하며, 원격 반영 직후 에코 재발행을 차단한다.
 */
export function useStudioBg3dLiveSpatialPoseSync(
  options: StudioBg3dLiveSpatialPoseSyncOptions,
): StudioBg3dLiveSpatialPoseSyncHandle {
  const liveRef = useRef(options);
  liveRef.current = options;

  const applyingRemoteRef = useRef(false);
  const suppressPublishUntilMsRef = useRef(0);
  const lastRemoteAppliedRef = useRef<LastRemoteAppliedPose>({
    active: false, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, scalarParam: 0,
  });

  const notifyLocalGestureStart = useCallback(() => {
    suppressPublishUntilMsRef.current = 0;
    lastRemoteAppliedRef.current.active = false;
  }, []);

  const publishCurrentCamera = useCallback((nowMs?: number): boolean => {
    const current = liveRef.current;
    if (
      current.enabled === false ||
      !hasActiveStudioSpatialPoseTransport() ||
      applyingRemoteRef.current ||
      current.captureInFlightRef?.current ||
      current.frameLocked ||
      current.blocked()
    ) {
      return false;
    }

    const timestamp = nowMs !== undefined ? nowMs : readNowMs();
    if (current.localGesturingRef?.current !== true && timestamp < suppressPublishUntilMsRef.current) {
      return false;
    }

    const camera = current.camera;
    const { x: px, y: py, z: pz } = camera.position;
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) return false;

    _scratchQuat.copy(camera.quaternion);
    const qLenSq =
      _scratchQuat.x * _scratchQuat.x + _scratchQuat.y * _scratchQuat.y +
      _scratchQuat.z * _scratchQuat.z + _scratchQuat.w * _scratchQuat.w;
    if (!Number.isFinite(qLenSq) || qLenSq <= QUAT_MIN_NORM_SQ) return false;
    _scratchQuat.normalize();
    const scalarParam = encodeCameraFovScalarParam(camera);

    const lastApplied = lastRemoteAppliedRef.current;
    if (lastApplied.active) {
      const dx = px - lastApplied.x, dy = py - lastApplied.y, dz = pz - lastApplied.z;
      const dot = Math.abs(
        _scratchQuat.x * lastApplied.qx + _scratchQuat.y * lastApplied.qy +
        _scratchQuat.z * lastApplied.qz + _scratchQuat.w * lastApplied.qw,
      );
      if (
        dx * dx + dy * dy + dz * dz < POSITION_DEADBAND_SQ &&
        dot > STUDIO_SPATIAL_POSE_QUATERNION_DOT_DEADBAND &&
        scalarParam === lastApplied.scalarParam
      ) {
        return false;
      }
      lastApplied.active = false;
    }

    _scratchPosePosition.x = px; _scratchPosePosition.y = py; _scratchPosePosition.z = pz;
    _scratchPoseQuaternion.x = _scratchQuat.x; _scratchPoseQuaternion.y = _scratchQuat.y;
    _scratchPoseQuaternion.z = _scratchQuat.z; _scratchPoseQuaternion.w = _scratchQuat.w;
    _scratchPublishInput.scalarParam = scalarParam;
    return publishLocalStudioSpatialPose(_scratchPublishInput, timestamp);
  }, []);

  const enabled = options.enabled !== false;

  useEffect(() => {
    if (!enabled) return;
    return subscribeRemoteStudioSpatialPose((pose: StudioSpatialPoseDatagram) => {
      if (pose.kind !== "camera-orbit") return;
      const current = liveRef.current;
      if (
        current.enabled === false ||
        (!current.applyRemoteCamera && !isStudioSpatialCameraFollowEnabled()) ||
        current.captureInFlightRef?.current ||
        current.frameLocked ||
        current.blocked() ||
        current.localGesturingRef?.current === true ||
        current.isPanning?.() === true
      ) {
        return;
      }

      const { x: px, y: py, z: pz } = pose.position;
      const { x: qx, y: qy, z: qz, w: qw } = pose.quaternion;
      const qLenSq = qx * qx + qy * qy + qz * qz + qw * qw;
      if (
        !isWithinCameraCoordinateBounds(px, py, pz) ||
        !Number.isFinite(qx) || !Number.isFinite(qy) || !Number.isFinite(qz) || !Number.isFinite(qw) ||
        !Number.isFinite(qLenSq) || qLenSq <= QUAT_MIN_NORM_SQ
      ) {
        return;
      }

      const camera = current.camera;
      let nextFov: number | null = null;
      if (camera instanceof PerspectiveCamera) {
        if (!Number.isFinite(pose.scalarParam) || pose.scalarParam < 0 || pose.scalarParam > U16_MAX) {
          return;
        }
        if (pose.scalarParam > 0) {
          const candidateFov = pose.scalarParam / 100;
          if (
            !Number.isFinite(candidateFov) ||
            candidateFov < STUDIO_BG3D_CAMERA_APPLICATION_MIN_FOV_DEGREES ||
            candidateFov > STUDIO_BG3D_CAMERA_APPLICATION_MAX_FOV_DEGREES
          ) {
            return;
          }
          nextFov = candidateFov;
        }
      }

      const controls =
        current.controls && (current.controls.object === undefined || current.controls.object === camera)
          ? current.controls
          : null;
      const rawDistance = controls ? camera.position.distanceTo(controls.target) : 0;
      const orbitDistance = Number.isFinite(rawDistance) && rawDistance >= 0.01 ? rawDistance : 1;

      _scratchQuat.set(qx, qy, qz, qw).normalize();
      if (
        !Number.isFinite(_scratchQuat.x) || !Number.isFinite(_scratchQuat.y) ||
        !Number.isFinite(_scratchQuat.z) || !Number.isFinite(_scratchQuat.w)
      ) {
        return;
      }
      if (controls) {
        _scratchForward.set(0, 0, -1).applyQuaternion(_scratchQuat);
        _scratchTarget.set(px, py, pz).addScaledVector(_scratchForward, orbitDistance);
        if (!isWithinCameraCoordinateBounds(_scratchTarget.x, _scratchTarget.y, _scratchTarget.z)) {
          return;
        }
      }

      applyingRemoteRef.current = true;
      try {
        const applied = withoutStudioBg3dOrbitMomentum(controls, () => {
          camera.position.set(px, py, pz);
          camera.quaternion.copy(_scratchQuat);
          if (camera instanceof PerspectiveCamera && nextFov !== null) {
            camera.fov = nextFov;
            camera.updateProjectionMatrix();
          }
          if (controls) {
            controls.target.copy(_scratchTarget);
            if (!isWithinCameraCoordinateBounds(controls.target.x, controls.target.y, controls.target.z)) {
              return false;
            }
          }
          camera.updateMatrixWorld();
          return true;
        });
        if (!applied) return;

        const lastApplied = lastRemoteAppliedRef.current;
        lastApplied.active = true;
        lastApplied.x = camera.position.x; lastApplied.y = camera.position.y; lastApplied.z = camera.position.z;
        lastApplied.qx = camera.quaternion.x; lastApplied.qy = camera.quaternion.y;
        lastApplied.qz = camera.quaternion.z; lastApplied.qw = camera.quaternion.w;
        lastApplied.scalarParam = encodeCameraFovScalarParam(camera);
        suppressPublishUntilMsRef.current = readNowMs() + REMOTE_APPLY_ECHO_GUARD_MS;
      } finally {
        applyingRemoteRef.current = false;
      }

      current.invalidate();
    });
  }, [enabled]);

  return useMemo(
    () => ({ publishCurrentCamera, notifyLocalGestureStart }),
    [publishCurrentCamera, notifyLocalGestureStart],
  );
}
