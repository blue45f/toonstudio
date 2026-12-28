/**
 * Canvas VRM actor extracted from `StudioVrmPoser.tsx` (behavior unchanged).
 */
import {
  useFrame,
  useThree,
  type ThreeEvent,
} from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { holdStudioVrmFingerRotations } from "./studio-vrm-rendered-fingers";
import { createStudioVrmWebcamHandPreview } from "./studio-vrm-webcam-hand-preview";
import {
  HEAD_BONE_SMOOTHER,
  VrmBoneSmoother,
} from "./studio-vrm-bone-smoother";
import {
  applyExpressionWeightsToVrm,
  applyVrmCustomColors,
  applyVrmMaterialFx,
  repairVrmTexturedNearBlackLitFactors,
  applyPoserVisualState,
} from "./studio-vrm-poser-utils";
import { beginStudioVrmTexturePaintContact, interruptedStudioVrmTexturePaint } from "./studio-vrm-texture-paint-contacts";
import {
  isStudioVrmTexturePaintBrushProductBlocked,
} from "./StudioVrmPoserTypes";
import {
  VRM_FRAME_BASE_PRIORITY,
  applyRotationToVrm,
  readVrmWebcamRest,
  studioVrmTexturePaintHit,
  studioVrmTexturePaintPressure,
  studioVrmSurfacePaintPointerSample,
  studioVrmTexturePaintOneShotTapMoved,
  type StudioVrmTexturePaintPointerCaptureTarget,
  type StudioVrmTexturePaintPendingOneShotTap,
} from "./StudioVrmViewportUtils";
import {
  createStudioVrmActorFrameCache,
  stepStudioVrmActorFrame,
  type StudioVrmActorProps,
} from "./studio-vrm-actor-frame-step";

import { useStudioVrmSurfacePaintTool } from "./useStudioVrmSurfacePaintTool";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

export function VrmActor({
  bodyRotation,
  customBones,
  customYOffset,
  poseTranslations,
  expressionWeights,
  vrm,
  customColors,
  materialFx,
  webcamActive,
  trackingDataRef,
  idleAnimation,
  capturePaused = false,
  fingerEdits,
  authoredFingerEdits,
  authoredLocks,
  autoGripFingerOverrides,
  lockedPoseBones,
  documentLockedBonesRef,
  bodyScale,
  rigRevision,
  texturePaintEnabled,
  texturePaintMutationBlockedRef,
  texturePaintRuntime,
  texturePaintSettings,
  texturePaintEyedropperActive,
  onTexturePaintColorSampled,
  onTexturePaintEyedropperComplete,
  onTexturePaintSurfaceStateChange,
}: StudioVrmActorProps) {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const invalidate = useThree((state) => state.invalidate);
  const texturePaintRuntimeRef = useRef(texturePaintRuntime);
  const texturePaintSettingsRef = useRef(texturePaintSettings);
  const texturePaintEnabledRef = useRef(texturePaintEnabled);
  const texturePaintEyedropperActiveRef = useRef(texturePaintEyedropperActive);
  const texturePaintColorSampledRef = useRef(onTexturePaintColorSampled);
  const texturePaintEyedropperCompleteRef = useRef(onTexturePaintEyedropperComplete);
  const texturePaintSurfaceStateChangeRef = useRef(onTexturePaintSurfaceStateChange);
  const texturePaintOneShotGenerationRef = useRef(0);
  const texturePaintOneShotAbortRef = useRef<AbortController | null>(null);
  const texturePaintOneShotBusyRef = useRef(false);
  const texturePaintPendingOneShotTapRef =
    useRef<StudioVrmTexturePaintPendingOneShotTap | null>(null);
  const texturePaintContactRef = useRef<PointerEvent | null>(null); // 칠하기 · 채우기를 시작한 접촉의 마지막 이벤트
  const texturePaintPointerIdRef = useRef<number | null>(null);
  const texturePaintCaptureTargetRef = useRef<{
    releasePointerCapture(pointerId: number): void;
  } | null>(null);
  const finishTexturePaintRef = useRef<(pointerId?: number) => void>(() => undefined);
  const cancelTexturePaintRef = useRef<(pointerId?: number) => void>(() => undefined);
  const texturePaintSurfacePointerIdRef = useRef<number | null>(null);
  const texturePaintSurfaceCaptureTargetRef = useRef<{
    releasePointerCapture(pointerId: number): void;
  } | null>(null);
  const finishTexturePaintSurfaceRef = useRef<(pointerId?: number) => void>(() => undefined);
  const cancelTexturePaintSurfaceRef = useRef<(
    reason: "disabled" | "device-failure" | "lost-capture" | "pointer-cancel" | "pointer-leave" | "tool-change" | "unmount" | "window-blur",
    pointerId?: number,
  ) => void>(() => undefined);
  const texturePaintSurfaceCameraPointRef = useRef(new THREE.Vector3());
  const texturePaintViewportHeightRef = useRef<number>(0);
  const texturePaintSurfaceToolRef = useStudioVrmSurfacePaintTool(texturePaintSurfaceStateChangeRef);

  const releaseTexturePaintPendingOneShotCapture = useCallback(
    (pending: StudioVrmTexturePaintPendingOneShotTap) => {
      const captureTarget = pending.captureTarget;
      pending.captureTarget = null;
      if (!captureTarget) return;
      try {
        captureTarget.releasePointerCapture(pending.pointerId);
      } catch {
        // Pointer cancellation or native pointerup may already have released capture.
      }
    },
    [],
  );

  const cancelTexturePaintPendingOneShotTap = useCallback(
    (matchingPointerId?: number): boolean => {
      const pending = texturePaintPendingOneShotTapRef.current;
      if (
        !pending
        || (matchingPointerId !== undefined && pending.pointerId !== matchingPointerId)
      ) {
        return false;
      }
      texturePaintPendingOneShotTapRef.current = null;
      releaseTexturePaintPendingOneShotCapture(pending);
      return true;
    },
    [releaseTexturePaintPendingOneShotCapture],
  );

  const runTexturePaintOneShot = useCallback(
    (pending: StudioVrmTexturePaintPendingOneShotTap) => {
      if (
        texturePaintMutationBlockedRef.current
        || !texturePaintEnabledRef.current
        || texturePaintRuntimeRef.current !== pending.runtime
        || texturePaintOneShotBusyRef.current
      ) {
        return;
      }

      const generation = texturePaintOneShotGenerationRef.current + 1;
      texturePaintOneShotGenerationRef.current = generation;
      texturePaintOneShotBusyRef.current = true;
      const controller = new AbortController();
      texturePaintOneShotAbortRef.current = controller;
      pending.runtime.clearError();
      const operation = pending.kind === "sample"
        ? pending.runtime.sampleBaseColor({
            hit: pending.hit,
            signal: controller.signal,
          })
        : pending.runtime.fillBaseColor({
            hit: pending.hit,
            color: pending.settings.color,
            tolerance: pending.settings.fillTolerance,
            scope: pending.settings.fillScope,
            signal: controller.signal,
          });

      void operation.then((result) => {
        if (generation !== texturePaintOneShotGenerationRef.current) return;
        if (pending.kind === "sample" && result.ok && typeof result.value !== "boolean") {
          texturePaintColorSampledRef.current(result.value.color);
          if (pending.explicitEyedropper) texturePaintEyedropperCompleteRef.current();
        }
        invalidate();
      }).catch(() => {
        if (generation === texturePaintOneShotGenerationRef.current) invalidate();
      }).finally(() => {
        if (generation === texturePaintOneShotGenerationRef.current) {
          if (texturePaintOneShotAbortRef.current === controller) {
            texturePaintOneShotAbortRef.current = null;
          }
          texturePaintOneShotBusyRef.current = false;
        }
      });
    },
    [invalidate, texturePaintMutationBlockedRef],
  );

  const finishTexturePaintPendingOneShotTap = useCallback(
    (
      pointerId: number,
      clientX: number,
      clientY: number,
    ): boolean => {
      const pending = texturePaintPendingOneShotTapRef.current;
      if (!pending || pending.pointerId !== pointerId) return false;
      texturePaintPendingOneShotTapRef.current = null;
      releaseTexturePaintPendingOneShotCapture(pending);
      if (studioVrmTexturePaintOneShotTapMoved(pending, clientX, clientY)) return true;
      runTexturePaintOneShot(pending);
      return true;
    },
    [releaseTexturePaintPendingOneShotCapture, runTexturePaintOneShot],
  );

  useEffect(() => {
    texturePaintRuntimeRef.current = texturePaintRuntime;
    texturePaintSettingsRef.current = texturePaintSettings;
    texturePaintEnabledRef.current = texturePaintEnabled;
    texturePaintEyedropperActiveRef.current = texturePaintEyedropperActive;
    texturePaintColorSampledRef.current = onTexturePaintColorSampled;
    texturePaintEyedropperCompleteRef.current = onTexturePaintEyedropperComplete;
    texturePaintSurfaceStateChangeRef.current = onTexturePaintSurfaceStateChange;
  }, [
    onTexturePaintColorSampled,
    onTexturePaintEyedropperComplete,
    onTexturePaintSurfaceStateChange,
    texturePaintEnabled,
    texturePaintEyedropperActive,
    texturePaintRuntime,
    texturePaintSettings,
  ]);

  useEffect(() => () => {
    cancelTexturePaintPendingOneShotTap();
    texturePaintOneShotGenerationRef.current += 1;
    texturePaintOneShotAbortRef.current?.abort();
    texturePaintOneShotAbortRef.current = null;
    texturePaintOneShotBusyRef.current = false;
  }, [cancelTexturePaintPendingOneShotTap]);

  useEffect(() => {
    const releaseCapture = (pointerId: number) => {
      const captureTarget = texturePaintCaptureTargetRef.current;
      texturePaintCaptureTargetRef.current = null;
      if (!captureTarget) return;
      try {
        captureTarget.releasePointerCapture(pointerId);
      } catch {
        // The browser may already have released capture before the fallback event arrives.
      }
    };
    const texturePaintSurfaceTool = texturePaintSurfaceToolRef.current;
    if (!texturePaintSurfaceTool) return;
    const finishTexturePaint = (matchingPointerId?: number) => {
      const pointerId = texturePaintPointerIdRef.current;
      if (
        pointerId === null
        || (matchingPointerId !== undefined && matchingPointerId !== pointerId)
      ) {
        return;
      }
      texturePaintPointerIdRef.current = null;
      releaseCapture(pointerId);
      const result = texturePaintRuntimeRef.current?.commitStroke(pointerId);
      if (result?.ok && result.value) invalidate();
    };
    const cancelTexturePaint = (matchingPointerId?: number) => {
      const pointerId = texturePaintPointerIdRef.current;
      if (
        pointerId === null
        || (matchingPointerId !== undefined && matchingPointerId !== pointerId)
      ) {
        return;
      }
      texturePaintPointerIdRef.current = null;
      releaseCapture(pointerId);
      const result = texturePaintRuntimeRef.current?.cancelStroke(pointerId);
      if (result?.ok && result.value) invalidate();
    };
    const releaseSurfaceCapture = (pointerId: number) => {
      const captureTarget = texturePaintSurfaceCaptureTargetRef.current;
      texturePaintSurfaceCaptureTargetRef.current = null;
      if (!captureTarget) return;
      try {
        captureTarget.releasePointerCapture(pointerId);
      } catch {
        // Native pointerup/lostpointercapture may already have released it.
      }
    };
    const finishTexturePaintSurface = (matchingPointerId?: number) => {
      const pointerId = texturePaintSurfacePointerIdRef.current;
      if (
        pointerId === null
        || (matchingPointerId !== undefined && matchingPointerId !== pointerId)
      ) {
        return;
      }
      texturePaintSurfacePointerIdRef.current = null;
      releaseSurfaceCapture(pointerId);
      void texturePaintSurfaceTool.finish(pointerId).then(() => invalidate());
    };
    const cancelTexturePaintSurface = (
      reason: "disabled" | "device-failure" | "lost-capture" | "pointer-cancel" | "pointer-leave" | "tool-change" | "unmount" | "window-blur",
      matchingPointerId?: number,
    ) => {
      const pointerId = texturePaintSurfacePointerIdRef.current;
      if (
        pointerId === null
        || (matchingPointerId !== undefined && matchingPointerId !== pointerId)
      ) {
        if (matchingPointerId === undefined) texturePaintSurfaceTool.cancel(reason);
        return;
      }
      texturePaintSurfacePointerIdRef.current = null;
      releaseSurfaceCapture(pointerId);
      if (texturePaintSurfaceTool.cancel(reason, pointerId)) invalidate();
    };
    finishTexturePaintRef.current = finishTexturePaint;
    cancelTexturePaintRef.current = cancelTexturePaint;
    finishTexturePaintSurfaceRef.current = finishTexturePaintSurface;
    cancelTexturePaintSurfaceRef.current = cancelTexturePaintSurface;

    const finishMatchingPointer = (event: PointerEvent) => {
      finishTexturePaintPendingOneShotTap(
        event.pointerId,
        event.clientX,
        event.clientY,
      );
      finishTexturePaint(event.pointerId);
      finishTexturePaintSurface(event.pointerId);
    };
    const cancelMatchingPointer = (event: PointerEvent) => {
      cancelTexturePaintPendingOneShotTap(event.pointerId);
      cancelTexturePaint(event.pointerId);
      cancelTexturePaintSurface("pointer-cancel", event.pointerId);
    };
    const cancelLostPointerCapture = (event: PointerEvent) => {
      cancelTexturePaintPendingOneShotTap(event.pointerId);
      cancelTexturePaint(event.pointerId);
      cancelTexturePaintSurface("lost-capture", event.pointerId);
    };
    // R3F는 앞쪽 메시가 전파를 막을 때 뒤쪽 메시에도 leave를 보낸다. 화면을 떠난 경우만 취소한다.
    const cancelPointerLeave = (event: PointerEvent) => {
      cancelTexturePaintSurface("pointer-leave", event.pointerId);
    };
    const cancelPendingTapOnMove = (event: PointerEvent) => {
      if (texturePaintContactRef.current?.pointerId === event.pointerId) texturePaintContactRef.current = event;
      const pending = texturePaintPendingOneShotTapRef.current;
      if (
        pending
        && pending.pointerId === event.pointerId
        && studioVrmTexturePaintOneShotTapMoved(pending, event.clientX, event.clientY)
      ) {
        cancelTexturePaintPendingOneShotTap(event.pointerId);
      }
    };
    // 펜으로 칠하는 동안 닿은 손바닥은 무시한다. 손가락이 하나 더 닿으면 칠하던 것을 버리고 화면 조작으로 넘긴다.
    const cancelPendingTapOnAdditionalPointer = (event: PointerEvent) => {
      if (!texturePaintEnabledRef.current) return;
      const painting = texturePaintPendingOneShotTapRef.current !== null || texturePaintSurfacePointerIdRef.current !== null;
      const interrupted = interruptedStudioVrmTexturePaint(gl.domElement, painting ? texturePaintContactRef.current : null, event);
      if (!interrupted) return;
      cancelTexturePaintPendingOneShotTap(interrupted.pointerId);
      cancelTexturePaintSurface("pointer-cancel", interrupted.pointerId);
    };
    const cancelOnWindowBlur = () => {
      cancelTexturePaintPendingOneShotTap();
      cancelTexturePaint();
      cancelTexturePaintSurface("window-blur");
    };
    const cancelOnGraphicsDeviceFailure = () => {
      cancelTexturePaintPendingOneShotTap();
      cancelTexturePaint();
      cancelTexturePaintSurface("device-failure");
    };
    const cancelOnVisibility = () => {
      if (document.visibilityState === "hidden") cancelOnWindowBlur();
    };
    window.addEventListener("pointermove", cancelPendingTapOnMove, { passive: true });
    window.addEventListener("pointerup", finishMatchingPointer, { passive: true });
    window.addEventListener("pointercancel", cancelMatchingPointer, { passive: true });
    window.addEventListener("blur", cancelOnWindowBlur);
    document.addEventListener("visibilitychange", cancelOnVisibility);
    gl.domElement.addEventListener("pointerdown", cancelPendingTapOnAdditionalPointer, true);
    gl.domElement.addEventListener("lostpointercapture", cancelLostPointerCapture);
    gl.domElement.addEventListener("pointerleave", cancelPointerLeave);
    gl.domElement.addEventListener("webglcontextlost", cancelOnGraphicsDeviceFailure);
    return () => {
      window.removeEventListener("pointermove", cancelPendingTapOnMove);
      window.removeEventListener("pointerup", finishMatchingPointer);
      window.removeEventListener("pointercancel", cancelMatchingPointer);
      window.removeEventListener("blur", cancelOnWindowBlur);
      document.removeEventListener("visibilitychange", cancelOnVisibility);
      gl.domElement.removeEventListener("pointerdown", cancelPendingTapOnAdditionalPointer, true);
      gl.domElement.removeEventListener("lostpointercapture", cancelLostPointerCapture);
      gl.domElement.removeEventListener("pointerleave", cancelPointerLeave);
      gl.domElement.removeEventListener("webglcontextlost", cancelOnGraphicsDeviceFailure);
      cancelTexturePaintPendingOneShotTap();
      cancelTexturePaint();
      cancelTexturePaintSurface("unmount");
      if (finishTexturePaintRef.current === finishTexturePaint) {
        finishTexturePaintRef.current = () => undefined;
      }
      if (cancelTexturePaintRef.current === cancelTexturePaint) {
        cancelTexturePaintRef.current = () => undefined;
      }
      if (finishTexturePaintSurfaceRef.current === finishTexturePaintSurface) {
        finishTexturePaintSurfaceRef.current = () => undefined;
      }
      if (cancelTexturePaintSurfaceRef.current === cancelTexturePaintSurface) {
        cancelTexturePaintSurfaceRef.current = () => undefined;
      }
    };
  }, [
    cancelTexturePaintPendingOneShotTap,
    finishTexturePaintPendingOneShotTap,
    gl,
    invalidate,
    texturePaintSurfaceToolRef,
  ]);

  useEffect(() => {
    cancelTexturePaintPendingOneShotTap();
    if (texturePaintSettings.tool !== "surface-brush") {
      cancelTexturePaintSurfaceRef.current("tool-change");
    }
  }, [
    cancelTexturePaintPendingOneShotTap,
    texturePaintEyedropperActive,
    texturePaintRuntime,
    texturePaintSettings.tool,
  ]);

  useEffect(() => {
    if (texturePaintEnabled) return;
    cancelTexturePaintPendingOneShotTap();
    cancelTexturePaintRef.current();
    cancelTexturePaintSurfaceRef.current("disabled");
    texturePaintOneShotGenerationRef.current += 1;
    texturePaintOneShotAbortRef.current?.abort();
    texturePaintOneShotAbortRef.current = null;
    texturePaintOneShotBusyRef.current = false;
  }, [cancelTexturePaintPendingOneShotTap, texturePaintEnabled]);

  const webcamRestRef = useRef<ReturnType<typeof readVrmWebcamRest>>(new Map());
  const previousHands = useRef<ReturnType<typeof holdStudioVrmFingerRotations>>(null);
  // 그립에 가린 잠금만 풀면 보관한 회전만 버린다. 이미 접촉을 맞춘 팔과 손은 다시 그리지 않는다.
  const visualPose = useMemo(() => ({
    state: { bones: customBones, yOffset: customYOffset, poseTranslations, fingerEdits, bodyScale },
    lockedPoseBones, documentLockedBonesRef, rigRevision, webcamActive, idleAnimation, expressionWeights,
  }), [customBones, customYOffset, poseTranslations, fingerEdits, bodyScale, lockedPoseBones, documentLockedBonesRef,
    rigRevision, webcamActive, idleAnimation, expressionWeights]);
  useEffect(() => {
    applyPoserVisualState(vrm, visualPose.state);
  }, [vrm, visualPose]);
  useEffect(() => {
    previousHands.current = holdStudioVrmFingerRotations(vrm, previousHands.current, visualPose.state.fingerEdits, {
      rigRevision: visualPose.rigRevision, webcamActive: visualPose.webcamActive,
      locked: authoredLocks ?? visualPose.lockedPoseBones, fixed: visualPose.documentLockedBonesRef?.current,
      authored: authoredFingerEdits, autoGrip: autoGripFingerOverrides,
    });
  }, [vrm, visualPose, authoredLocks, authoredFingerEdits, autoGripFingerOverrides]);
  useEffect(() => {
    webcamRestRef.current = readVrmWebcamRest(vrm);
    applyExpressionWeightsToVrm(vrm, visualPose.expressionWeights);
    // 뼈대만 바꾼 경우에도 정지 화면에서 다음 프레임을 그린다. 카메라가 움직일 때까지 기다리지 않는다.
    invalidate();
  }, [vrm, visualPose, invalidate]);

  useEffect(() => {
    applyRotationToVrm(vrm, bodyRotation);
  }, [bodyRotation, vrm]);

  useEffect(() => {
    applyVrmCustomColors(vrm, customColors);
    invalidate();
    // Re-run the repair after paint/material races settle on the next frame.
    const raf = requestAnimationFrame(() => {
      repairVrmTexturedNearBlackLitFactors(vrm);
      invalidate();
    });
    return () => cancelAnimationFrame(raf);
  }, [customColors, invalidate, vrm]);

  useEffect(() => {
    applyVrmMaterialFx(vrm, materialFx);
    invalidate();
  }, [materialFx, invalidate, vrm]);

  // 팔/다리 본 시간축 스무딩(프레임 간 상태 유지). 웹캠 토글마다 리셋해 stale 보간 방지.
  const previewHands = useMemo(() => createStudioVrmWebcamHandPreview(vrm), [vrm]);
  const facesBack = useMemo(() => vrmBonesFaceBack(vrm), [vrm]);
  const boneSmootherRef = useRef<VrmBoneSmoother>(new VrmBoneSmoother());
  // head/neck 전용 스무더 — 시선이 머무는 비주얼 채널이라 지터 억제를 우선한 프리셋.
  const headSmootherRef = useRef<VrmBoneSmoother>(new VrmBoneSmoother(HEAD_BONE_SMOOTHER));
  const frameCacheRef = useRef(createStudioVrmActorFrameCache());
  useEffect(() => {
    const smoother = boneSmootherRef.current;
    const headSmoother = headSmootherRef.current;
    return () => {
      smoother.reset();
      headSmoother.reset();
    };
  }, [webcamActive]);

  useFrame((state, delta) => {
    if (capturePaused) return;
    stepStudioVrmActorFrame({
      cache: frameCacheRef.current,
      vrm,
      elapsedTime: state.clock.elapsedTime,
      deltaSeconds: delta as number,
      webcamActive,
      trackingData: trackingDataRef.current,
      idleAnimation,
      customBones,
      expressionWeights,
      facesBack,
      webcamRest: webcamRestRef.current,
      boneSmoother: boneSmootherRef.current,
      headSmoother: headSmootherRef.current,
      previewHands,
    });
  }, VRM_FRAME_BASE_PRIORITY);

  const releaseFailedTexturePaintSurfacePointer = (pointerId: number) => {
    if (texturePaintSurfacePointerIdRef.current !== pointerId) return;
    texturePaintSurfacePointerIdRef.current = null;
    const captureTarget = texturePaintSurfaceCaptureTargetRef.current;
    texturePaintSurfaceCaptureTargetRef.current = null;
    if (!captureTarget) return;
    try {
      captureTarget.releasePointerCapture(pointerId);
    } catch {
      // A native pointerup/lostpointercapture may have won the race.
    }
  };

  const beginTexturePaint = (event: ThreeEvent<PointerEvent>) => {
    const existingPendingTap = texturePaintPendingOneShotTapRef.current;
    if (existingPendingTap) {
      if (existingPendingTap.pointerId !== event.pointerId) {
        cancelTexturePaintPendingOneShotTap();
      }
      return;
    }
    const runtime = texturePaintRuntimeRef.current;
    const hit = studioVrmTexturePaintHit(event);
    const texturePaintSurfaceTool = texturePaintSurfaceToolRef.current;
    if (
      !texturePaintSurfaceTool || texturePaintMutationBlockedRef.current
      ||
      !texturePaintEnabledRef.current
      || !runtime
      || !hit
      || !event.isPrimary
      || event.button !== 0
      || texturePaintPointerIdRef.current !== null
      || texturePaintSurfacePointerIdRef.current !== null
      || ["collecting", "committing", "cancelling"].includes(
        texturePaintSurfaceTool.getSnapshot().status,
      )
      || texturePaintOneShotBusyRef.current
    ) {
      return;
    }

    event.stopPropagation();
    texturePaintContactRef.current = beginStudioVrmTexturePaintContact(gl.domElement, event.nativeEvent);
    const settings = texturePaintSettingsRef.current;
    const explicitEyedropper = texturePaintEyedropperActiveRef.current;
    const oneShotKind =
      event.altKey || explicitEyedropper
        ? "sample"
        : settings.tool === "fill"
          ? "fill"
          : null;
    if (oneShotKind) {
      const captureTarget =
        event.currentTarget as unknown as StudioVrmTexturePaintPointerCaptureTarget;
      const pending: StudioVrmTexturePaintPendingOneShotTap = {
        kind: oneShotKind,
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        hit,
        runtime,
        settings,
        explicitEyedropper,
        captureTarget: null,
      };
      texturePaintPendingOneShotTapRef.current = pending;
      try {
        captureTarget.setPointerCapture(event.pointerId);
        pending.captureTarget = captureTarget;
      } catch {
        // Window pointer listeners still finish/cancel the tap if capture is unavailable.
      }
      return;
    }
    if (isStudioVrmTexturePaintBrushProductBlocked(settings.tool)) return;
    if (settings.tool !== "surface-brush") return;

    runtime.clearError();
    const measuredHeight = gl.domElement.clientHeight || gl.domElement.getBoundingClientRect().height || 1;
    texturePaintViewportHeightRef.current = measuredHeight;
    const begin = texturePaintSurfaceTool.begin({
      runtime,
      settings: {
        color: settings.color,
        sizeCssPixels: settings.sizeTexels,
        opacity: settings.opacity,
        flow: settings.tuning.flow,
        hardness: settings.tuning.hardness,
        minSize: settings.tuning.minSize,
      },
      sample: studioVrmSurfacePaintPointerSample(
        event,
        "down",
        hit,
        camera,
        measuredHeight,
        texturePaintSurfaceCameraPointRef.current,
      ),
    });
    if (!begin.ok) return;

    texturePaintSurfacePointerIdRef.current = event.pointerId;
    const captureTarget =
      event.currentTarget as unknown as StudioVrmTexturePaintPointerCaptureTarget;
    texturePaintSurfaceCaptureTargetRef.current = captureTarget;
    try {
      captureTarget.setPointerCapture(event.pointerId);
    } catch {
      // Window lifecycle listeners still finish or cancel an admitted stroke without capture.
      texturePaintSurfaceCaptureTargetRef.current = null;
    }
    invalidate();
  };

  const moveTexturePaint = (event: ThreeEvent<PointerEvent>) => {
    const pendingTap = texturePaintPendingOneShotTapRef.current;
    if (pendingTap?.pointerId === event.pointerId) {
      event.stopPropagation();
      if (studioVrmTexturePaintOneShotTapMoved(pendingTap, event.clientX, event.clientY)) {
        cancelTexturePaintPendingOneShotTap(event.pointerId);
      }
      return;
    }
    const surfacePointerId = texturePaintSurfacePointerIdRef.current;
    if (surfacePointerId !== null && event.pointerId === surfacePointerId) {
      event.stopPropagation();
      if (texturePaintMutationBlockedRef.current || !texturePaintEnabledRef.current) {
        cancelTexturePaintSurfaceRef.current("disabled", surfacePointerId);
        return;
      }
      const hit = studioVrmTexturePaintHit(event);
      const texturePaintSurfaceTool = texturePaintSurfaceToolRef.current;
      if (!hit || !texturePaintSurfaceTool) return;
      const appended = texturePaintSurfaceTool.append(
        studioVrmSurfacePaintPointerSample(
          event,
          "move",
          hit,
          camera,
          texturePaintViewportHeightRef.current || gl.domElement.clientHeight || 1,
          texturePaintSurfaceCameraPointRef.current,
        ),
      );
      if (!appended && texturePaintSurfaceTool.getSnapshot().status === "error") {
        releaseFailedTexturePaintSurfacePointer(surfacePointerId);
      }
      return;
    }
    const pointerId = texturePaintPointerIdRef.current;
    if (
      pointerId === null
      || event.pointerId !== pointerId
      || texturePaintMutationBlockedRef.current
      || !texturePaintEnabledRef.current
    ) {
      return;
    }
    const hit = studioVrmTexturePaintHit(event);
    if (!hit) return;
    event.stopPropagation();
    const result = texturePaintRuntimeRef.current?.moveStroke({
      pointerId,
      hit,
      pressure: studioVrmTexturePaintPressure(event),
    });
    if (result?.ok && result.value) invalidate();
  };

  const finishTexturePaint = (event: ThreeEvent<PointerEvent>) => {
    if (
      finishTexturePaintPendingOneShotTap(
        event.pointerId,
        event.clientX,
        event.clientY,
      )
    ) {
      event.stopPropagation();
      return;
    }
    if (texturePaintSurfacePointerIdRef.current === event.pointerId) {
      event.stopPropagation();
      const hit = studioVrmTexturePaintHit(event);
      const texturePaintSurfaceTool = texturePaintSurfaceToolRef.current;
      if (hit && texturePaintSurfaceTool) {
        texturePaintSurfaceTool.append(
          studioVrmSurfacePaintPointerSample(
            event,
            "up",
            hit,
            camera,
            texturePaintViewportHeightRef.current || gl.domElement.clientHeight || 1,
            texturePaintSurfaceCameraPointRef.current,
          ),
        );
      }
      finishTexturePaintSurfaceRef.current(event.pointerId);
      return;
    }
    if (texturePaintPointerIdRef.current !== event.pointerId) return;
    event.stopPropagation();
    finishTexturePaintRef.current(event.pointerId);
  };

  const cancelTexturePaint = (event: ThreeEvent<PointerEvent>) => {
    if (cancelTexturePaintPendingOneShotTap(event.pointerId)) {
      event.stopPropagation();
      return;
    }
    if (texturePaintSurfacePointerIdRef.current === event.pointerId) {
      event.stopPropagation();
      cancelTexturePaintSurfaceRef.current("pointer-cancel", event.pointerId);
      return;
    }
    if (texturePaintPointerIdRef.current !== event.pointerId) return;
    event.stopPropagation();
    cancelTexturePaintRef.current(event.pointerId);
  };
  // 페인트 도구를 닫으면 인물 전체를 포인터 교차 검사 대상에서도 뺀다.
  return (
    <primitive
      object={vrm.scene}
      onPointerDown={texturePaintEnabled ? beginTexturePaint : undefined}
      onPointerMove={texturePaintEnabled ? moveTexturePaint : undefined}
      onPointerUp={texturePaintEnabled ? finishTexturePaint : undefined}
      onPointerCancel={texturePaintEnabled ? cancelTexturePaint : undefined}
      onLostPointerCapture={texturePaintEnabled ? cancelTexturePaint : undefined}
    />
  );
}
