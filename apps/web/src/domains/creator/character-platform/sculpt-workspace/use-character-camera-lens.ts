/**
 * 캐릭터 조형 뷰포트 카메라에 렌즈(35mm 환산 초점거리)를 적용한다.
 *
 * - 초점거리의 정본은 카메라 화각이다. 프리셋·초기화·배경 맞춤이 화각을 바꾸면 몇 프레임 동안 카메라를 읽어
 *   표시 값을 맞춘다(카메라 프리셋은 다음 프레임에 적용되므로 곧바로 읽지 않는다).
 * - 「피사체 크기 유지」가 켜져 있으면 포즈를 취한 캐릭터의 실제 정점 경계(설정화 맞춤과 같은
 *   `measureCharacterTurnaroundBounds`)를 한 번 재서 렌즈 창이 열려 있는 동안 다시 쓰고, 카메라를 시선 축을
 *   따라 옮긴다(`planCharacterLensChange`). 경계를 재지 못하면 궤도 회전 중심을 기준으로 맞춘다.
 * - 끌기처럼 값이 빠르게 바뀌면 마지막 값만 적용한다.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Camera, Object3D } from "three";

import {
  applyCharacterLensFocalToCamera,
  CHARACTER_LENS_DEFAULT_MM,
  characterLensFocalToFovDeg,
  characterLensFovToFocalMm,
  clampCharacterLensFocal,
  roundCharacterLensFocal,
} from "./character-camera-lens";
import { planCharacterLensChange } from "./character-camera-lens-dolly";
import { measureCharacterTurnaroundBounds } from "./character-sculpt-turnaround-plan";

import type { CharacterLensDollyOutcome, CharacterLensSubjectBounds } from "./character-camera-lens-dolly";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { ViewportApi } from "../../vrm/StudioVrmPoserTypes";

/** 마지막 적용 결과. `no-camera`는 3D 카메라가 아직 없어 값만 기억했다는 뜻이다. */
export type CharacterLensApplyStatus = CharacterLensDollyOutcome | "no-camera";

export interface CharacterCameraLensController {
  /** 표시용 초점거리(0.1mm 단위). 카메라가 범위 밖 화각이면 범위 밖 값일 수 있다. */
  readonly focalMm: number;
  readonly fovDeg: number;
  readonly status: CharacterLensApplyStatus | null;
  /** 초점거리를 바꾼다. 범위(12~200mm) 안으로 맞춘 뒤 적용한다. */
  readonly setFocal: (focalMm: number, keepSubjectSize: boolean) => void;
  /** 카메라 화각을 읽어 표시 값을 맞춘다. 적용 중이면 건너뛴다. */
  readonly syncFromCamera: () => void;
  /** 렌즈 창을 새로 열 때 부른다. 캐릭터 경계를 다시 잰다. */
  readonly beginSession: () => void;
}

interface LensRequest {
  readonly focal: number;
  readonly keep: boolean;
}

interface BoundsCache {
  readonly scene: unknown;
  readonly session: number;
  readonly promise: Promise<CharacterLensSubjectBounds | null>;
}

/** 프리셋 전환 뒤 카메라 화각을 따라 읽을 프레임 수(카메라 감독은 잠금이 풀린 다음 프레임에 적용한다). */
const SYNC_FRAMES = 24;

function viewportApiOf(h: StudioVrmPoserHost): ViewportApi | null {
  const api: ViewportApi | null | undefined = h.viewportApiRef?.current;
  return api && typeof api.readCamera === "function" && typeof api.restoreCamera === "function" ? api : null;
}

function cameraFovOf(h: StudioVrmPoserHost): number | null {
  const fromApi = viewportApiOf(h)?.readCamera()?.fovDegrees;
  if (typeof fromApi === "number" && fromApi > 0 && fromApi < 180) return fromApi;
  const camera: unknown = h.captureRef?.current?.camera;
  if (typeof camera !== "object" || camera === null || !("fov" in camera)) return null;
  return typeof camera.fov === "number" && camera.fov > 0 && camera.fov < 180 ? camera.fov : null;
}

/** 포즈·표정이 반영된 캐릭터의 보이는 정점 경계. 잴 수 없으면 null(회전 중심 기준으로 맞춘다). */
async function measureSubjectBounds(h: StudioVrmPoserHost): Promise<CharacterLensSubjectBounds | null> {
  const scene: unknown = h.vrm?.scene;
  const camera: unknown = h.captureRef?.current?.camera;
  if (!(scene instanceof Object3D) || !(camera instanceof Camera)) return null;
  try {
    const box = await measureCharacterTurnaroundBounds(scene, camera);
    return { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] };
  } catch {
    // 인스턴스 메시·빈 장면·정점 한도처럼 경계를 못 재는 모델은 회전 중심 기준 돌리로 대신한다.
    return null;
  }
}

function cameraMutationLocked(h: StudioVrmPoserHost): boolean {
  return Boolean(h.captureOperationRef?.current || h.isCapturing || h.isThumbnailCapturing
    || h.isSharingPose || h.broadcastPreviewActive || h.vrmCreativeReadOnly);
}

export function useCharacterCameraLens(h: StudioVrmPoserHost, disabled = false): CharacterCameraLensController {
  const [focalMm, setFocalMm] = useState(CHARACTER_LENS_DEFAULT_MM);
  const [status, setStatus] = useState<CharacterLensApplyStatus | null>(null);
  const hostRef = useRef(h);
  const disabledRef = useRef(disabled);
  const aliveRef = useRef(true);
  const pendingRef = useRef<LensRequest | null>(null);
  const busyRef = useRef(false);
  const sessionRef = useRef(0);
  const boundsRef = useRef<BoundsCache | null>(null);

  useLayoutEffect(() => { hostRef.current = h; });
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const boundsFor = useCallback((host: StudioVrmPoserHost): Promise<CharacterLensSubjectBounds | null> => {
    const scene: unknown = host.vrm?.scene;
    const cached = boundsRef.current;
    if (cached && cached.scene === scene && cached.session === sessionRef.current) return cached.promise;
    const promise = measureSubjectBounds(host);
    boundsRef.current = { scene, session: sessionRef.current, promise };
    return promise;
  }, []);

  const syncFromCamera = useCallback(() => {
    if (busyRef.current || pendingRef.current !== null) return;
    const fov = cameraFovOf(hostRef.current);
    if (fov === null) return;
    const focal = roundCharacterLensFocal(characterLensFovToFocalMm(fov));
    setFocalMm((current) => (current === focal ? current : focal));
  }, []);

  useLayoutEffect(() => {
    if (disabled && !disabledRef.current) {
      // 저장·캡처가 끝나기 전에 시작한 비동기 측정을 새 세션에 적용하지 않는다.
      sessionRef.current += 1;
      pendingRef.current = null;
      boundsRef.current = null;
      syncFromCamera();
    }
    disabledRef.current = disabled;
  }, [disabled, syncFromCamera]);

  const flush = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    let shouldSync = false;
    try {
      for (let request = pendingRef.current; request !== null; request = pendingRef.current) {
        pendingRef.current = null;
        const host = hostRef.current;
        if (disabledRef.current || cameraMutationLocked(host)) {
          shouldSync = true;
          continue;
        }
        const api = viewportApiOf(host);
        if (!api || !api.readCamera()) {
          const applied = applyCharacterLensFocalToCamera(host.captureRef?.current?.camera, request.focal);
          if (applied) host.invalidateViewport?.();
          if (aliveRef.current) setStatus(applied ? "fov-only" : "no-camera");
          continue;
        }
        const session = sessionRef.current;
        const model = host.vrm;
        const cameraId = host.activeCameraId;
        const resetNonce = host.viewResetNonce;
        const captureCamera = host.captureRef?.current?.camera;
        const bounds = request.keep ? await boundsFor(host) : null;
        if (!aliveRef.current) return;
        // 경계를 재는 사이 모델·시점이 바뀌면 이전 렌즈 요청은 폐기한다.
        const liveHost = hostRef.current;
        if (viewportApiOf(liveHost) !== api || liveHost.vrm !== model || liveHost.activeCameraId !== cameraId
          || liveHost.viewResetNonce !== resetNonce || sessionRef.current !== session
          || liveHost.captureRef?.current?.camera !== captureCamera
          || disabledRef.current || cameraMutationLocked(liveHost)) {
          boundsRef.current = null;
          shouldSync = true;
          continue;
        }
        if (pendingRef.current !== null) continue;
        const camera = api.readCamera();
        if (!camera) {
          setStatus("no-camera");
          continue;
        }
        const plan = planCharacterLensChange({
          camera, nextFovDeg: characterLensFocalToFovDeg(request.focal), keepSubjectSize: request.keep, bounds,
        });
        api.restoreCamera(plan.camera, { fitOrbitDistance: true });
        setStatus(plan.outcome);
      }
    } finally {
      busyRef.current = false;
      if (shouldSync && aliveRef.current) syncFromCamera();
    }
  }, [boundsFor, syncFromCamera]);

  const setFocal = useCallback((nextFocalMm: number, keepSubjectSize: boolean) => {
    if (disabledRef.current || cameraMutationLocked(hostRef.current)) return;
    const focal = roundCharacterLensFocal(clampCharacterLensFocal(nextFocalMm));
    setFocalMm(focal);
    pendingRef.current = { focal, keep: keepSubjectSize };
    void flush();
  }, [flush]);

  const beginSession = useCallback(() => {
    sessionRef.current += 1;
    boundsRef.current = null;
    setStatus(null);
  }, []);

  const activeCameraId: unknown = h.activeCameraId;
  const viewResetNonce: unknown = h.viewResetNonce;
  const hostStatus: unknown = h.status;
  const vrm: unknown = h.vrm;
  useEffect(() => {
    if (typeof requestAnimationFrame !== "function") {
      syncFromCamera();
      return;
    }
    let frames = 0;
    let handle = requestAnimationFrame(function follow() {
      syncFromCamera();
      frames += 1;
      if (frames < SYNC_FRAMES) handle = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(handle);
  }, [activeCameraId, viewResetNonce, hostStatus, vrm, syncFromCamera]);

  return {
    focalMm,
    fovDeg: characterLensFocalToFovDeg(Math.max(focalMm, 0.1)),
    status,
    setFocal,
    syncFromCamera,
    beginSession,
  };
}
