/** 포저와 캐릭터 셰이퍼가 함께 쓰는 3D 뷰포트다. */
import { createStudio3dPointerEvents } from "../scene-3d/studio-3d-pointer-events";
import { CharacterShaperOrbitControls } from "../character-platform/sculpt-workspace/CharacterSculptOrbitControls";
import { Canvas, useFrame } from "@react-three/fiber";
import { AlertTriangle, Maximize2, Redo2, RotateCw, Undo2, X, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { getStudioVrmQualityTier } from "./studio-vrm-gpu-capability";
import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";
import { frozenStatus6Text } from "../status-i18n/studio-runtime-ops-status-i18n";
import { buildStudioVrmJointLimitProximityMap } from "./studio-vrm-joint-limit-proximity";
import { studioVrmPoseBalanceSignature, type StudioVrmPoseBalanceReport } from "./studio-vrm-pose-balance";
import { useStudioVrmPoseBalanceText } from "./studio-vrm-pose-balance-i18n";
import { useStudioVrmViewportHints } from "./studio-vrm-viewport-hint-i18n";
import { computeStudioVrmPoseBalanceChecksum, measureStudioVrmPoseBalance } from "./studio-vrm-pose-balance-sample";
import { useStudioVrmViewportBudget } from "./useStudioVrmViewportBudget";
import type { StudioVrmIkConstraint } from "./studio-vrm-scene-document";
import { StudioToolHintTarget } from "../inspector/StudioToolHint";
import { enabledStudioVrmIkPolesSceneLocal, enabledStudioVrmIkTargetsSceneLocal } from "./studio-vrm-ik-constraints";
import { cx } from "./studio-vrm-poser-helpers";
import { SCENE_PROPS, SceneProp3D } from "./studio-vrm-procedural-scene-props";
import { WARDROBE_SLOTS } from "./studio-vrm-wardrobe";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";
import { VrmActor } from "./StudioVrmActor";
import { StudioVrmDemandShadowController } from "./StudioVrmDemandShadowController";
import { StudioVrmStillInk } from "./StudioVrmStillInk";
import { StudioVrmAvatarForge } from "./StudioVrmAvatarForge";
import { StudioVrmBroadcastPreviewBridge } from "./StudioVrmBroadcastPreview";
import { StudioVrmGroundShadow } from "./StudioVrmGroundShadow";
import { StudioVrmGripContactRefine } from "./StudioVrmGripContactRefine";
import { StudioVrmJointHandles } from "./StudioVrmJointHandles";
import { studioVrmInspectionHand } from "./studio-vrm-inspection-framing";
import { StudioVrmViewportLighting } from "./StudioVrmLighting";
import { VrmPoseBoneOverlay } from "./StudioVrmPoseBoneOverlay";
import { VIEWPORT_BTN } from "./StudioVrmPoserTypes";
import { StudioVrmViewportStatusOverlay } from "./StudioVrmViewportStatusOverlay";
import {
  ViewportController,
  CameraDirector,
  StudioVrmMannequinMaterial,
  StudioVrmTexturePaintInvalidateBridge,
  StudioVrmViewportReadyFrame, CaptureBridge, StudioVrmCanvasSizeSync
} from "./StudioVrmViewportHelpers";
import { StudioVrmRuntimeCommit, StudioVrmWardrobeAttachment } from "./StudioVrmWardrobePropsProjection";
import { StudioVrmGarmentRegionPicker } from "./StudioVrmGarmentRegionPicker";
import { StudioVrmWebcamGround } from "./StudioVrmWebcamGround";

import { StudioVrmViewportPropAttachments } from "./StudioVrmViewportPropAttachments";
import { useStudioVrmGripIntent, useStudioVrmGripLocks, useStudioVrmGripVisibility, useStudioVrmPropAttachmentIntent } from "./use-studio-vrm-grip-intent";
import { useStudioVrmPoserFrameText } from "./studio-vrm-poser-frame-i18n";
import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";
import type { StudioVrmTexturePaintPanelSettings } from "./StudioVrmTexturePaintPanel";
import type { VRM } from "@pixiv/three-vrm";

/**
 * 수동 포징 루프의 균형·접지 실시간 판정 브리지(§5.4-3, 표시 전용).
 *
 * Canvas 안에서 약 150ms 간격으로 관절과 몸 겉면의 자리를 읽어 pose-v3 지지 다각형·무게중심
 * 판정(studio-vrm-pose-balance)에 넘기고, 판정 서명이 바뀔 때만 바깥으로 보고한다.
 * 포즈를 고치거나 막지 않는다 — 경고 배지 표시가 유일한 효과다.
 */
function StudioVrmPoseBalanceBridge({ vrm, floorHeight, onReport }: {
  vrm: VRM;
  floorHeight: number;
  onReport: (report: StudioVrmPoseBalanceReport) => void;
}) {
  const elapsedRef = useRef(0);
  const signatureRef = useRef("");
  const checksumRef = useRef(NaN);
  useFrame((_, delta) => {
    elapsedRef.current += delta;
    if (elapsedRef.current < 0.15) return;
    elapsedRef.current = 0;
    const checksum = computeStudioVrmPoseBalanceChecksum(vrm, floorHeight);
    if (checksum === checksumRef.current) return;
    checksumRef.current = checksum;
    const report = measureStudioVrmPoseBalance(vrm, floorHeight);
    const signature = studioVrmPoseBalanceSignature(report);
    if (signature === signatureRef.current) return;
    signatureRef.current = signature;
    onReport(report);
  });
  return null;
}

export function StudioVrmPoserViewport({ h, presentation = "poser", framingPoseId, stillPreview = false }: {
  h: StudioVrmPoserHost;
  /** Shaper supplies accessible chrome and uses the available panel instead of a nested portrait. */
  presentation?: "poser" | "shaper";
  framingPoseId?: string;
  /** 실제 캐릭터 작업실에서만 켠다. 연결 컷을 위한 숨은 렌더러는 기존 배율을 쓴다. */
  stillPreview?: boolean;
}) {
  const frame = useStudioVrmPoserFrameText();
  const {
    viewportInstructionsId,
    status,
    error,
    vrm,
    customBones,
    jointLimitsEnabled,
    rigJointProfile,
    customYOffset,
    poseTranslations,
    ikConstraints,
    lockedPoseBones,
    showPoseBoneOverlay,
    selectedViewportPoseBone,
    photoPoseLowConfidenceBones,
    setPhotoPoseLowConfidenceBones,
    viewportHandIkEnabled,
    isViewportHandIkDragging,
    expressionWeights,
    activeCameraId,
    activePanelTab,
    texturePaintSettings,
    setTexturePaintSettings,
    texturePaintEyedropperActive,
    setTexturePaintEyedropperActive,
    texturePaintRuntime,
    setTexturePaintSurfaceToolSnapshot,
    bodyRotation,
    mannequinMode,
    jointHandlesVisible,
    selectedJointHandle,
    selectedIkPole,
    ikHandleDragMode,
    ikHandleAxisLock,
    jointHandleInteracting,
    setJointHandleInteracting,
    jointHandleSessionGeneration,
    turntable,
    setTurntable,
    broadcastPreviewReceipt,
    broadcastCanvasDpr,
    broadcastPreviewActive,
    viewResetNonce,
    viewportHinted,
    setViewportHinted,
    broadcastViewportHostRef,
    isCapturing,
    isThumbnailCapturing,
    installedModelId,
    bodyScale,
    avatarForgeState,
    avatarForgeReferencePreviewActive,
    avatarForgeFaceController,
    proportionRigRevision,
    fingerEdits,
    lighting,
    envVariant,
    customColors,
    materialFx,
    isSharingPose,
    lightingTone,
    activeProps,
    propAttachments,
    projectedVrmPropItems: vrmPropItems = h.vrmPropItems,
    wardrobeState,
    wardrobeSlotMetrics,
    effectivePropRigMetrics,
    wardrobeFitReport,
    physicsPreview,
    idleAnimation,
    webcamActive,
    trackingDataRef,
    texturePaintMutationBlockedRef,
    persistentIkReconciling,
    groundShadowRef,
    envRootRef,
    handlePanelTabChange,
    handleCharacterSectionChange,
    handleViewportReady,
    handleTexturePaintInvalidateReady,
    handleTexturePaintColorSampled,
    zoomViewport,
    handleViewReset,
    handleJointHandleSelect,
    handleJointHandlePoleSelect,
    togglePoseBoneLock,
    handleViewportJointRotationGesture,
    previewJointHandleIk,
    handleJointHandleIkCommit,
    previewJointHandlePole,
    handleJointHandlePoleCommit,
    handleJointHandleIkRollback,
    texturePaintModeSelected,
    texturePaintInteractionEnabled,
    texturePaintStrokeActive,
    viewportCanUndo,
    viewportCanRedo,
    viewportCameraInteractionLocked,
    doUndo,
    doRedo,
    vrmFrameLoop,
    handleBroadcastPreviewRuntimeError,
    effectiveFingerEdits,
    onCaptureUpdate,
    activeCamera,
    handleSampleLoad,
    selectViewportPoseBone,
    handleViewportHandIkDrag,
    handleWardrobeSurfaceReceipt,
    handleWardrobeXpbdCaptureSyncChange,
  } = h;
  const gripDisabled = webcamActive || broadcastPreviewActive || persistentIkReconciling || jointHandleInteracting || isViewportHandIkDragging || texturePaintInteractionEnabled;
  const idleGripPoseId = idleAnimation || ikConstraints.some((constraint: StudioVrmIkConstraint) => constraint.enabled) ? undefined : h.activePoseId;
  const contactLocks = useStudioVrmGripLocks(lockedPoseBones, h.autoGripFingerOverrides);
  const gripVisibility = useStudioVrmGripVisibility(h, Boolean(idleGripPoseId && vrmPropItems?.length));
  const gripIntent = useStudioVrmGripIntent(gripDisabled ? null : vrm, vrmPropItems, effectivePropRigMetrics,
    contactLocks, idleGripPoseId, proportionRigRevision, h.armLocks, gripVisibility);
  const attachmentIntent = useStudioVrmPropAttachmentIntent(vrm, vrmPropItems, effectivePropRigMetrics, proportionRigRevision);
  const captureActive = Boolean(isCapturing || isThumbnailCapturing || isSharingPose || broadcastPreviewActive);
  const workbench = stillPreview && presentation === "shaper" && status === "ready" && Boolean(vrm)
    && !texturePaintModeSelected && !h.webcamLoading;
  const canRefine = workbench && vrmFrameLoop === "demand"
    && !h.vrmLowQualityMode && !h.vrmContextLost && !h.vrmCanvasRecoveryGeneration;
  const viewportBudget = useStudioVrmViewportBudget(broadcastViewportHostRef, captureActive, canRefine);
  // 카메라 이동 중에도 같은 소프트웨어 제출 대기를 유지한다. 애니메이션 재생과 캡처는 제외한다.
  const movingPreview = vrmFrameLoop === "always" && !idleAnimation && !persistentIkReconciling
    && (turntable || physicsPreview || isViewportHandIkDragging || jointHandleInteracting);
  const previewDisplay = workbench && viewportBudget.visible && !captureActive && !h.vrmContextLost && !webcamActive
    && (vrmFrameLoop === "demand" || movingPreview);
  const refineInk = canRefine && !captureActive && viewportBudget.stillDpr !== undefined
    && !mannequinMode && !webcamActive && !avatarForgeReferencePreviewActive
    && h.activeLibraryEntry?.source === "sample" && h.activeLibraryEntry.id === installedModelId;
  const effectiveDpr = broadcastPreviewActive ? broadcastCanvasDpr : h.vrmLowQualityMode ? Math.min(1, viewportBudget.dpr) : viewportBudget.dpr;
  const canvasDpr = captureActive ? effectiveDpr : viewportBudget.stillDpr ?? Math.min(1.5, effectiveDpr);
  // 소프트웨어 렌더러에서는 비용이 큰 MSAA를 계속 끄고 정지 화면의 픽셀 예산만 조절한다.
  const gpuTier = getStudioVrmQualityTier();
  const frameless = broadcastPreviewActive || presentation === "shaper";
  const hints = useStudioVrmViewportHints(turntable);
  const captureLockReason = h.insertPreparationMessage ?? (isCapturing
    ? frozenStatus6Text("studio.frozenStatus6.shaper.capturing", "캡처가 끝난 뒤에 다시 적용할 수 있어요.") : undefined);
  // 해부학 한계 근접 판정(표시 전용) — 관절 한계가 켜져 있을 때만 계산해 핸들 경고로 전달한다.
  const jointLimitProximity = useMemo(
    () => (jointLimitsEnabled
      ? buildStudioVrmJointLimitProximityMap(customBones, rigJointProfile, vrmBonesFaceBack(vrm))
      : undefined),
    [customBones, jointLimitsEnabled, rigJointProfile, vrm],
  );
  // 균형·접지 실시간 판정(표시 전용) — 포즈 탭에서 직접 포징 중일 때만 브리지가 돌고,
  // stable/unknown이면 배지를 띄우지 않는다. 판정 계산은 studio-vrm-pose-balance 담당.
  const [poseBalanceReport, setPoseBalanceReport] = useState<StudioVrmPoseBalanceReport | null>(null);
  const handlePoseBalanceReport = useCallback(
    (report: StudioVrmPoseBalanceReport) => setPoseBalanceReport(report),
    [],
  );
  const poseBalanceActive =
    Boolean(vrm)
    && activePanelTab === "pose"
    && !captureActive
    && !webcamActive;
  const ikTargetsSceneLocal = useMemo(() => enabledStudioVrmIkTargetsSceneLocal(ikConstraints), [ikConstraints]);
  const ikPolesSceneLocal = useMemo(() => enabledStudioVrmIkPolesSceneLocal(ikConstraints), [ikConstraints]);
  const activeCamPosVec = useMemo(() => new THREE.Vector3(...activeCamera.position), [activeCamera.position[0], activeCamera.position[1], activeCamera.position[2]]);
  const activeCamTargetTuple = useMemo<readonly [number, number, number]>(() => [activeCamera.target[0], activeCamera.target[1], activeCamera.target[2]], [activeCamera.target[0], activeCamera.target[1], activeCamera.target[2]]);
  const balanceText = useStudioVrmPoseBalanceText();
  const poseBalanceWarning =
    poseBalanceActive
    && poseBalanceReport
    && poseBalanceReport.severity !== "stable"
    && poseBalanceReport.severity !== "unknown"
      ? poseBalanceReport.warnings[0]
      : undefined;
  // 수동 본 오버레이는 캡처·공유·썸네일·웹캠·방송 미리보기·표면 페인트 상태에서는
  // 숨긴다. 캡처 흐름이 상태 전환 뒤 프레임을 기다렸다가 장면 전체를 읽으므로,
  // 이 게이트가 마커가 어떤 캡처에도 들어가지 않는다는 경계의 근거다.
  const manualPoseBoneOverlayVisible =
    showPoseBoneOverlay &&
    !texturePaintModeSelected &&
    !isCapturing &&
    !isSharingPose &&
    !isThumbnailCapturing &&
    !webcamActive &&
    !broadcastPreviewActive;
  /**
   * 마지막 사진 포즈 적용에서 저신뢰 관절이 있으면 노란색 마커로 표시한다.
   * 다음 사진 적용이나 닫기 버튼으로 교체·해제된다.
   */
  const photoPoseLowConfidenceOverlayVisible =
    Boolean(vrm) &&
    photoPoseLowConfidenceBones.length > 0 &&
    !texturePaintModeSelected &&
    !isCapturing &&
    !isSharingPose &&
    !isThumbnailCapturing &&
    !webcamActive &&
    !broadcastPreviewActive;
  return (
          <section
            aria-hidden={broadcastPreviewActive || undefined}
            className="relative min-h-0 overflow-hidden bg-card lg:min-h-0"
            inert={broadcastPreviewActive ? true : undefined}
          >
            <div
              aria-hidden
              data-studio-vrm-transparency-grid="true"
              className="absolute inset-0 opacity-80 [background-image:linear-gradient(45deg,oklch(0.75_0.01_80/0.16)_25%,transparent_25%),linear-gradient(-45deg,oklch(0.75_0.01_80/0.16)_25%,transparent_25%),linear-gradient(45deg,transparent_75%,oklch(0.75_0.01_80/0.16)_75%),linear-gradient(-45deg,transparent_75%,oklch(0.75_0.01_80/0.16)_75%)] [background-position:0_0,0_12px,12px_-12px,-12px_0] [background-size:24px_24px]"
            />
            <div
              className={cx(
                "relative mx-auto flex h-full min-h-0 w-full items-center justify-center",
                frameless
                  ? "max-h-none max-w-none p-0 lg:min-h-0"
                  : "studio-vrm-framing",
              )}
            >
              <div
                ref={broadcastViewportHostRef}
                className={cx(
                  "relative h-full min-h-0 overflow-hidden bg-transparent",
                  frameless
                    ? "max-h-none w-full rounded-none border-0 shadow-none lg:min-h-0"
                    : "studio-vrm-frame rounded-xl border border-line/80 shadow-[inset_0_0_0_1px_oklch(1_0_0/0.04)]",
                )}
                style={{
                  cursor: texturePaintInteractionEnabled
                    ? texturePaintEyedropperActive
                      ? "crosshair"
                      : texturePaintSettings.tool === "fill"
                        ? "cell"
                        : "crosshair"
                    : undefined,
                }}
              >
                <p id={viewportInstructionsId} className="sr-only">
                  {texturePaintModeSelected
                    ? frame.text("paintViewGuide")
                    : frame.text("viewGuide")}
                </p>
                <Canvas
                  events={createStudio3dPointerEvents}
                  role="group"
                  tabIndex={0}
                  aria-keyshortcuts="B F I"
                  aria-label={
                    texturePaintModeSelected
                      ? frame.text("paintViewLabel")
                      : frame.text("viewLabel")
                  }
                  aria-describedby={viewportInstructionsId}
                  onKeyDown={(event) => {
                    if (
                      !texturePaintInteractionEnabled
                      || texturePaintStrokeActive
                      || event.metaKey
                      || event.ctrlKey
                      || event.altKey
                    ) {
                      return;
                    }
                    const key = event.key.toLowerCase();
                    if (key === "i") {
                      event.preventDefault();
                      setTexturePaintEyedropperActive((active: boolean) => !active);
                    } else if (key === "b") {
                      event.preventDefault();
                      setTexturePaintEyedropperActive(false);
                      setTexturePaintSettings((current: StudioVrmTexturePaintPanelSettings) => ({
                        ...current,
                        tool: "surface-brush",
                      }));
                    } else if (key === "f") {
                      event.preventDefault();
                      setTexturePaintEyedropperActive(false);
                      setTexturePaintSettings((current: StudioVrmTexturePaintPanelSettings) => ({
                        ...current,
                        tool: "fill",
                      }));
                    }
                  }}
                  key={h.vrmCanvasRecoveryGeneration ?? 0}
                  camera={{ fov: activeCamera.fov, position: activeCamPosVec, near: 0.1, far: 20 }}
                  className="h-full w-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
                  dpr={canvasDpr}
                  shadows="percentage"
                  frameloop={viewportBudget.visible || captureActive ? vrmFrameLoop : "never"}
                  gl={{ alpha: true, antialias: !h.vrmLowQualityMode && gpuTier !== "low", powerPreference: h.vrmLowQualityMode ? "low-power" : "high-performance" }}
                  onCreated={({ gl }) => {
                    gl.outputColorSpace = THREE.SRGBColorSpace; gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.0;
                    gl.shadowMap.autoUpdate = false; gl.shadowMap.needsUpdate = true; gl.setClearColor(0x000000, 0); gl.setClearAlpha(0);
                  }}
                >
                  <StudioVrmDemandShadowController activeMotion={Boolean(idleAnimation || physicsPreview || webcamActive || jointHandleInteracting || isViewportHandIkDragging || persistentIkReconciling)} sceneDeps={[vrm, bodyRotation, bodyScale, customBones, customYOffset, poseTranslations, expressionWeights, fingerEdits, proportionRigRevision, avatarForgeState, avatarForgeReferencePreviewActive, lighting, lightingTone, envVariant, mannequinMode, activeProps, propAttachments, vrmPropItems, h.costumeState, h.wardrobeAutoHide, wardrobeState, wardrobeFitReport, captureActive, broadcastPreviewReceipt, idleAnimation, physicsPreview, webcamActive]} />
                  <StudioVrmCanvasSizeSync dpr={canvasDpr} paused={captureActive} />
                  {previewDisplay && vrm ? (
                    <StudioVrmStillInk vrm={vrm} refineInk={refineInk} movingPreview={movingPreview} captureOperationRef={h.captureOperationRef} />
                  ) : null}
                  <CaptureBridge onCaptureUpdate={onCaptureUpdate} onContextLostChange={h.setVrmContextLost} />
                  {broadcastPreviewReceipt ? (
                    <StudioVrmBroadcastPreviewBridge
                      receipt={broadcastPreviewReceipt}
                      environmentRef={envRootRef}
                      groundRef={groundShadowRef}
                      onError={handleBroadcastPreviewRuntimeError}
                    />
                  ) : null}
                  <StudioVrmViewportReadyFrame
                    revision={`${installedModelId ?? "empty"}:${status}:${texturePaintModeSelected ? "surface" : "standard"}`}
                  />
                  <StudioVrmTexturePaintInvalidateBridge
                    onReady={handleTexturePaintInvalidateReady}
                  />
                  <CameraDirector
                    presetId={activeCameraId}
                    poseId={presentation === "shaper" ? framingPoseId : undefined}
                    resetNonce={viewResetNonce} vrm={vrm} viewportApiRef={h.viewportApiRef}
                    interactionLocked={viewportCameraInteractionLocked || broadcastPreviewActive}
                  />
                  <ViewportController onReady={handleViewportReady} vrm={vrm} presetId={activeCameraId} resetNonce={viewResetNonce} cutCameraRef={h.cutCameraRef} />
                  <StudioVrmViewportLighting
                    tone={lightingTone}
                    lighting={lighting}
                    env={envVariant}
                    formStudy={mannequinMode}
                    envRootRef={envRootRef}
                  />
                  {vrm ? (
                    <VrmActor
                      bodyRotation={bodyRotation}
                      customBones={customBones}
                      customYOffset={customYOffset}
                      poseTranslations={poseTranslations}
                      expressionWeights={expressionWeights}
                      vrm={vrm}
                      customColors={customColors}
                      materialFx={materialFx}
                      webcamActive={webcamActive}
                      trackingDataRef={trackingDataRef}
                      idleAnimation={idleAnimation}
                      capturePaused={isCapturing}
                      fingerEdits={effectiveFingerEdits}
                      authoredFingerEdits={fingerEdits}
                      authoredLocks={lockedPoseBones}
                      autoGripFingerOverrides={h.autoGripFingerOverrides}
                      lockedPoseBones={contactLocks}
                      documentLockedBonesRef={h.documentLockedBonesRef}
                      bodyScale={bodyScale}
                      rigRevision={proportionRigRevision}
                      texturePaintEnabled={texturePaintInteractionEnabled}
                      texturePaintMutationBlockedRef={texturePaintMutationBlockedRef}
                      texturePaintRuntime={texturePaintRuntime}
                      texturePaintSettings={texturePaintSettings}
                      texturePaintEyedropperActive={texturePaintEyedropperActive}
                      onTexturePaintColorSampled={handleTexturePaintColorSampled}
                      onTexturePaintEyedropperComplete={() =>
                        setTexturePaintEyedropperActive(false)}
                      onTexturePaintSurfaceStateChange={setTexturePaintSurfaceToolSnapshot}
                    />
                  ) : null}
                  {vrm && (manualPoseBoneOverlayVisible || photoPoseLowConfidenceOverlayVisible) ? (
                    <VrmPoseBoneOverlay
                      vrm={vrm}
                      selectedBone={selectedViewportPoseBone}
                      lockedBones={lockedPoseBones}
                      handIkEnabled={viewportHandIkEnabled}
                      highlightedBones={photoPoseLowConfidenceBones}
                      onSelect={selectViewportPoseBone}
                      onDrag={handleViewportHandIkDrag}
                    />
                  ) : null}
                  {vrm ? (
                    <StudioVrmAvatarForge
                      facePreviewKey={stillPreview && presentation === "shaper" && status === "ready" && viewportBudget.visible
                        && !captureActive && !h.vrmContextLost && !webcamActive && !h.webcamLoading && !avatarForgeReferencePreviewActive
                        ? `${activeCameraId}:${framingPoseId}:${viewResetNonce}:${h.vrmCanvasRecoveryGeneration}` : undefined}
                      thumbnailHair={h.thumbnailHair}
                      vrm={vrm}
                      state={avatarForgeReferencePreviewActive?.state ?? avatarForgeState}
                      rigRevision={proportionRigRevision}
                      faceController={avatarForgeFaceController}
                    />
                  ) : null}
                  {vrm ? (
                    <StudioVrmMannequinMaterial
                      vrm={vrm}
                      enabled={mannequinMode}
                      customColors={customColors}
                      materialFx={materialFx}
                    />
                  ) : null}
                  {vrm ? (
                    <StudioVrmJointHandles
                      key={`${jointHandleSessionGeneration}:${proportionRigRevision}`}
                      vrm={vrm}
                      visible={
                        jointHandlesVisible
                        && activePanelTab === "pose"
                        && !broadcastPreviewActive
                        && !isCapturing
                        && !isSharingPose
                        && !isThumbnailCapturing
                        && !persistentIkReconciling
                      }
                      focusHand={studioVrmInspectionHand(activeCameraId)}
                      effectorSceneTargets={ikTargetsSceneLocal}
                      poleSceneTargets={ikPolesSceneLocal}
                      selectedBone={selectedJointHandle}
                      selectedPole={selectedIkPole}
                      lockedBones={lockedPoseBones}
                      dragMode={ikHandleDragMode}
                      axisLock={ikHandleAxisLock}
                      disabled={webcamActive || idleAnimation || isCapturing || persistentIkReconciling}
                      onSelectBone={handleJointHandleSelect}
                      onSelectPole={handleJointHandlePoleSelect}
                      onToggleBoneLock={togglePoseBoneLock}
                      onBoneRotationGesture={handleViewportJointRotationGesture}
                      onEffectorPreview={previewJointHandleIk}
                      onEffectorCommit={handleJointHandleIkCommit}
                      onEffectorRollback={handleJointHandleIkRollback}
                      onPolePreview={previewJointHandlePole}
                      onPoleCommit={handleJointHandlePoleCommit}
                      onPoleRollback={handleJointHandleIkRollback}
                      onInteractionActiveChange={setJointHandleInteracting}
                    />
                  ) : null}
                  {vrm && poseBalanceActive ? (
                    <StudioVrmPoseBalanceBridge
                      key={installedModelId ?? "empty"}
                      vrm={vrm}
                      floorHeight={h.rigFloorHeight}
                      onReport={handlePoseBalanceReport}
                    />
                  ) : null}
                  {vrm && (
                    <StudioVrmViewportPropAttachments
                      vrm={vrm}
                      instances={vrmPropItems}
                      attachmentIntent={attachmentIntent}
                      onAttachmentStatus={h.onLinkedCutPropStatus}
                      capturePaused={isCapturing}
                      metrics={effectivePropRigMetrics}
                      rigRevision={proportionRigRevision}
                    />
                  )}
                  {vrm && vrmPropItems.length > 0 ? (
                    <StudioVrmGripContactRefine
                      vrm={vrm}
                      items={vrmPropItems}
                      metrics={effectivePropRigMetrics}
                      rigRevision={proportionRigRevision}
                      lockedBones={contactLocks} capturePaused={isCapturing}
                      idleGripPoseId={idleGripPoseId} gripIntent={gripIntent}
                      disabled={gripDisabled}
                    />
                  ) : null}
                  {vrm ? <StudioVrmGarmentRegionPicker vrm={vrm} /> : null}
                  {vrm ? (
                    <StudioVrmRuntimeCommit
                      vrm={vrm}
                      physicsPreview={physicsPreview}
                      capturePaused={isCapturing}
                      webcamActive={webcamActive}
                    />
                  ) : null}
                  {vrm ? (
                    <StudioVrmWebcamGround
                      vrm={vrm} webcamActive={webcamActive} trackingDataRef={trackingDataRef}
                      yOffset={customYOffset} floorHeight={h.rigFloorHeight} capturePaused={isCapturing}
                    />
                  ) : null}
                  {vrm && wardrobeSlotMetrics
                    ? WARDROBE_SLOTS.map((slot) => {
                        const equip = wardrobeState[slot];
                        const fit = wardrobeFitReport.slots[slot];
                        return equip ? (
                          <StudioVrmWardrobeAttachment
                            key={`${proportionRigRevision}:${slot}`}
                            vrm={vrm}
                            slot={slot}
                            equip={equip}
                            metrics={wardrobeSlotMetrics[slot]}
                            effectiveFit={fit?.effectiveFit ?? equip.fit}
                            outfit={wardrobeFitReport.slots}
                            capturePaused={isCapturing}
                            rigRevision={proportionRigRevision}
                            onSurfaceReceipt={handleWardrobeSurfaceReceipt}
                            onAttachmentStatus={h.onLinkedCutWardrobeStatus}
                            onXpbdCaptureSyncChange={handleWardrobeXpbdCaptureSyncChange}
                          />
                        ) : null;
                      })
                    : null}
                  {activeProps.map((propId: string) => {
                    const propDef = SCENE_PROPS.find((p) => p.id === propId);
                    if (!propDef) return null;
                    return (
                      <SceneProp3D
                        key={propId}
                        propId={propId}
                        vrm={vrm}
                        config={propAttachments[propId]}
                        defaultPosition={propDef.position}
                        defaultScale={propDef.scale}
                        rigRevision={proportionRigRevision}
                      />
                    );
                  })}
                  {vrm ? <StudioVrmGroundShadow vrm={vrm} groundRef={groundShadowRef} /> : null}
                  <CharacterShaperOrbitControls lookAt={vrm?.lookAt} gazePaused={Boolean(webcamActive)} captureFrozen={Boolean(isCapturing || isSharingPose || isThumbnailCapturing)}
                    presentation={presentation}
                    makeDefault
                    enabled={
                      !isViewportHandIkDragging
                      && !jointHandleInteracting
                      && !texturePaintStrokeActive
                      && !viewportCameraInteractionLocked
                      && !broadcastPreviewActive
                    }
                    enableRotate={!texturePaintInteractionEnabled}
                    enablePan={false}
                    autoRotate={
                      turntable
                      && !texturePaintModeSelected
                      && !jointHandleInteracting
                      && !isViewportHandIkDragging
                      && !viewportCameraInteractionLocked
                      && !broadcastPreviewActive
                    }
                    autoRotateSpeed={1.6}
                    minDistance={1.3}
                    maxDistance={5.2}
                    target={activeCamTargetTuple}
                    onStart={() => setViewportHinted(true)}
                    onChange={viewportBudget.onCameraChange}
                  />
                </Canvas>

                {poseBalanceWarning && poseBalanceReport ? (
                  <div
                    className="absolute bottom-2.5 left-2.5 z-10 flex max-w-[calc(100%-1.25rem)] items-center gap-1.5 rounded-2xl border border-warning/40 bg-panel/92 px-3 py-1 text-xs font-bold text-warning shadow-sm sm:max-w-[calc(100%-5rem)]"
                    role="status"
                    data-studio-vrm-pose-balance={poseBalanceReport.severity}
                  >
                    <AlertTriangle size={11} aria-hidden className="shrink-0" />
                    <span>{balanceText(poseBalanceWarning)}<span className="max-sm:sr-only"> {balanceText(`${poseBalanceWarning}Hint`)}</span></span>
                    {poseBalanceReport.warnings.length > 1 ? (
                      <span className="shrink-0 text-fg-3">+{poseBalanceReport.warnings.length - 1}</span>
                    ) : null}
                  </div>
                ) : null}

                <StudioVrmViewportStatusOverlay
                  status={status}
                  presentation={presentation}
                  error={error}
                  onOpenLibrary={() => {
                    handlePanelTabChange("character");
                    handleCharacterSectionChange("library");
                  }}
                  onSampleLoad={handleSampleLoad}
                />
              </div>
              {vrm && !broadcastPreviewActive && presentation === "poser" ? (
                <>
                  {/* 손을 든 자세에서 관절 핸들(층 최대 80)이 단추를 덮지 않게 그 위에 둔다. */}
                  <div className="studio-vrm-history-tools">
                    <StudioToolHintTarget
                      hint={hints.undo}
                      disabled={!viewportCanUndo}
                      unavailableReason={captureLockReason ?? (texturePaintStrokeActive
                        ? frozenStatus5Text("studio.frozenStatus5.vrmViewport.undoPaintLocked", "표면 페인트 획을 마친 뒤 실행 취소할 수 있어요.")
                        : !viewportCanUndo ? frozenStatus5Text("studio.frozenStatus5.vrmViewport.undoUnavailable", "되돌릴 캐릭터 변경이 없어요.") : undefined)}
                      preferredSide="right"
                    >
                      <button
                        type="button"
                        aria-label={frame.text("undo")}
                        disabled={!viewportCanUndo}
                        className={cx(VIEWPORT_BTN, "disabled:cursor-not-allowed disabled:opacity-40")}
                        onClick={doUndo}
                      >
                        <Undo2 size={16} aria-hidden />
                      </button>
                    </StudioToolHintTarget>
                    <StudioToolHintTarget
                      hint={hints.redo}
                      disabled={!viewportCanRedo}
                      unavailableReason={captureLockReason ?? (texturePaintStrokeActive
                        ? frozenStatus5Text("studio.frozenStatus5.vrmViewport.redoPaintLocked", "표면 페인트 획을 마친 뒤 다시 실행할 수 있어요.")
                        : !viewportCanRedo ? frozenStatus5Text("studio.frozenStatus5.vrmViewport.redoUnavailable", "다시 적용할 캐릭터 변경이 없어요.") : undefined)}
                      preferredSide="right"
                    >
                      <button
                        type="button"
                        aria-label={frame.text("redo")}
                        disabled={!viewportCanRedo}
                        className={cx(VIEWPORT_BTN, "disabled:cursor-not-allowed disabled:opacity-40")}
                        onClick={doRedo}
                      >
                        <Redo2 size={16} aria-hidden />
                      </button>
                    </StudioToolHintTarget>
                  </div>
                  {photoPoseLowConfidenceOverlayVisible ? (
                    <div
                      className="absolute left-1/2 top-2.5 z-10 flex max-w-[calc(100%-8rem)] -translate-x-1/2 items-center gap-1.5 rounded-full border border-warning/40 bg-panel/92 py-1 pl-3 pr-1 text-xs font-bold text-warning shadow-sm"
                      role="status"
                    >
                      <AlertTriangle size={11} aria-hidden className="shrink-0" />
                      <span className="truncate">
                        {frame.text("lowConfidence", { count: photoPoseLowConfidenceBones.length })}
                      </span>
                      <button
                        type="button"
                        aria-label={frame.text("lowConfidenceClose")}
                        className="grid size-11 shrink-0 place-items-center rounded-full text-fg-3 hover:bg-raised hover:text-fg"
                        onClick={() => setPhotoPoseLowConfidenceBones([])}
                      >
                        <X size={12} aria-hidden />
                      </button>
                    </div>
                  ) : null}
                  <div className="studio-vrm-camera-tools">
                    <StudioToolHintTarget
                      hint={hints.zoomIn}
                      disabled={viewportCameraInteractionLocked}
                      unavailableReason={viewportCameraInteractionLocked ? frame.text("cameraLocked") : undefined}
                      preferredSide="left"
                    >
                      <button type="button" aria-label={frame.text("zoomIn")} disabled={viewportCameraInteractionLocked} className={VIEWPORT_BTN} onClick={() => zoomViewport(0.82)}>
                        <ZoomIn size={16} aria-hidden />
                      </button>
                    </StudioToolHintTarget>
                    <StudioToolHintTarget
                      hint={hints.zoomOut}
                      disabled={viewportCameraInteractionLocked}
                      unavailableReason={viewportCameraInteractionLocked ? frame.text("cameraLocked") : undefined}
                      preferredSide="left"
                    >
                      <button type="button" aria-label={frame.text("zoomOut")} disabled={viewportCameraInteractionLocked} className={VIEWPORT_BTN} onClick={() => zoomViewport(1.22)}>
                        <ZoomOut size={16} aria-hidden />
                      </button>
                    </StudioToolHintTarget>
                    <StudioToolHintTarget
                      hint={hints.resetView}
                      disabled={viewportCameraInteractionLocked}
                      unavailableReason={viewportCameraInteractionLocked ? frame.text("cameraLocked") : undefined}
                      preferredSide="left"
                    >
                      <button type="button" aria-label={frame.text("resetView")} disabled={viewportCameraInteractionLocked} className={VIEWPORT_BTN} onClick={handleViewReset}>
                        <Maximize2 size={16} aria-hidden />
                      </button>
                    </StudioToolHintTarget>
                    <StudioToolHintTarget
                      hint={hints.turntable}
                      disabled={texturePaintModeSelected || viewportCameraInteractionLocked}
                      unavailableReason={
                        viewportCameraInteractionLocked
                          ? frame.text("cameraLocked")
                        : texturePaintModeSelected
                          ? frame.text("turntableLocked")
                          : undefined
                      }
                      preferredSide="left"
                    >
                      <button
                        type="button"
                        aria-label={frame.text(turntable ? "turntableStop" : "turntableStart")}
                        aria-pressed={turntable}
                        disabled={texturePaintModeSelected || viewportCameraInteractionLocked}
                        className={cx(
                          VIEWPORT_BTN,
                          turntable && "border-accent/60 bg-accent text-on-accent hover:bg-accent/90 hover:text-on-accent",
                          "disabled:cursor-not-allowed disabled:opacity-40",
                        )}
                        onClick={() => {
                          setTurntable((v: boolean) => !v);
                          setViewportHinted(true);
                        }}
                      >
                        <RotateCw size={16} aria-hidden className={turntable ? "animate-spin motion-reduce:animate-none [animation-duration:3s]" : ""} />
                      </button>
                    </StudioToolHintTarget>
                  </div>
                  {!poseBalanceWarning && (texturePaintModeSelected || !viewportHinted) ? (
                    <div className="studio-vrm-camera-tip pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center">
                      <span
                        className={cx(
                          "rounded-full border px-3 py-1 text-xs font-medium shadow-sm",
                          texturePaintModeSelected
                            ? "border-accent/40 bg-panel/92 text-fg-2"
                            : "border-line/70 bg-panel/85 text-fg-3",
                        )}
                      >
                        {texturePaintModeSelected
                          ? frame.text("tipPaint")
                          : activePanelTab === "pose" && jointHandlesVisible
                            ? frame.text("tipJoints")
                            : frame.text("tipView")}
                      </span>
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          </section>
  );
}
