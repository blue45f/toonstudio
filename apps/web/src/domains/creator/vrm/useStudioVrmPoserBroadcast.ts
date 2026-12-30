/**
 * Studio VRM poser runtime slice extracted from `StudioVrmPoser.tsx` (behavior unchanged).
 * The caller passes one host object; this hook destructures the original local names.
 */
import { cloneJsonCompatibleValue } from "../../../shared/lib/json-clone";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { readStudioPoseAccount } from "../workspace/studio-private-pose-row";

import {
  isStudioHumanoidBoneName,
  type StudioHumanoidBoneName,
  type StudioPoseScope,
} from "./humanoid-bones";

import {
  resolveStudioVrmFingerAuthority,
} from "./studio-vrm-auto-grip-authority";
import {
  STUDIO_VRM_BROADCAST_FRAMEBUFFER_MIN_DPR,
  createStudioVrmBroadcastPreviewPlan,
  planStudioVrmBroadcastFramebuffer,
  type StudioVrmBroadcastBlocker,
} from "./studio-vrm-broadcast-preview";
import { studioVrmRotationLocks } from "./studio-vrm-finger-controls";
import { movesStudioVrmLegs, studioVrmPoseHeightOnFloor } from "./studio-vrm-pose-floor";
import {
  applyStudioVrmPoseMaterial,
  captureStudioVrmPoseMaterial,
  type StudioVrmPoseMaterialApplyResult,
  type StudioVrmPoseMaterialCaptureOptions,
} from "./studio-vrm-pose-material-adapter";
import {
  serializeFullVrmState,
  applyPoserVisualState,
  type FingerRotationMap,
  type FullVrmState,
  type PoseBoneMap,
} from "./studio-vrm-poser-utils";
import {
  createAutoGripFingerOverrides,
} from "./studio-vrm-prop-rig";
import {
  propDefById,
} from "./studio-vrm-props";
import { readStudioVrmAuthoredFingers } from "./studio-vrm-rendered-fingers";
import { broadcastNotice } from "./studio-vrm-broadcast-i18n";
import {
  amendStudioVrmFullStateHistory,
  appendStudioVrmFullStateHistory,
  commitStudioVrmFullStateHistoryTransaction,
  studioVrmStageInputsMatch,
} from "./studio-vrm-state-history";
import {
  restoreStudioVrmBroadcastImperativeState,
} from "./StudioVrmPoserTypes";

import type {
  StudioPoseMaterial,
} from "../character-platform/pose-material";
import type { StudioVrmPoserAfterRuntimeB } from "./StudioVrmPoserHost";

import { isImeKeyboardEvent } from "@/shared/lib/palette-ime-guard";

export function useStudioVrmPoserBroadcast(h: StudioVrmPoserAfterRuntimeB, onClose = h.onClose) {
  const [poseMaterialAccount] = useState(readStudioPoseAccount);
  const {
    open,
    dialogRef,
    poseHandPolicyRef,
    closeButtonRef,
    status,
    vrm,
    activePoseId,
    setActivePoseId,
    customBones,
    setCustomBones,
    isViewportHandIkDragging,
    texturePaintPersistenceStatus,
    jointHandleInteracting,
    turntable,
    broadcastBackgroundId,
    broadcastPreviewReceipt,
    setBroadcastPreviewReceipt,
    setBroadcastPreviewError,
    setBroadcastCanvasDpr,
    broadcastPreviewActive,
    viewportApiRef,
    broadcastViewportHostRef,
    broadcastExitButtonRef,
    broadcastPreviousFocusRef,
    broadcastCameraLeaseRef,
    broadcastFocusFrameRef,
    broadcastMutationLockSnapshotRef,
    fullStateHistoryRef,
    pendingStageCaptureRef,
    isRestoringRef,
    setCanUndo,
    setCanRedo,
    isCapturing,
    isThumbnailCapturing,
    isLoadingLibraryPage,
    libraryStatus,
    activeModelId,
    isUploading,
    deletingModelId,
    proportionRigStatus,
    fingerEdits,
    isSharingPose,
    sharedPosesStatus,
    sharedPoseSelectionAssetId,
    vrmCreativePersistenceStatus,
    projectedVrmPropItems: vrmPropItems = h.vrmPropItems,
    effectivePropRigMetrics,
    webcamActive,
    webcamLoading,
    calibrating,
    calibrationPersistenceStatus,
    vrmRef,
    texturePaintSnapshotRef,
    texturePaintMutationBlockedRef,
    wardrobeMutationBlockedRef,
    sharePoseAbortRef,
    captureOperationRef,
    captureRef,
    jointIkTransactionRef,
    pendingPersistentIkCommandRef,
    persistentIkResolvedSignatureRef,
    persistentIkReconciling,
    currentPersistentIkSignature,
    cancelPendingSharedPoseCatalog,
    cancelPendingSharedPoseSelection,
    cancelActiveTexturePaintStroke,
    persistentIkCaptureIsReady,
    captureFullState,
    texturePaintStrokeActive,
    doUndo,
    doRedo,
    poseMaterialRuntimeDisabled,
  } = h;

  function currentBroadcastPreviewBlockers(): StudioVrmBroadcastBlocker[] {
    const blockers: StudioVrmBroadcastBlocker[] = [];
    if (!vrm) blockers.push("model-unavailable");
    if (
      status !== "ready"
      || !captureRef.current.gl
      || !captureRef.current.scene
      || !captureRef.current.camera
      || !viewportApiRef.current
    ) blockers.push("model-loading");
    if (
      isUploading
      || deletingModelId !== null
      || isLoadingLibraryPage
      || libraryStatus === "loading"
      || sharedPosesStatus === "loading"
    ) blockers.push("asset-mutation");
    if (
      isCapturing
      || isSharingPose
      || isThumbnailCapturing
      || captureOperationRef.current !== null
    ) blockers.push("capture");
    if (
      vrmCreativePersistenceStatus === "saving"
      || calibrationPersistenceStatus === "saving"
    ) blockers.push("creative-persistence");
    if (
      texturePaintStrokeActive
      || typeof texturePaintSnapshotRef.current?.activePointerId === "number"
      || texturePaintPersistenceStatus === "restoring"
    ) blockers.push("texture-paint");
    if (
      persistentIkReconciling
      || pendingPersistentIkCommandRef.current !== null
      || jointHandleInteracting
      || jointIkTransactionRef.current !== null
      || isViewportHandIkDragging
      || sharedPoseSelectionAssetId !== null
      || proportionRigStatus === "applying"
      || proportionRigStatus === "reload-required"
    ) blockers.push("pose-transaction");
    if (turntable) blockers.push("camera-motion");
    if (webcamActive || webcamLoading || calibrating) blockers.push("tracking-transition");
    return blockers;
  }

  const broadcastPreviewAvailability = createStudioVrmBroadcastPreviewPlan({
    backgroundId: broadcastBackgroundId,
    blockers: currentBroadcastPreviewBlockers(),
  });
  const broadcastPreviewDisabledReason = broadcastPreviewAvailability.ok
    ? null
    : broadcastPreviewAvailability.reason;

  function finishBroadcastPreview(options: Readonly<{ restoreFocus: boolean }>) {
    const cameraRestored = restoreStudioVrmBroadcastImperativeState({
      cameraLeaseRef: broadcastCameraLeaseRef,
      mutationLockSnapshotRef: broadcastMutationLockSnapshotRef,
      texturePaintMutationBlockedRef,
      wardrobeMutationBlockedRef,
    });
    setBroadcastPreviewReceipt(null);
    setBroadcastCanvasDpr(STUDIO_VRM_BROADCAST_FRAMEBUFFER_MIN_DPR);
    if (!cameraRestored) {
      setBroadcastPreviewError(
        broadcastNotice("cameraNotRestored"),
      );
    }

    if (broadcastFocusFrameRef.current !== null) {
      cancelAnimationFrame(broadcastFocusFrameRef.current);
      broadcastFocusFrameRef.current = null;
    }
    if (options.restoreFocus) {
      broadcastFocusFrameRef.current = requestAnimationFrame(() => {
        broadcastFocusFrameRef.current = null;
        const previousFocus = broadcastPreviousFocusRef.current;
        const dialogEl = dialogRef.current instanceof HTMLElement ? dialogRef.current : null;
        const fallback = dialogEl?.querySelector<HTMLElement>('[data-studio-vrm-broadcast-enter="true"]') ?? null;
        if (previousFocus?.isConnected && previousFocus.getClientRects().length > 0) {
          previousFocus.focus({ preventScroll: true });
        } else {
          fallback?.focus({ preventScroll: true });
        }
        broadcastPreviousFocusRef.current = null;
      });
    } else {
      broadcastPreviousFocusRef.current = null;
    }
  }

  function handleBroadcastPreviewStart() {
    const plan = createStudioVrmBroadcastPreviewPlan({
      backgroundId: broadcastBackgroundId,
      blockers: currentBroadcastPreviewBlockers(),
    });
    if (!plan.ok) {
      setBroadcastPreviewError(plan.reason);
      return;
    }
    const viewportApi = viewportApiRef.current;
    const cameraSnapshot = viewportApi?.readCamera() ?? null;
    if (!viewportApi || !cameraSnapshot) {
      setBroadcastPreviewError(broadcastNotice("cameraNotReady"));
      return;
    }
    const framebufferPreflight = planStudioVrmBroadcastFramebuffer({
      cssWidth: window.innerWidth,
      cssHeight: window.innerHeight,
      requestedDpr: window.devicePixelRatio,
    });
    if (!framebufferPreflight.ok) {
      setBroadcastPreviewError(framebufferPreflight.reason);
      return;
    }

    broadcastPreviousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    broadcastCameraLeaseRef.current = Object.freeze({
      settings: cameraSnapshot,
      restoreCamera: viewportApi.restoreCamera,
    });
    broadcastMutationLockSnapshotRef.current = Object.freeze({
      texturePaint: texturePaintMutationBlockedRef.current,
      wardrobe: wardrobeMutationBlockedRef.current,
    });
    texturePaintMutationBlockedRef.current = true;
    wardrobeMutationBlockedRef.current = true;
    setBroadcastCanvasDpr(framebufferPreflight.receipt.dpr);
    setBroadcastPreviewError("");
    setBroadcastPreviewReceipt(plan.receipt);
  }

  function handleBroadcastPreviewRuntimeError(message: string) {
    setBroadcastPreviewError(message);
    finishBroadcastPreview({ restoreFocus: true });
  }

  const requestBroadcastPreviewExit = useEffectEvent(() => {
    finishBroadcastPreview({ restoreFocus: true });
  });

  const reportBroadcastPreviewRuntimeError = useEffectEvent((message: string) => {
    handleBroadcastPreviewRuntimeError(message);
  });

  const updateBroadcastFramebufferAdmission = useEffectEvent((
    cssWidth: number,
    cssHeight: number,
  ) => {
    if (!broadcastPreviewReceipt) return;
    const framebufferPlan = planStudioVrmBroadcastFramebuffer({
      cssWidth,
      cssHeight,
      requestedDpr: window.devicePixelRatio,
    });
    if (!framebufferPlan.ok) {
      reportBroadcastPreviewRuntimeError(framebufferPlan.reason);
      return;
    }
    setBroadcastCanvasDpr((current: number) => (
      current === framebufferPlan.receipt.dpr ? current : framebufferPlan.receipt.dpr
    ));
  });

  useLayoutEffect(() => {
    if (!broadcastPreviewActive) return;
    const host = broadcastViewportHostRef.current;
    if (!host || typeof ResizeObserver !== "function") {
      reportBroadcastPreviewRuntimeError(
        broadcastNotice("sizeNotObserved"),
      );
      return;
    }

    const initialRect = host.getBoundingClientRect();
    updateBroadcastFramebufferAdmission(initialRect.width, initialRect.height);
    const observer = new ResizeObserver((entries) => {
      const entry = entries.find((candidate) => candidate.target === host);
      if (!entry) return;
      updateBroadcastFramebufferAdmission(
        entry.contentRect.width,
        entry.contentRect.height,
      );
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, [broadcastPreviewActive]);

  useEffect(() => {
    if (!broadcastPreviewActive) return;
    const focusFrame = requestAnimationFrame(() => {
      broadcastExitButtonRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(focusFrame);
  }, [broadcastPreviewActive]);

  useLayoutEffect(() => {
    return () => {
      if (broadcastFocusFrameRef.current !== null) {
        cancelAnimationFrame(broadcastFocusFrameRef.current);
      }
      restoreStudioVrmBroadcastImperativeState({
        cameraLeaseRef: broadcastCameraLeaseRef,
        mutationLockSnapshotRef: broadcastMutationLockSnapshotRef,
        texturePaintMutationBlockedRef,
        wardrobeMutationBlockedRef,
      });
    };
  }, []);

  function portableLockedPoseBones(): StudioHumanoidBoneName[] {
    return studioVrmRotationLocks(h).filter(
      (boneName: string): boneName is StudioHumanoidBoneName => isStudioHumanoidBoneName(boneName)
    );
  }

  // 같은 렌더에서 양손을 연이어 바꿔도 첫 번째 명령의 결과에서 이어 간다.
  let pendingFingers = fingerEdits;
  function commitFingerCommand(change: (previous: FingerRotationMap) => FingerRotationMap) {
    const previous = pendingFingers;
    const next = change(previous);
    if (next === previous) return;
    const before = { ...captureFullState(), fingerOverrides: previous };
    pendingFingers = next;
    commitStudioVrmPoseCommand(h, before, { ...before, fingerOverrides: next });
  }

  function handleCapturePoseMaterial(
    options: StudioVrmPoseMaterialCaptureOptions,
  ): StudioPoseMaterial | null {
    const currentVrm = vrmRef.current;
    if (!currentVrm || poseMaterialRuntimeDisabled || !poseMaterialAccount.isCurrent()) return null;
    return captureStudioVrmPoseMaterial(currentVrm, options);
  }

  function handleApplyPoseMaterial(
    material: StudioPoseMaterial,
    scope: StudioPoseScope,
    strength?: number,
  ): StudioVrmPoseMaterialApplyResult | null {
    const currentVrm = vrmRef.current;
    if (!currentVrm || poseMaterialRuntimeDisabled || !poseMaterialAccount.isCurrent()) return null;

    const before = captureFullState();
    const result = applyStudioVrmPoseMaterial(currentVrm, material, {
      scope,
      lockedBones: portableLockedPoseBones(),
      ...(strength !== undefined ? { strength } : {}),
      bones: customBones,
      fingerEdits,
      readAuthoredFingers: () => readStudioVrmAuthoredFingers(currentVrm),
    });
    if (!result || result.appliedBones.length === 0) return result;

    const poseId = `pose-material:${result.materialId}`;
    // 소재에는 관절 회전만 있다. 다리를 바꾸면 사진 포즈처럼 지금 캐릭터의 몸으로 바닥에 놓는다.
    const yOffset = movesStudioVrmLegs(result.appliedBones) ? studioVrmPoseHeightOnFloor(currentVrm, {
      bones: result.bones, fingerEdits: result.fingerEdits, poseTranslations: before.poseTranslations,
    }, { floorHeight: h.rigFloorHeight }) : before.yOffset;
    const after = serializeFullVrmState({
      ...before,
      poseId,
      bones: result.bones,
      fingerOverrides: result.fingerEdits,
      yOffset,
    });
    commitStudioVrmPoseCommand(h, before, after, { releasesPins: true });
    h.setCustomYOffset(after.yOffset);
    return result;
  }

  function handlePoseMaterialProvenanceInvalidated(materialId: string): void {
    if (activePoseId === `pose-material:${materialId}`) {
      setActivePoseId("manual-pose");
    }
  }

  /**
   * 원고가 화면과 같은 자세를 각도로 바꿔 적을 때 쓴다. 자세는 그대로이므로 닮은꼴 기록을 쌓거나,
   * 맞춰 둔 고정점을 다시 풀거나, 고정점 보정을 기다리는 명령을 취소하지 않는다.
   */
  function adoptDisplayedPose(nextBones: PoseBoneMap): void {
    const current = captureFullState();
    const signature = currentPersistentIkSignature();
    const nextSignature = currentPersistentIkSignature({ bones: nextBones });
    if (persistentIkResolvedSignatureRef.current === signature) persistentIkResolvedSignatureRef.current = nextSignature;
    const pending = pendingPersistentIkCommandRef.current;
    if (pending?.inputSignature === signature) {
      pendingPersistentIkCommandRef.current = {
        ...pending,
        inputSignature: nextSignature,
        candidateAfter: { ...pending.candidateAfter, bones: nextBones },
      };
    }
    fullStateHistoryRef.current = amendStudioVrmFullStateHistory(
      fullStateHistoryRef.current,
      current,
      { ...current, bones: nextBones },
    );
    setCustomBones(nextBones);
  }

  // 이미 직렬화한 편집 값을 읽는다. 같은 구도가 다시 그려져도 자동 기록 타이머를 재시작하지 않는다.
  const stageChanged = useEffectEvent((entry: ReturnType<typeof captureFullState>) =>
    !studioVrmStageInputsMatch(entry, h.captureRenderState));
  // 편집이 멈추면(디바운스) 스냅샷을 히스토리에 적재. 복원 중 변경은 건너뛴다.
  useEffect(() => {
    if (
      !vrm
      || pendingPersistentIkCommandRef.current
      || persistentIkReconciling
      || !persistentIkCaptureIsReady()
    ) return;
    if (isRestoringRef.current) {
      isRestoringRef.current = false;
      return;
    }
    const { entries, index, generation: historyGeneration } = fullStateHistoryRef.current;
    const entry = entries[index];
    if (entry && entry.modelId === activeModelId) {
      const changed = stageChanged(entry);
      pendingStageCaptureRef.current = changed ? captureFullState : null;
      setCanUndo(changed || index > 0);
      setCanRedo(!changed && index < entries.length - 1);
    }
    const timer = setTimeout(() => {
      pendingStageCaptureRef.current = null;
      const snap = cloneJsonCompatibleValue(captureFullState());
      if (snap.fingerOverrides) poseHandPolicyRef?.current?.recordSnapshot(snap.fingerOverrides);
      const currentHistory = fullStateHistoryRef.current;
      const nextHistory = appendStudioVrmFullStateHistory(
        currentHistory,
        snap,
        historyGeneration,
        activeModelId,
      );
      if (nextHistory === currentHistory) return;
      fullStateHistoryRef.current = nextHistory;
      setCanUndo(nextHistory.index > 0);
      setCanRedo(false);
    }, 450);
    return () => {
      clearTimeout(timer);
      pendingStageCaptureRef.current = null;
    };
  }, [
    activeModelId,
    captureFullState,
    fingerEdits,
    pendingStageCaptureRef,
    poseHandPolicyRef,
    persistentIkCaptureIsReady,
    persistentIkReconciling,
    vrm,
  ]);

  // 키보드 핸들러가 항상 최신 undo/redo를 호출하도록 ref 동기화(렌더 후).
  const undoRef = useRef(doUndo);
  const redoRef = useRef(doRedo);
  useEffect(() => {
    undoRef.current = doUndo;
    redoRef.current = doRedo;
  });

  // 모달이 열린 동안 배경 스크롤을 잠그고, 첫 포커스를 명시하며 닫힐 때 진입점으로 돌려준다.
  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    const previousPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
    document.body.style.overflow = "hidden";
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `calc(${previousPaddingRight || "0px"} + ${scrollbarWidth}px)`;
    }
    const focusFrame = requestAnimationFrame(() => {
      (closeButtonRef.current ?? dialogRef.current)?.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPaddingRight;
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [
    open,
    cancelPendingSharedPoseCatalog,
    cancelPendingSharedPoseSelection,
  ]);

  // 키보드 단축키: Esc 닫기, Tab 포커스 트랩, ⌘/Ctrl+Z 되돌리기,
  // ⌘/Ctrl+Shift+Z(또는 +Y) 다시 실행. 모달 뒤 전역 ⌘K 팔레트는 열지 않는다.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      const dialog = dialogRef.current;
      const childTool = dialog?.querySelector('[data-studio-vrm-child-tool="true"]');
      // A child tool owns Escape even when its compact drawing controls leave the viewport exposed.
      // Modal tools also own Tab; non-modal controls remain in this dialog's normal focus order.
      if (childTool && (e.key === "Escape" || (e.key === "Tab" && childTool.getAttribute("aria-modal") === "true"))) return;
      if (childTool?.getAttribute("data-studio-vrm-child-history") === "surface-ink"
        && (e.metaKey || e.ctrlKey) && !e.altKey && ["z", "y"].includes(e.key.toLowerCase())) return;
      const topElement = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
      const dialogIsTopmost = !!dialog && (!topElement || topElement === dialog || dialog.contains(topElement));
      if (e.key === "Escape") {
        if (e.defaultPrevented || !dialogIsTopmost || isImeKeyboardEvent(e)) return;
        // 창의 캡처 리스너보다 안쪽의 교체 선택이나 수치 입력이 먼저 취소되도록 한다.
        const inner = e.target instanceof Element ? e.target.closest('[data-studio-escape-scope="true"]') : null;
        if (!broadcastPreviewActive && inner && dialog.contains(inner)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        if (broadcastPreviewActive) {
          requestBroadcastPreviewExit();
          return;
        }
        if (isCapturing) return;
        // 편집 중인 값을 먼저 취소한 뒤에는 임시 확인 구도만 해제한다.
        if (viewportApiRef.current?.detailView?.restore()) return;
        cancelActiveTexturePaintStroke();
        sharePoseAbortRef.current?.abort();
        onClose();
        return;
      }

      if (e.key === "Tab" && dialog && dialogIsTopmost) {
        if (broadcastPreviewActive) {
          e.preventDefault();
          broadcastExitButtonRef.current?.focus({ preventScroll: true });
          return;
        }
        if (!(dialog instanceof HTMLElement)) return;
        const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
        )).filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0 && element.getAttribute("aria-hidden") !== "true");
        if (focusable.length === 0) {
          e.preventDefault();
          dialog.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || !dialog.contains(active))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (active === last || !dialog.contains(active))) {
          e.preventDefault();
          first.focus();
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (broadcastPreviewActive) {
        if (e.metaKey || e.ctrlKey) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      if (typing || !(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "z") {
        e.preventDefault();
        if (e.shiftKey) redoRef.current();
        else undoRef.current();
      } else if (key === "y") {
        e.preventDefault();
        redoRef.current();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [broadcastPreviewActive, cancelActiveTexturePaintStroke, isCapturing, open, onClose, texturePaintStrokeActive, viewportApiRef]);

  // 자연 포즈도 모든 손가락을 저작값으로 포함하므로 자동 그립이 켜진 손에서는 소품
  // 접촉 결과를 최종 권위로 둔다. 자동 그립을 끄면 가려졌던 저작값이 즉시 복원된다.
  // 캡처를 시작해도 같은 입력이면 자세를 다시 쓰지 않는다. 그래야 그립 솔버가 맞춘 팔과 소품을 함께 동결한다.
  const autoGripFingerOverrides = useMemo(() => createAutoGripFingerOverrides(
    vrmPropItems, propDefById, effectivePropRigMetrics,
  ), [vrmPropItems, effectivePropRigMetrics]);
  const effectiveFingerEdits = useMemo(() => resolveStudioVrmFingerAuthority(
    fingerEdits, autoGripFingerOverrides,
  ), [fingerEdits, autoGripFingerOverrides]);

  return Object.assign(h, {
    currentBroadcastPreviewBlockers,
    broadcastPreviewAvailability,
    broadcastPreviewDisabledReason,
    finishBroadcastPreview,
    handleBroadcastPreviewStart,
    handleBroadcastPreviewRuntimeError,
    requestBroadcastPreviewExit,
    reportBroadcastPreviewRuntimeError,
    updateBroadcastFramebufferAdmission,
    portableLockedPoseBones,
    commitFingerCommand,
    poseMaterialAccount,
    handleCapturePoseMaterial,
    handleApplyPoseMaterial,
    handlePoseMaterialProvenanceInvalidated,
    adoptDisplayedPose,
    undoRef,
    redoRef,
    autoGripFingerOverrides,
    effectiveFingerEdits,
  });
}

/**
 * 한 번 눌러 자세를 바꾸는 명령이 함께 쓴다. 고정점까지 맞춘 상태만 한 번 기록한다. 고정점에 닿지 않는 자세면
 * 새로 고른 자세(`releasesPins`)는 그 고정점을 풀고 입히며, 지금 자세를 다듬는 명령은 누르기 전으로 되돌린다.
 */
export function commitStudioVrmPoseCommand(
  h: StudioVrmPoserAfterRuntimeB, before: FullVrmState, after: FullVrmState, { releasesPins = false } = {},
) {
  const {
    activeModelId, bodyScale, currentPersistentIkSignature,
    persistentIkResolvedSignatureRef, pendingPersistentIkCommandRef, setPersistentIkReconciling,
    fullStateHistoryRef, setCanUndo, setCanRedo, setActivePoseId, setCustomBones, setFingerEdits,
    projectedVrmPropItems: vrmPropItems = h.vrmPropItems, effectivePropRigMetrics, vrmRef,
  } = h;
  h.dismissInfoNotice?.();
  h.setJointHandleStatus("");
  const result = { bones: after.bones, fingerEdits: after.fingerOverrides ?? {} };
  const hasPins = after.ikConstraints.some(constraint => constraint.enabled && constraint.locked);
  const candidateSignature = hasPins ? currentPersistentIkSignature({
    ...result, yOffset: after.yOffset, translations: after.poseTranslations, constraints: after.ikConstraints,
  }) : null;
  if (candidateSignature && persistentIkResolvedSignatureRef.current !== candidateSignature) {
    pendingPersistentIkCommandRef.current = {
      before,
      candidateAfter: after,
      inputSignature: candidateSignature,
      historyGeneration: fullStateHistoryRef.current.generation,
      releasesPins,
    };
    setPersistentIkReconciling(true);
  } else {
    const nextHistory = commitStudioVrmFullStateHistoryTransaction(
      fullStateHistoryRef.current,
      before,
      after,
      activeModelId,
    );
    fullStateHistoryRef.current = nextHistory;
    setCanUndo(nextHistory.index > 0);
    setCanRedo(nextHistory.index < nextHistory.entries.length - 1);
  }

  setActivePoseId(after.poseId ?? "manual-pose");
  setCustomBones(result.bones);
  setFingerEdits(result.fingerEdits);
  const nextEffectiveFingers = resolveStudioVrmFingerAuthority(
    result.fingerEdits,
    createAutoGripFingerOverrides(
      vrmPropItems,
      propDefById,
      effectivePropRigMetrics,
    ),
  );
  if (vrmRef.current) applyPoserVisualState(vrmRef.current, {
    bones: result.bones,
    yOffset: after.yOffset,
    poseTranslations: after.poseTranslations,
    fingerEdits: nextEffectiveFingers,
    bodyScale,
  });
}
