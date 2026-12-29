import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import type * as THREE from "three";

import {
  hasActiveStudioSpatialPoseTransport,
  isLocalStudioSpatialPoseActor,
  publishLocalStudioSpatialPose,
  subscribeRemoteStudioSpatialPose,
} from "../live/studio-live-spatial-pose-bridge";
import type { StudioSpatialPoseDatagram } from "../live/studio-live-spatial-pose-datagram";
import { StudioSpatialPoseInterpolator } from "../live/studio-live-spatial-pose-interpolator";

import type { StudioBg3dDirectionalLightSettings } from "./studio-bg3d-scene-document";
import {
  STUDIO_BG3D_SHADOW_DEFAULT_LIGHT_DISTANCE,
  type StudioBg3dDirectionalShadowFit,
} from "./studio-bg3d-shadow-frustum";

export type StudioBg3dLightRigSlot = "key" | "fill";

export const STUDIO_BG3D_LIGHT_RIG_SLOT_FILL_BIT = 0x8000 as const;
export const STUDIO_BG3D_LIGHT_RIG_INTENSITY_MASK = 0x7fff as const;
export const STUDIO_BG3D_LIGHT_RIG_INTENSITY_MIN = 0 as const;
export const STUDIO_BG3D_LIGHT_RIG_INTENSITY_MAX = 20 as const;
export const STUDIO_BG3D_LIGHT_RIG_INTENSITY_SCALE = 1_000 as const;
export const STUDIO_BG3D_LIGHT_RIG_INTENSITY_MAX_ENCODED = 20_000 as const;

const DIRECTION_MIN_LENGTH = 1e-6;
const U16_MAX = 0xffff;
const REMOTE_PREVIEW_IDLE_MS = 2_000;

interface LightPreview {
  readonly light: THREE.DirectionalLight;
  readonly position: THREE.Vector3;
  readonly cameraUp: THREE.Vector3 | null;
  intensity: number;
}

const _scratchPublishPos = { x: 0, y: 0, z: 1 };
const _scratchPublishQuat = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });
const _scratchPublishInput = {
  kind: "light-rig" as const,
  position: _scratchPublishPos,
  quaternion: _scratchPublishQuat,
  scalarParam: 0,
};

const _scratchIncomingPos = { x: 0, y: 0, z: 1 };
const _scratchIncomingQuat = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });
const _scratchIncomingPose: {
  kind: "light-rig";
  actorId: number;
  sequence: number;
  position: { x: number; y: number; z: number };
  quaternion: { readonly x: number; readonly y: number; readonly z: number; readonly w: number };
  scalarParam: number;
} = {
  kind: "light-rig",
  actorId: 0,
  sequence: 0,
  position: _scratchIncomingPos,
  quaternion: _scratchIncomingQuat,
  scalarParam: 0,
};

export interface StudioBg3dUnpackedLightRigScalar {
  readonly slot: StudioBg3dLightRigSlot;
  readonly intensity: number;
}

export interface StudioBg3dLiveLightRigPoseSyncOptions {
  readonly slot?: StudioBg3dLightRigSlot;
  readonly lightRef: RefObject<THREE.DirectionalLight | null>;
  readonly fit: StudioBg3dDirectionalShadowFit;
  readonly intensity: number;
  readonly castShadow: boolean;
  readonly invalidate: () => void;
  readonly onShadowDirty?: () => void;
  readonly enabled?: boolean;
  readonly localActorId?: number | null;
}

export interface StudioBg3dLiveLightRigPoseSyncHandle {
  /** 정본 prop 변경·비활성·숨김·언마운트 시 원격 조명 미리보기와 대기 rAF를 즉시 중단한다. */
  readonly cancelRemotePreview: () => void;
}

function readNowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function isDocumentHidden(): boolean {
  return (
    typeof document !== "undefined" &&
    (document.hidden === true || document.visibilityState === "hidden")
  );
}

function isSameActor(remoteActorId: number, localActorId: number | null | undefined): boolean {
  return (
    typeof localActorId === "number" &&
    Number.isInteger(localActorId) &&
    localActorId >= 0 &&
    (remoteActorId >>> 0) === (localActorId >>> 0)
  );
}

function canonicalZero(value: number): number {
  return value === 0 ? 0 : value;
}

/**
 * Key/Fill 슬롯(bit 15)과 `[0, 20]` 클램프 세기(하위 15비트, 해상도 `0.001`)를
 * `uint16` `scalarParam`으로 패킹한다.
 */
export function packStudioBg3dLightRigScalarParam(
  slot: StudioBg3dLightRigSlot,
  intensity: number,
): number {
  const slotBit = slot === "fill" ? STUDIO_BG3D_LIGHT_RIG_SLOT_FILL_BIT : 0;
  const finite = Number.isFinite(intensity) ? intensity : STUDIO_BG3D_LIGHT_RIG_INTENSITY_MIN;
  const clamped = Math.min(
    STUDIO_BG3D_LIGHT_RIG_INTENSITY_MAX,
    Math.max(STUDIO_BG3D_LIGHT_RIG_INTENSITY_MIN, finite),
  );
  const quantized = Math.round(clamped * STUDIO_BG3D_LIGHT_RIG_INTENSITY_SCALE);
  return (slotBit | (quantized & STUDIO_BG3D_LIGHT_RIG_INTENSITY_MASK)) >>> 0;
}

/**
 * `uint16` `scalarParam`에서 Key/Fill 슬롯과 세기를 복원한다.
 * 범위를 벗어나거나 비정수인 값은 fail-closed로 `null`을 반환한다.
 */
export function unpackStudioBg3dLightRigScalarParam(
  scalarParam: number,
): StudioBg3dUnpackedLightRigScalar | null {
  if (!Number.isInteger(scalarParam) || scalarParam < 0 || scalarParam > U16_MAX) {
    return null;
  }
  const slot: StudioBg3dLightRigSlot =
    (scalarParam & STUDIO_BG3D_LIGHT_RIG_SLOT_FILL_BIT) !== 0 ? "fill" : "key";
  const quantized = scalarParam & STUDIO_BG3D_LIGHT_RIG_INTENSITY_MASK;
  if (quantized > STUDIO_BG3D_LIGHT_RIG_INTENSITY_MAX_ENCODED) {
    return null;
  }
  return {
    slot,
    intensity: quantized / STUDIO_BG3D_LIGHT_RIG_INTENSITY_SCALE,
  };
}

/**
 * 로컬 Key/Fill 방향광의 정규화 방향 벡터와 세기를 `"light-rig"` 휘발성 포즈로 무할당 발행한다.
 * 활성 전송이 없으면 O(1)로 즉시 `false`를 반환하며, 영벡터·비유한 방향·비유한 세기는 거부한다.
 */
export function publishLocalStudioBg3dLightRigPose(
  channel: StudioBg3dLightRigSlot,
  light: StudioBg3dDirectionalLightSettings,
  nowMs?: number,
): boolean {
  if (!hasActiveStudioSpatialPoseTransport()) return false;
  if (
    (channel !== "key" && channel !== "fill") ||
    !light ||
    !Array.isArray(light.direction) ||
    light.direction.length !== 3 ||
    !Number.isFinite(light.intensity)
  ) {
    return false;
  }
  const dx = light.direction[0];
  const dy = light.direction[1];
  const dz = light.direction[2];
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dz)) {
    return false;
  }
  const length = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(length) || length < DIRECTION_MIN_LENGTH) {
    return false;
  }

  _scratchPublishPos.x = canonicalZero(dx / length);
  _scratchPublishPos.y = canonicalZero(dy / length);
  _scratchPublishPos.z = canonicalZero(dz / length);
  _scratchPublishInput.scalarParam = packStudioBg3dLightRigScalarParam(channel, light.intensity);
  return publishLocalStudioSpatialPose(_scratchPublishInput, nowMs);
}

function resolveLightDistance(fit: StudioBg3dDirectionalShadowFit): number {
  const dx = fit.position[0] - fit.target[0];
  const dy = fit.position[1] - fit.target[1];
  const dz = fit.position[2] - fit.target[2];
  const distance = Math.hypot(dx, dy, dz);
  return Number.isFinite(distance) && distance > 1e-4
    ? distance
    : STUDIO_BG3D_SHADOW_DEFAULT_LIGHT_DISTANCE;
}

/**
 * 원격 `"light-rig"` 포즈를 해당 슬롯(Key/Fill)의 Three.js `DirectionalLight`에
 * 120Hz 수요 구동 보간으로 명령형 적용한다(React 리렌더 0회 · 유휴 rAF 0회).
 */
export function useStudioBg3dLiveLightRigPoseSync(
  options: StudioBg3dLiveLightRigPoseSyncOptions,
): StudioBg3dLiveLightRigPoseSyncHandle {
  const liveRef = useRef(options);
  const previewRef = useRef<LightPreview | null>(null);
  const expiryRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const interpolatorRef = useRef<StudioSpatialPoseInterpolator | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastSampleMsRef = useRef(0);
  const fallbackDirRef = useRef({ x: 0, y: 1, z: 0 });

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
    }
    const preview = previewRef.current;
    if (!preview) return;
    previewRef.current = null;
    const { light } = preview;
    const { fit, intensity, invalidate } = liveRef.current;
    // 마지막 원격 값이 남아 있는 항목만 돌려놓는다. 그 뒤의 로컬 조작은 보존한다.
    if (light.position.equals(preview.position)) light.position.set(...fit.position);
    if (light.intensity === preview.intensity) light.intensity = intensity;
    if (preview.cameraUp) {
      if (light.shadow.camera.up.equals(preview.cameraUp)) light.shadow.camera.up.set(...fit.cameraUp);
      light.shadow.needsUpdate = true;
      liveRef.current.onShadowDirty?.();
    }
    light.updateMatrixWorld(true);
    invalidate();
  }, [cancelPendingRaf]);

  useLayoutEffect(() => {
    if (previewRef.current && previewRef.current.light !== options.lightRef.current) cancelRemotePreview();
    liveRef.current = options;
  });

  const applyPoseToLight = useCallback((pose: StudioSpatialPoseDatagram): boolean => {
    const current = liveRef.current;
    const light = current.lightRef.current;
    if (
      current.slot === undefined ||
      current.enabled === false ||
      isDocumentHidden() ||
      !light
    ) {
      return false;
    }
    const unpacked = unpackStudioBg3dLightRigScalarParam(pose.scalarParam);
    if (!unpacked || unpacked.slot !== current.slot) return false;

    const { x: px, y: py, z: pz } = pose.position;
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) return false;

    const previous = previewRef.current;
    if (previous && (
      previous.light !== light || !light.position.equals(previous.position)
      || light.intensity !== previous.intensity
      || (previous.cameraUp && !light.shadow.camera.up.equals(previous.cameraUp))
    )) {
      cancelRemotePreview();
      return false;
    }
    const preview = previous ?? {
      light, position: light.position.clone(), intensity: light.intensity,
      cameraUp: current.castShadow ? light.shadow.camera.up.clone() : null,
    };
    previewRef.current = preview;

    let ndx: number;
    let ndy: number;
    let ndz: number;
    const dirLen = Math.hypot(px, py, pz);
    if (Number.isFinite(dirLen) && dirLen >= DIRECTION_MIN_LENGTH) {
      ndx = px / dirLen;
      ndy = py / dirLen;
      ndz = pz / dirLen;
    } else {
      ndx = fallbackDirRef.current.x;
      ndy = fallbackDirRef.current.y;
      ndz = fallbackDirRef.current.z;
    }

    const distance = resolveLightDistance(current.fit);
    preview.position.set(
      current.fit.target[0] + ndx * distance,
      current.fit.target[1] + ndy * distance,
      current.fit.target[2] + ndz * distance,
    );
    light.position.copy(preview.position);
    preview.intensity = unpacked.intensity;
    light.intensity = preview.intensity;
    light.updateMatrixWorld(true);
    if (preview.cameraUp) {
      if (Math.abs(ndy) < 0.98) preview.cameraUp.set(0, 1, 0);
      else preview.cameraUp.set(0, 0, 1);
      light.shadow.camera.up.copy(preview.cameraUp);
      light.shadow.needsUpdate = true;
      current.onShadowDirty?.();
    }
    current.invalidate();
    return true;
  }, [cancelRemotePreview]);

  const { fit } = options;
  const fitPosX = fit.position[0];
  const fitPosY = fit.position[1];
  const fitPosZ = fit.position[2];
  const fitTargetX = fit.target[0];
  const fitTargetY = fit.target[1];
  const fitTargetZ = fit.target[2];
  const fitCameraUpX = fit.cameraUp[0];
  const fitCameraUpY = fit.cameraUp[1];
  const fitCameraUpZ = fit.cameraUp[2];
  const {
    left: fitLeft,
    right: fitRight,
    top: fitTop,
    bottom: fitBottom,
    near: fitNear,
    far: fitFar,
    bias: fitBias,
    normalBias: fitNormalBias,
    mapSize: fitMapSize,
  } = fit;

  useLayoutEffect(() => {
    // 촬영 진입 시 렌더러가 같은 장면을 읽기 전에 임시 조명을 걷는다.
    cancelRemotePreview();
  }, [
    options.slot,
    options.enabled,
    options.castShadow,
    fitPosX,
    fitPosY,
    fitPosZ,
    fitTargetX,
    fitTargetY,
    fitTargetZ,
    fitCameraUpX,
    fitCameraUpY,
    fitCameraUpZ,
    fitLeft,
    fitRight,
    fitTop,
    fitBottom,
    fitNear,
    fitFar,
    fitBias,
    fitNormalBias,
    fitMapSize,
    options.intensity,
    cancelRemotePreview,
  ]);

  const active = options.slot !== undefined && options.enabled !== false;

  useEffect(() => {
    if (!active) return;

    const requestStep = () => {
      const id = globalThis.requestAnimationFrame(timestamp => {
        // 이미 전달 대기 중이던 프레임은 다음 미리보기의 보간기를 건드리지 않는다.
        if (rafIdRef.current === id) stepFrame(timestamp);
      });
      rafIdRef.current = id;
    };

    const stepFrame = (rafTimestamp: number) => {
      rafIdRef.current = null;
      const current = liveRef.current;
      if (
        current.slot === undefined ||
        current.enabled === false ||
        isDocumentHidden() ||
        !current.lightRef.current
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
      if (!applyPoseToLight(stepped)) return;

      if (!interpolator.isSettled() && typeof globalThis.requestAnimationFrame === "function") {
        requestStep();
      }
    };

    const unsubscribe = subscribeRemoteStudioSpatialPose((pose: StudioSpatialPoseDatagram) => {
      if (pose.kind !== "light-rig") return;
      const current = liveRef.current;
      if (
        current.slot === undefined ||
        current.enabled === false ||
        isDocumentHidden() ||
        !current.lightRef.current
      ) {
        return;
      }
      if (
        isSameActor(pose.actorId, current.localActorId) ||
        isLocalStudioSpatialPoseActor(pose.actorId)
      ) {
        return;
      }

      const unpacked = unpackStudioBg3dLightRigScalarParam(pose.scalarParam);
      if (!unpacked || unpacked.slot !== current.slot) return;

      const { x: rx, y: ry, z: rz } = pose.position;
      if (!Number.isFinite(rx) || !Number.isFinite(ry) || !Number.isFinite(rz)) return;
      const length = Math.hypot(rx, ry, rz);
      if (!Number.isFinite(length) || length < DIRECTION_MIN_LENGTH) return;

      const ndx = canonicalZero(rx / length);
      const ndy = canonicalZero(ry / length);
      const ndz = canonicalZero(rz / length);
      _scratchIncomingPose.actorId = pose.actorId;
      _scratchIncomingPose.sequence = pose.sequence;
      _scratchIncomingPos.x = ndx;
      _scratchIncomingPos.y = ndy;
      _scratchIncomingPos.z = ndz;
      _scratchIncomingPose.scalarParam = pose.scalarParam;

      const nowMs = readNowMs();
      const interpolator = getInterpolator();
      const outcome = interpolator.pushSample(_scratchIncomingPose, nowMs);
      if (outcome === "rejected") return;
      fallbackDirRef.current.x = ndx;
      fallbackDirRef.current.y = ndy;
      fallbackDirRef.current.z = ndz;
      lastSampleMsRef.current = nowMs;
      if (expiryRef.current !== null) clearTimeout(expiryRef.current);
      expiryRef.current = setTimeout(cancelRemotePreview, REMOTE_PREVIEW_IDLE_MS);

      if (outcome === "snapped") {
        cancelPendingRaf();
        const snapped = interpolator.getCurrentPose();
        if (snapped) applyPoseToLight(snapped);
        return;
      }
      if (typeof globalThis.requestAnimationFrame !== "function") {
        const converged = interpolator.step(nowMs + 10_000) ?? interpolator.getCurrentPose();
        if (converged) applyPoseToLight(converged);
        return;
      }
      if (!interpolator.isSettled() && rafIdRef.current === null) {
        requestStep();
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
  }, [active, applyPoseToLight, cancelPendingRaf, cancelRemotePreview, getInterpolator]);

  return useMemo(() => ({ cancelRemotePreview }), [cancelRemotePreview]);
}
