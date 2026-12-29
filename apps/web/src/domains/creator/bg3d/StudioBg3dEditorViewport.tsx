"use no memo";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { useStudioBg3dViewportMode } from "./useStudioBg3dCameraFrameLock";
import { StudioBg3dCameraNavigationBridge } from "./StudioBg3dCameraNavigationBridge";
import { StudioBg3dCameraNavigationPanel } from "./StudioBg3dCameraNavigationPanel";
import { Pin, PinOff, TriangleAlert, X } from "lucide-react";
import { useStageSelectionPreview } from "./useStageSelectionPreview";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_3D_ACTION_LABELS } from "../scene-3d/viewport-ui/studio-3d-terminology";
import { STUDIO_BG3D_TRANSPARENT_CHECKERBOARD_STYLE } from "./studio-bg3d-editor-ui";
import { StudioBg3dSelectionCamera } from "./StudioBg3dEnvironmentCameraButton";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import { CaptureBridge } from "./StudioBg3dCaptureBridge";
import { StudioBg3dCanvasErrorBoundary } from "./StudioBg3dCanvasErrorBoundary";
import { StudioBg3dCaptureFrameOverlay, StudioBg3dCompositionOverlay } from "./StudioBg3dCompositionOverlay";
import { StudioStageFramingTraceFrame } from "./StudioStageFramingTrace";
import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";
import { StudioBg3dEngineRecoveryActions } from "./StudioBg3dEngineRecoveryActions";
import { StudioBg3dInferenceHud } from "./StudioBg3dInferenceHud";
import { StudioBg3dMobileViewportToolbar } from "./StudioBg3dMobileViewportToolbar";
import { createStudioBg3dMobileViewportControls } from "./studio-bg3d-mobile-viewport-controls";
import { StudioBg3dPlacementControls } from "./StudioBg3dPlacementControls";
import { StudioBg3dSmartPlacementButton } from "./StudioBg3dSmartPlacementButton";
import { STUDIO_BG3D_COMPOSITION_GUIDE_MODES } from "./studio-bg3d-composition-guide";
import { canShowStageStillInk, stageDisplayDpr, stageUsesSoftwareRenderer } from "./studio-bg3d-stage-display";
import { stageCaptureDisplayHold, stageSoftwareFrameOwner } from "./studio-bg3d-render-policy";
import { StudioBg3dInsertDisplayContext } from "./studio-bg3d-insert-display";
import { StudioBg3dViewFrameClear } from "./StudioBg3dViewFrameClear";
import { StudioBg3dViewportReadinessOverlay } from "./StudioBg3dViewportReadinessOverlay";
import { useBg3dLayoutFlag } from "./studio-bg3d-layout-flags";
import { acceptStudioBg3dViewportRenderer, isStudioBg3dCanvasFactoryPending } from "./studio-bg3d-canvas-renderer-admission";
import { createStudioBg3dPointerEvents } from "./studio-bg3d-pointer-events";
import { useStudioBg3dProSuiteHint } from "./studio-bg3d-prosuite-hint";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const StudioBg3dTurntableController = lazyRetry(() => import("./StudioBg3dTurntableController").then((m) => ({ default: m.StudioBg3dTurntableController })), "StudioBg3dTurntableController");
const StudioBg3dTurntableMotion = lazyRetry(() => import("./StudioBg3dTurntableMotion").then((m) => ({ default: m.StudioBg3dTurntableMotion })), "StudioBg3dTurntableMotion");

export function StudioBg3dEditorViewport({ h, simplified = false, onOpenProSuite }: { h: StudioBg3dEditorHostBag; simplified?: boolean; onOpenProSuite?: () => void }) {
  const proSuiteHint = useStudioBg3dProSuiteHint();
  const {
    THREE, OrbitControls, OrthographicCamera, View, Canvas, Aperture, Boxes, Crosshair, LayoutTemplate,
    LocateFixed, Magnet, Maximize2, MoveDown, Redo2, Ruler, ScanLine, Undo2, SlidersVertical, ZoomIn,
    ZoomOut, Suspense, useState, Fragment, getSkyPreset, StudioToolHintTarget,
    isStudioBg3dViewportControlTarget, describeStudioBg3dPhysicsStatus, cx, normalizeStudioBg3dSnapSettings,
    isStudioBg3dPhysicsTransientPhase, BG3D_VIEWPORT_HINTS, TRANSFORM_MODES, VIEWPORT_BTN,
    StudioBg3dPhysicsTransport, StudioBg3dPlacementPointerController, BgAdaptiveDprController,
    BgViewportController, StudioBg3dSharedCharacterStatusOverlay, StudioBg3dImmersiveRenderBridge,
    StudioBg3dWebXrSessionBridge, open, sharedSceneSession, sharedStageResolution, adaptiveDprScale,
    engineRuntime, applyStudioBg3dThreeRenderSettings, setEngineFrameTimeMs, setAdaptiveDprScale, primitives,
    selectedIds, setSelectedIds, transformMode, setTransformMode, lineArtPreview, setLineArtPreview,
    isTransforming, isQuadView, setIsQuadView, webXrBridgeGeneration, webXrCanvasGeneration, viewTopRef,
    viewFrontRef, viewRightRef, viewPerspRef, isCapturing, activePanelTab, viewEditorSection,
    setViewEditorSection, physicsPhase, physicsDurationSeconds, physicsProgress, physicsCurrentSeconds,
    physicsError, physicsPreviewRevision, viewportHinted, canUndo, canRedo, isBatchRenderingShots,
    measurementActive, measurementStatus, measurementActiveRef, snapSettings, setSnapSettings,
    surfaceSnapArmed, surfaceSnapAlignNormal, setSurfaceSnapAlignNormal, surfaceSnapStatus,
    setSurfaceSnapStatus, customModels, modelLibrary, placementSession, modelRenderer, setModelRenderer,
    modelRendererRef, isRestoringScene, sceneBaseDocument, transparentInsert, modalDialogRef,
    viewportHostRef, viewportBoxSize, primitiveObjectsRef, surfaceSnapArmedRef, physicsPhaseRef, latestPhysicsSamplesRef,
    physicsSessionRef, physicsTransportActionRef, handleViewportReady, handleWebXrControllerReady,
    handleWebXrSessionStateChange, deviceQuality, physicsInteractionLocked, doUndo, doRedo,
    groundSelectedEntity, placeSelectedModelRecipe, centerAndGroundSelectedEntity,
    zoomCameraBy, applyCameraPreset, focusSelectedEntity, cancelCustomModelPlacement,
    rotateCustomModelPlacement, commitCustomModelPlacement, handlePanelTabChange, onCaptureUpdate,
    requestUserClose, snapSettingsSummary, surfaceSnapDisabledReason, measurementDisabledReason,
    focusSelectionDisabledReason, cancelMeasurement, toggleMeasurement, toggleSurfaceSnap, ltCaptureSafeFrame,
    ltCaptureAspectLabel, resetPhysicsPreview, pausePhysicsPreview, resumePhysicsPreview, bakePhysicsPreview,
    immersiveSceneActive, effectiveIsQuadView, mainViewTrackRef, bg3dFrameLoop, renderedSkyPresetId,
    primitiveById, customModelById, sceneContent, mainCameraNearClip, mainCameraUp, mainCameraNode,
    immersiveCameraNode, mainScenePresentationNode, commonOrbitControls, includeSharedCharactersInCapture,
    setSelectedSharedCharacterElementId, sharedCharacterPreviewOmissionCount, sharedCharacterReadyCount,
    sharedCharacterRelationshipLabel, sharedCharacterUnavailableCount, sharedCharacters, placementActive,
    renderedBackgroundSettings, quadViewHint, snapToggleHint, lineArtPreviewHint, surfaceSnapHint,
    canPlaceSelectedModelRecipe, centerGroundSelectionDisabledReason, groundSelectionDisabledReason,
    measurementDraft, measurementStartWorld, placementPreviewAsset, setTransformSpaceOverride, setWebXrSupport,
    transformSpace,
  } = readStudioBg3dEditorBindings(R, h);
  const cameraFrameLocked = h.cameraFrameLocked === true;
  const { turntableRunning, setTurntableRunning } = useStudioBg3dViewportMode(simplified, h);
  const guide = STUDIO_BG3D_COMPOSITION_GUIDE_MODES.find(item => item.id === h.compositionGuideMode)
    ?? STUDIO_BG3D_COMPOSITION_GUIDE_MODES[0];
  const compositionGuideMode = guide.id;
  const [softwareRenderer, setSoftwareRenderer] = useState(false);
  const [turntableSpeedRpm, setTurntableSpeedRpm] = useState(2);
  const [extraCanvasToolsOpen, setExtraCanvasToolsOpen] = useState(false);
  const bt = useBilingual("StudioBg3dEditorViewport");
  const [pinViewport, setPinViewport] = useState(true);
  const PinIcon = pinViewport ? Pin : PinOff;
  const cycleCompositionGuide = () => {
    const modes = STUDIO_BG3D_COMPOSITION_GUIDE_MODES;
    const next = modes[modes.indexOf(guide) + 1] ?? modes[0];
    h.setCompositionGuideMode?.(next.id);
  };
  const sceneIsEmpty = primitives.length === 0 && customModels.length === 0 && sharedCharacters.length === 0;
  const fixedFrame = simplified && !immersiveSceneActive && !effectiveIsQuadView && !sceneIsEmpty && ltCaptureSafeFrame && !ltCaptureSafeFrame.followsViewport
    ? { containerType: "size", "--stage-frame-aspect": ltCaptureSafeFrame.aspectRatio } as const : undefined;
  const canPin = !simplified && !immersiveSceneActive && !placementActive && !sceneIsEmpty;
  useBg3dLayoutFlag("mobileScenePin", canPin && pinViewport);
  const turntablePaused = cameraFrameLocked || isCapturing || isTransforming || physicsInteractionLocked || placementActive || measurementActive || immersiveSceneActive;
  const preview = useStageSelectionPreview(h, canPin && open && !effectiveIsQuadView
    && !isTransforming && !turntableRunning && !isCapturing && !isBatchRenderingShots && !isRestoringScene
    && !h.renderingThumbnail && !measurementActive && !surfaceSnapArmed && !physicsInteractionLocked
    && !h.actorDetailPreview && !h.hidePlacementTools && !h.framingPreviews?.copyFrame
    && engineRuntime.plan.status === "available" && engineRuntime.canvasStage === "rendered");
  const previewButton = preview.available && (
    <button type="button" data-testid="stage-selection-preview" aria-pressed={preview.active}
      aria-label={bt("선택 확대", "Inspect selection")} onClick={preview.toggle}
      title={preview.active ? bt("확대 닫기 (Esc)", "Close preview (Esc)")
        : bt("원고 구도는 그대로 두고 선택한 부분만 크게 보기", "Enlarge the selection without changing the shot")}
      className="inline-flex min-h-11 min-w-11 shrink-0 touch-manipulation items-center justify-center gap-1 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg shadow-sm hover:border-accent focus-visible:outline-2 focus-visible:outline-accent aria-pressed:border-accent aria-pressed:bg-accent-soft">
      {preview.active ? <X size={16} aria-hidden /> : <ZoomIn size={16} aria-hidden />}
      {preview.active ? bt("확대 닫기", "Close preview") : bt("선택 확대", "Inspect selection")}
    </button>
  );
  const displayHold = bg3dFrameLoop === "demand" ? stageCaptureDisplayHold(h) : null;
  const viewportTransparent = transparentInsert || renderedBackgroundSettings.mode === "transparent";
  return (
          <section
            data-bg3d-simplified={simplified || undefined}
            data-mobile-scene-pin={canPin ? String(pinViewport) : undefined}
            data-bg3d-camera-frame-locked={cameraFrameLocked || undefined}
            data-bg3d-placement-tools-hidden={h.hidePlacementTools || undefined}
            className="relative flex min-h-0 scroll-pt-11 flex-col overflow-x-hidden overflow-y-auto bg-[oklch(0.98_0_0)] lg:scroll-pt-0"
          >
            {/* Keep a finger-sized scroll surface outside the canvas's touch-action:none region. */}
            <div
              data-testid="bg3d-scroll-handle"
              className="sticky top-0 z-40 flex h-11 min-h-11 shrink-0 touch-pan-y items-center justify-center border-b border-line bg-panel px-3 text-xs font-medium text-fg-2 lg:hidden"
            >
              <span className="mr-auto [word-break:keep-all]">{preview.available ? bt("밀어서 도구 보기", "Swipe for tools")
                : bt("위아래로 밀어 도구와 안내 보기", "Swipe up or down to see tools")}</span>
              {previewButton}
              {canPin && (
                <button type="button" data-mobile-pin-control aria-pressed={pinViewport}
                  title={bt("장면을 화면 위에 고정", "Pin the scene above the tools")}
                  onClick={event => {
                    const handle = event.currentTarget;
                    setPinViewport(!pinViewport);
                    requestAnimationFrame(() => handle.isConnected && handle.scrollIntoView({ block: "nearest" }));
                  }}
                  className="ml-auto hidden min-h-11 items-center gap-1 px-2 text-xs font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent aria-pressed:text-accent">
                  <PinIcon size={15} aria-hidden />
                  {bt("장면 고정", "Pin scene")}
                </button>
              )}
            </div>
            {/* Mobile rows need 304+34px; the tablet rail needs 650+62px including padding. */}
            <div data-bg3d-viewport-frame="true" data-stage-fixed-frame={fixedFrame && true} style={fixedFrame}
              className="relative mx-auto flex h-full max-h-full min-h-[338px] w-full max-w-[min(92vw,960px)] shrink-0 items-center justify-center p-2 sm:min-h-[712px] sm:p-5 lg:max-h-[calc(100dvh-12rem)] lg:min-h-[420px]">
              {preview.available && (
                <div className="absolute top-2 left-1/2 z-20 hidden -translate-x-1/2 lg:flex">{previewButton}</div>
              )}
              {preview.unavailable && (
                <div role="status" className="pointer-events-none absolute inset-x-5 top-2 z-20 mx-auto w-fit max-w-[80%] rounded-lg border border-line bg-panel px-3 py-2 text-xs font-medium text-fg shadow-sm [word-break:keep-all] lg:top-14">
                  {bt("선택한 대상이 화면에 작게 보이도록 구도를 조절해 주세요.", "Frame a smaller, visible selection first.")}
                </div>
              )}
              <div
                ref={viewportHostRef}
                tabIndex={-1} role="application" aria-label={h.smartPlacementViewportLabel}
                data-testid="studio-bg3d-viewport" data-bg3d-recovery-quality={h.recoveryQuality?.active ? "low" : "normal"} data-bg3d-quality-dpr={deviceQuality.effectiveDpr} data-bg3d-adaptive-dpr-scale={adaptiveDprScale}
                data-bg3d-transparent-preview={viewportTransparent ? "true" : undefined}
                data-studio-bg3d-viewport-selected-ids={[...selectedIds].join(",")}
                data-stage-actor-detail={h.actorDetailPreview?.shot}
                data-studio-bg3d-viewport-highlighted-ids={h.actorDetailPreview ? "" : [...selectedIds].filter((id: string) => primitiveById.has(id) || customModelById.has(id)).join(",")}
                data-stage-selection-preview={preview.active || undefined}
                inert={immersiveSceneActive || preview.active || undefined}
                style={viewportTransparent ? STUDIO_BG3D_TRANSPARENT_CHECKERBOARD_STYLE : undefined}
                // Three 조작기가 포인터를 놓을 때마다 인라인 touch-action을 지우므로 이벤트를 받는 영역에 고정한다.
                className={cx(preview.active && "[&_[data-bg3d-viewport-control]]:hidden!", engineRuntime.plan.status === "available" && "touch-none!", "relative aspect-video h-full max-h-full min-h-0 w-auto max-w-full overflow-hidden rounded-xl border border-line/80 shadow-[inset_0_0_0_1px_oklch(1_0_0/0.04)] lg:min-h-[360px]", !viewportTransparent && "bg-card")}
              >
                {effectiveIsQuadView && (
                  <div data-bg3d-quad-view className="absolute inset-0 grid grid-cols-2 grid-rows-2 divide-x divide-y divide-line/80">
                    <div ref={viewTopRef} className="relative h-full w-full touch-none!" />
                    <div ref={viewPerspRef} className="relative h-full w-full touch-none!" />
                    <div ref={viewFrontRef} className="relative h-full w-full touch-none!" />
                    <div ref={viewRightRef} className="relative h-full w-full touch-none!" />
                  </div>
                )}
                {engineRuntime.phase === "probing" || isStudioBg3dCanvasFactoryPending(engineRuntime) ? (
                  <div
                    role="status"
                    data-testid="studio-bg3d-engine-probing"
                    className="flex h-full w-full items-center justify-center bg-panel p-6 text-center text-sm text-fg-2"
                  >
                    {isStudioBg3dCanvasFactoryPending(engineRuntime) ? "WebGPU 엔진 파일을 불러오고 있어요." : "선택한 3D 엔진을 확인하고 있어요."}
                  </div>
                ) : engineRuntime.plan.status !== "available" ? (
                  <div
                    role="alert"
                    data-testid="studio-bg3d-engine-unavailable"
                    className={cx(
                      "flex h-full w-full flex-col items-center justify-center gap-2 bg-panel text-center text-sm text-fg",
                      simplified ? "p-4" : "p-6",
                    )}
                  >
                    <span aria-hidden className="mb-1 grid size-11 place-items-center rounded-xl border border-warn/45 bg-warn/10 text-warn">
                      <TriangleAlert size={20} />
                    </span>
                    <p className="max-w-lg font-semibold [word-break:keep-all]">
                      {engineRuntime.deviceLostMessage ?? engineRuntime.plan.notice}
                    </p>
                    <p className={cx("max-w-md text-xs leading-relaxed text-fg-2 [word-break:keep-all]", simplified && "sr-only")}>
                      {engineRuntime.preference === "webgpu" && (
                        engineRuntime.webgl2Probe?.supported === false
                          ? "이 브라우저에서 WebGL2도 열리지 않았어요. 2D 원고로 돌아가 계속 작업할 수 있어요. "
                          : "WebGL2를 직접 선택해 같은 장면에서 계속 작업할 수 있어요. "
                      )}
                      자동으로 다른 엔진을 실행하지 않아요.
                    </p>
                    <StudioBg3dEngineRecoveryActions
                      preference={engineRuntime.preference}
                      webgl2Supported={engineRuntime.webgl2Probe?.supported ?? true}
                      onPreferenceChange={engineRuntime.setPreference}
                      onReopenLowQuality={h.resourceRecovery?.reopenLowQuality}
                      onReturnTo2d={h.resourceRecovery?.returnTo2d ?? requestUserClose}
                    />
                  </div>
                ) : (
                  <StudioBg3dCanvasErrorBoundary
                    resetKey={`${webXrCanvasGeneration}:${engineRuntime.canvasKey}`}
                    backend={engineRuntime.plan.backend}
                    onRendererError={engineRuntime.reportRendererFailure}
                  >
                  <Canvas
                  key={`${webXrCanvasGeneration}:${engineRuntime.canvasKey}`}
                  events={createStudioBg3dPointerEvents}
                  eventSource={viewportHostRef as unknown as React.RefObject<HTMLElement>}
                  camera={{
                    fov: sceneBaseDocument.camera.fovDegrees,
                    position: [...sceneBaseDocument.camera.position] as [number, number, number],
                    near: mainCameraNearClip,
                    far: 200,
                    up: [...mainCameraUp] as [number, number, number],
                  }}
                  className={cx(
                    "h-full w-full",
                    !immersiveSceneActive
                      && (surfaceSnapArmed || placementActive || measurementActive)
                      && "cursor-crosshair",
                    effectiveIsQuadView && "pointer-events-none absolute inset-0 z-10",
                  )}
                  dpr={stageDisplayDpr(h, simplified, softwareRenderer)}
                  frameloop={bg3dFrameLoop}
                  shadows={{ enabled: deviceQuality.shadows, type: THREE.PCFShadowMap }}
                  gl={engineRuntime.glFactory ?? { antialias: deviceQuality.antialias, alpha: true }}
                  onCreated={({ gl }) => {
                    if (!acceptStudioBg3dViewportRenderer(viewportHostRef.current, gl)) return;
                    setSoftwareRenderer(stageUsesSoftwareRenderer(gl));
                    modelRendererRef.current = gl;
                    setModelRenderer(gl);
                    if ("isWebGLRenderer" in gl && gl.isWebGLRenderer) engineRuntime.observeWebGl2Renderer(gl);
                    applyStudioBg3dThreeRenderSettings(gl, sceneBaseDocument.render);
                    gl.setClearColor(viewportTransparent ? "#000000" : renderedBackgroundSettings.mode === "color" ? renderedBackgroundSettings.color : getSkyPreset(renderedSkyPresetId).clearColor, viewportTransparent ? 0 : 1);
                  }}
                  onPointerMissed={(event: MouseEvent) => {
                    if (immersiveSceneActive || preview.active) return;
                    if (h.hidePlacementTools || isStudioBg3dViewportControlTarget(event.target)) return;
                    if (placementActive) return;
                    if (surfaceSnapArmedRef.current) {
                      setSurfaceSnapStatus({
                        tone: "error",
                        message: "붙일 수 있는 3D 객체의 표면을 클릭해 주세요.",
                      });
                      return;
                    }
                    if (!isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) {
                      setSelectedIds(new Set());
                      setSelectedSharedCharacterElementId(null);
                    }
                  }}
                >
                  <StudioBg3dWebXrSessionBridge
                    key={webXrBridgeGeneration}
                    domOverlayRootRef={modalDialogRef}
                    onControllerReady={handleWebXrControllerReady}
                    onSupportChange={setWebXrSupport}
                    onStateChange={handleWebXrSessionStateChange}
                  />
                  <BgAdaptiveDprController
                    diagnostics={engineRuntime.diagnostics}
                    targetFps={deviceQuality.targetFps}
                    resolutionPolicy={isCapturing ? "preserve" : "adaptive"}
                    // Freeze resolution beneath a held gizmo, including when a separate animation
                    // keeps the renderer continuous. Demand-frame idle gaps are not GPU timings.
                    paused={isTransforming || isCapturing || immersiveSceneActive || !open}
                    onScaleChange={setAdaptiveDprScale}
                    onFrameTimeChange={setEngineFrameTimeMs}
                  />
                  <StudioBg3dInsertDisplayContext.Provider value={displayHold}>
                  <StudioBg3dViewFrameClear softwareFrameOwner={softwareRenderer && bg3dFrameLoop === "demand" ? stageSoftwareFrameOwner(h) : undefined} />
                  {effectiveIsQuadView ? (
                    <Fragment>
                      <View track={viewTopRef as unknown as React.RefObject<HTMLElement>}>
                        <OrthographicCamera makeDefault position={[0, 15, 0]} rotation={[-Math.PI / 2, 0, 0]} zoom={40} near={-100} far={100} />
                        {sceneContent}
                        <OrbitControls makeDefault enableRotate={false} enableDamping dampingFactor={0.08} enablePan enabled={!cameraFrameLocked && !isTransforming && !isCapturing && !placementActive && !measurementActive} />
                      </View>
                      <View track={viewFrontRef as unknown as React.RefObject<HTMLElement>}>
                        <OrthographicCamera makeDefault position={[0, 0, 15]} rotation={[0, 0, 0]} zoom={40} near={-100} far={100} />
                        {sceneContent}
                        <OrbitControls makeDefault enableRotate={false} enableDamping dampingFactor={0.08} enablePan enabled={!cameraFrameLocked && !isTransforming && !isCapturing && !placementActive && !measurementActive} />
                      </View>
                      <View track={viewRightRef as unknown as React.RefObject<HTMLElement>}>
                        <OrthographicCamera makeDefault position={[15, 0, 0]} rotation={[0, Math.PI / 2, 0]} zoom={40} near={-100} far={100} />
                        {sceneContent}
                        <OrbitControls makeDefault enableRotate={false} enableDamping dampingFactor={0.08} enablePan enabled={!cameraFrameLocked && !isTransforming && !isCapturing && !placementActive && !measurementActive} />
                      </View>
                    </Fragment>
                  ) : null}
                  <View
                    key="studio-bg3d-main-view"
                    selectionPreview={preview.render}
                    portrait={!effectiveIsQuadView && !isCapturing && !h.renderingThumbnail ? h.actorDetailPreview?.portrait : undefined}
                    stillInkCamera={canShowStageStillInk(h) && (simplified || !turntableRunning || turntablePaused)
                      && sharedCharacters.some(actor => actor.scene.model.source === "bundled")
                      ? h.cameraNavigation?.controller : undefined}
                    copyFrame={h.framingPreviews?.copyFrame}
                    track={mainViewTrackRef as unknown as React.RefObject<HTMLElement>}
                    visible={!immersiveSceneActive}
                  >
                    {immersiveCameraNode ?? mainCameraNode}
                    <StudioBg3dPlacementPointerController
                      active={placementActive && !effectiveIsQuadView && !immersiveSceneActive}
                      objectsRef={primitiveObjectsRef}
                      {...h.placementPointerHandlers}
                    />
                    {!immersiveSceneActive ? (
                      <Fragment>
                        <CaptureBridge onCaptureUpdate={onCaptureUpdate} />
                        <BgViewportController onReady={h.dollyZoom?.onViewportReady ?? handleViewportReady} viewportElementRef={mainViewTrackRef} />
                        {h.cameraNavigation ? <StudioBg3dCameraNavigationBridge navigation={h.cameraNavigation}
                          captureInFlightRef={h.captureInFlightRef} frameLocked={cameraFrameLocked} simplified={simplified}
                          detailHost={simplified ? h : undefined} /> : null}
                      </Fragment>
                    ) : null}
                    {mainScenePresentationNode}
                    <StudioBg3dImmersiveRenderBridge active={immersiveSceneActive} />
                    {!immersiveSceneActive ? commonOrbitControls : null}
                    {!simplified && turntableRunning && !sceneIsEmpty && !immersiveSceneActive ? (
                      <Suspense fallback={null}>
                        <StudioBg3dTurntableMotion active={!turntablePaused} speedRpm={turntableSpeedRpm} />
                      </Suspense>
                    ) : null}
                  </View>
                  </StudioBg3dInsertDisplayContext.Provider>
                  </Canvas>
                  </StudioBg3dCanvasErrorBoundary>
                )}
                <StudioBg3dViewportReadinessOverlay
                  open={open}
                  engineRuntime={engineRuntime}
                  modelRenderer={modelRenderer}
                  onClearModelRenderer={() => { modelRendererRef.current = null; setModelRenderer(null); }}
                  isRestoringScene={isRestoringScene}
                  viewportHostRef={viewportHostRef}
                  onReturnTo2d={h.resourceRecovery?.returnTo2d ?? requestUserClose}
                />

                {simplified && open && !immersiveSceneActive && !effectiveIsQuadView && !isCapturing
                && !isBatchRenderingShots && !isRestoringScene && !h.hideCompositionGuides && viewportBoxSize && ltCaptureSafeFrame ? (
                  <StudioStageFramingTraceFrame frame={ltCaptureSafeFrame}
                    colorCanvas={!lineArtPreview && !h.recoveryQuality?.active && engineRuntime.plan.status === "available"
                      && engineRuntime.canvasStage === "rendered" && modelRenderer && "isWebGLRenderer" in modelRenderer && modelRenderer.isWebGLRenderer
                      ? modelRenderer.domElement : null} />
                ) : null}

                {!preview.active && !immersiveSceneActive && !effectiveIsQuadView && !isCapturing && viewportBoxSize && ltCaptureSafeFrame ? (
                  <>
                    <StudioBg3dCaptureFrameOverlay frame={ltCaptureSafeFrame} label={fixedFrame ? undefined : ltCaptureAspectLabel} />
                    {!h.hideCompositionGuides && (
                      <StudioBg3dCompositionOverlay mode={compositionGuideMode} viewportSize={viewportBoxSize} captureFrame={ltCaptureSafeFrame} />
                    )}
                  </>
                ) : null}

                {!simplified && !placementActive && (selectedIds.size === 1 || h.customModels.length === 3) ? (
                  <div data-bg3d-viewport-control="true" data-bg3d-location-shots="true"
                    className="absolute inset-x-2 bottom-2 z-10 flex flex-wrap items-end justify-center gap-1.5 pointer-events-none sm:inset-x-16 [&>button]:pointer-events-auto">
                    <StudioBg3dSelectionCamera h={h} />
                  </div>
                ) : null}
                  <StudioBg3dPlacementControls
                    session={placementSession} asset={placementPreviewAsset} smart={h.smartPlacement?.readControls()}
                    modelLibrary={modelLibrary}
                    viewportButtonClassName={VIEWPORT_BTN}
                    onConfirm={() => commitCustomModelPlacement()}
                    onRepeat={() => commitCustomModelPlacement(undefined, false, true)}
                    onScale={h.scaleCustomModelPlacement} onOffset={h.offsetCustomModelPlacement}
                    onRotateCounterClockwise={() => rotateCustomModelPlacement("counter-clockwise")}
                    onRotateClockwise={() => rotateCustomModelPlacement("clockwise")}
                    onCancel={() => cancelCustomModelPlacement("3D 모델 배치를 취소했어요.")}
                  />
                <div
                  data-bg3d-viewport-control="true"
                  inert={placementActive || undefined}
                  className={cx(
                    "max-sm:hidden",
                    "absolute left-2 top-2 z-10 grid grid-cols-3 gap-1.5 sm:left-2.5 sm:top-2.5 sm:flex sm:flex-col",
                    immersiveSceneActive && "hidden",
                  )}
                >
                  <div className="col-span-3 grid grid-cols-3 gap-1 rounded-lg border border-line bg-panel/95 p-1 shadow-sm sm:flex sm:flex-col">
                    {TRANSFORM_MODES.map((m) => {
                      const ModeIcon = m.icon;
                      const isActive = transformMode === m.id;
                      return (
                        <StudioToolHintTarget key={m.id} hint={m.hint} preferredSide="right">
                          <button
                            type="button"
                            aria-label={m.label}
                            aria-pressed={isActive}
                            disabled={physicsInteractionLocked || placementActive}
                            className={cx(
                              "grid size-11 place-items-center rounded-md text-fg-2 transition-colors duration-150 hover:bg-accent-soft hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                              isActive && "bg-accent text-on-accent hover:bg-accent/90 hover:text-on-accent"
                            )}
                            onClick={() => {
                              if (measurementActiveRef.current) {
                                cancelMeasurement("변형 도구로 전환해 줄자 측정을 취소했어요.");
                              }
                              setTransformMode(m.id);
                            }}
                          >
                            <ModeIcon size={15} aria-hidden />
                          </button>
                        </StudioToolHintTarget>
                      );
                    })}
                  </div>
                  <StudioToolHintTarget
                    className="col-span-2 sm:col-span-1"
                    hint={{
                      id: "bg3d:transform:space",
                      title: transformSpace === "local" ? STUDIO_3D_ACTION_LABELS.objectAxis : STUDIO_3D_ACTION_LABELS.worldAxis,
                      description:
                        transformSpace === "local"
                          ? "선택 객체가 회전한 방향을 기준으로 기즈모 축을 표시해요."
                          : "장면의 고정된 X·Y·Z 방향을 기준으로 기즈모 축을 표시해요.",
                      preview: "object-rotate",
                      tip: "한 번 선택한 축 기준은 이동, 회전, 크기 도구를 바꿔도 유지돼요.",
                    }}
                    disabled={
                      physicsInteractionLocked ||
                      placementActive ||
                      isCapturing ||
                      isRestoringScene ||
                      isBatchRenderingShots
                    }
                    preferredSide="right"
                  >
                    <button
                      type="button"
                      aria-label={`${transformSpace === "local" ? STUDIO_3D_ACTION_LABELS.objectAxis : STUDIO_3D_ACTION_LABELS.worldAxis} · ${
                        transformSpace === "local" ? STUDIO_3D_ACTION_LABELS.switchToWorldAxis : STUDIO_3D_ACTION_LABELS.switchToObjectAxis
                      }`}
                      aria-pressed={transformSpace === "local"}
                      data-testid="bg3d-transform-space-toggle"
                      disabled={
                        physicsInteractionLocked ||
                        placementActive ||
                        isCapturing ||
                        isRestoringScene ||
                        isBatchRenderingShots
                      }
                      className={cx(
                        "inline-flex min-h-11 w-full items-center justify-center whitespace-nowrap rounded-lg border border-line bg-panel/95 px-2 text-xs font-semibold text-fg-2 shadow-sm transition-colors",
                        "hover:bg-accent-soft hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                        "disabled:cursor-not-allowed disabled:opacity-40",
                        transformSpace === "local" &&
                          "border-accent/60 bg-accent text-on-accent hover:bg-accent/90 hover:text-on-accent",
                      )}
                      onClick={() =>
                        setTransformSpaceOverride((current) => {
                          const effective =
                            current ?? (transformMode === "rotate" ? "local" : "world");
                          return effective === "local" ? "world" : "local";
                        })
                      }
                    >
                      {transformSpace === "local" ? STUDIO_3D_ACTION_LABELS.objectAxis : STUDIO_3D_ACTION_LABELS.worldAxis}
                    </button>
                  </StudioToolHintTarget>
                  <StudioToolHintTarget hint={BG3D_VIEWPORT_HINTS.ground} disabled={Boolean(groundSelectionDisabledReason)} unavailableReason={groundSelectionDisabledReason ?? undefined} preferredSide="right">
                    <button type="button" aria-label={STUDIO_3D_ACTION_LABELS.groundToFloorShort} disabled={Boolean(groundSelectionDisabledReason)} className={cx(VIEWPORT_BTN, "disabled:cursor-not-allowed disabled:opacity-40")} onClick={groundSelectedEntity}>
                      <MoveDown size={16} aria-hidden />
                    </button>
                  </StudioToolHintTarget>
                  <button
                    type="button"
                    aria-expanded={extraCanvasToolsOpen}
                    aria-label={extraCanvasToolsOpen ? "보조 캔버스 도구 접기" : "보조 캔버스 도구 펼치기"}
                    data-testid="bg3d-viewport-more-tools-btn"
                    onClick={() => setExtraCanvasToolsOpen((prev: boolean) => !prev)}
                    className={cx(
                      "inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-panel/95 px-2 text-xs font-semibold text-fg-2 shadow-sm transition-colors hover:bg-accent-soft hover:text-accent",
                      extraCanvasToolsOpen && "border-accent bg-accent-soft text-accent",
                    )}
                  >
                    {extraCanvasToolsOpen ? "접기" : "더보기"}
                  </button>
                  <div className={extraCanvasToolsOpen ? "col-span-3 grid grid-cols-3 gap-1.5 sm:flex sm:flex-col" : "hidden"}>
                  <StudioToolHintTarget hint={quadViewHint} preferredSide="right">
                    <button type="button" aria-label={isQuadView ? "단일 뷰로 복귀" : "4분할 뷰 열기"} aria-pressed={isQuadView} disabled={physicsInteractionLocked || placementActive} className={cx(VIEWPORT_BTN, isQuadView && "bg-accent text-on-accent hover:bg-accent/90 hover:text-on-accent")} onClick={() => { if (measurementActiveRef.current) cancelMeasurement("4분할 뷰로 전환해 줄자 측정을 취소했어요."); setIsQuadView((prev: boolean) => !prev); }}>
                      <LayoutTemplate size={16} aria-hidden />
                    </button>
                  </StudioToolHintTarget>
                  <StudioToolHintTarget hint={BG3D_VIEWPORT_HINTS.undo} disabled={!canUndo} unavailableReason={!canUndo ? frozenStatus5Text("studio.frozenStatus5.bg3dViewport.undoUnavailable", "되돌릴 3D 장면 변경이 없어요.") : undefined} preferredSide="right">
                    <button type="button" aria-label="실행 취소" disabled={!canUndo || physicsInteractionLocked} className={cx(VIEWPORT_BTN, "disabled:cursor-not-allowed disabled:opacity-40")} onClick={doUndo}>
                      <Undo2 size={16} aria-hidden />
                    </button>
                  </StudioToolHintTarget>
                  <StudioToolHintTarget hint={BG3D_VIEWPORT_HINTS.redo} disabled={!canRedo} unavailableReason={!canRedo ? frozenStatus5Text("studio.frozenStatus5.bg3dViewport.redoUnavailable", "다시 적용할 3D 장면 변경이 없어요.") : undefined} preferredSide="right">
                    <button type="button" aria-label="다시 실행" disabled={!canRedo || physicsInteractionLocked} className={cx(VIEWPORT_BTN, "disabled:cursor-not-allowed disabled:opacity-40")} onClick={doRedo}>
                      <Redo2 size={16} aria-hidden />
                    </button>
                  </StudioToolHintTarget>
                  <StudioToolHintTarget hint={snapToggleHint} preferredSide="right">
                    <button type="button" aria-label={`${snapSettings.enabled ? "스냅 끄기" : "스냅 켜기"} · ${snapSettingsSummary}`} aria-pressed={snapSettings.enabled} className={cx(VIEWPORT_BTN, snapSettings.enabled && "border-accent/60 bg-accent text-on-accent hover:bg-accent/90 hover:text-on-accent")} onClick={() => setSnapSettings((prev) => normalizeStudioBg3dSnapSettings({ ...prev, enabled: !prev.enabled }))}>
                      <Magnet size={16} aria-hidden />
                    </button>
                  </StudioToolHintTarget>
                  <StudioToolHintTarget hint={{ id: "bg3d:object:placement-recipe", title: "배치 정리", description: "자동 맞춤 후 바닥에 붙여요. 다중 선택 지원.", preview: "object-ground" }} disabled={!canPlaceSelectedModelRecipe} preferredSide="right">
                    <button type="button" aria-label="배치 정리" disabled={!canPlaceSelectedModelRecipe} className={cx("inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-panel/95 px-1.5 text-xs font-semibold text-fg-2 shadow-sm transition-colors hover:bg-accent-soft hover:text-accent disabled:cursor-not-allowed disabled:opacity-40")} onClick={placeSelectedModelRecipe}>
                      배치 정리
                    </button>
                  </StudioToolHintTarget>
                  <StudioToolHintTarget hint={BG3D_VIEWPORT_HINTS.originGround} disabled={Boolean(centerGroundSelectionDisabledReason)} unavailableReason={centerGroundSelectionDisabledReason ?? undefined} preferredSide="right">
                    <button type="button" aria-label="원점 · 바닥 정렬" disabled={Boolean(centerGroundSelectionDisabledReason)} className={cx(VIEWPORT_BTN, "disabled:cursor-not-allowed disabled:opacity-40")} onClick={centerAndGroundSelectedEntity}>
                      <LocateFixed size={16} aria-hidden />
                    </button>
                  </StudioToolHintTarget>
                  <StudioToolHintTarget hint={surfaceSnapHint} disabled={Boolean(surfaceSnapDisabledReason) && !surfaceSnapArmed} unavailableReason={surfaceSnapArmed ? undefined : surfaceSnapDisabledReason ?? undefined} preferredSide="right">
                    <button type="button" aria-label={surfaceSnapArmed ? "표면 붙이기 취소" : "표면에 붙이기"} aria-pressed={surfaceSnapArmed} data-testid="bg3d-surface-snap-toggle" disabled={Boolean(surfaceSnapDisabledReason) && !surfaceSnapArmed} className={cx(VIEWPORT_BTN, "min-h-11 min-w-11 sm:size-11", "disabled:cursor-not-allowed disabled:opacity-40", surfaceSnapArmed && "border-accent/60 bg-accent text-on-accent hover:bg-accent/90 hover:text-on-accent")} onClick={toggleSurfaceSnap}>
                      <Crosshair size={17} aria-hidden />
                    </button>
                  </StudioToolHintTarget>
                  <StudioToolHintTarget hint={{ id: "bg3d:measure:tape", title: measurementActive ? "줄자 측정 취소" : "줄자 · 추론 가이드", description: measurementActive ? "현재 두 점 측정을 취소하고 카메라 조작으로 돌아가요." : "객체 표면이나 바닥의 두 점을 찍어 실제 거리와 축, 평행, 수직 추론을 확인해요.", preview: "object-snap", previewVariant: measurementActive ? "disable" : undefined, tip: "확정한 측정은 오른쪽 보기 탭에서 길이를 잠그거나 영구 가이드로 남길 수 있어요." }} disabled={Boolean(measurementDisabledReason) && !measurementActive} unavailableReason={measurementActive ? undefined : measurementDisabledReason ?? undefined} preferredSide="right">
                    <button type="button" aria-label={measurementActive ? "줄자 측정 취소" : "줄자 측정 시작"} aria-pressed={measurementActive} data-testid="bg3d-measurement-toggle" disabled={Boolean(measurementDisabledReason) && !measurementActive} className={cx(VIEWPORT_BTN, "min-h-11 min-w-11 sm:size-11", "disabled:cursor-not-allowed disabled:opacity-40", measurementActive && "border-accent/60 bg-accent text-on-accent hover:bg-accent/90 hover:text-on-accent")} onClick={toggleMeasurement}>
                      <Ruler size={17} aria-hidden />
                    </button>
                  </StudioToolHintTarget>
                  <StudioToolHintTarget hint={{ id: "bg3d:object:surface-snap-normal", title: "법선 정렬", description: "표면에 붙일 때 객체 위쪽을 법선 방향으로 맞춰요.", preview: "object-snap" }} preferredSide="right">
                    <button type="button" aria-label="법선 정렬" aria-pressed={surfaceSnapAlignNormal} data-testid="bg3d-surface-snap-align-normal" className={cx("inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-accent-soft hover:text-accent", surfaceSnapAlignNormal && "border-accent/60 bg-accent text-on-accent hover:bg-accent/90 hover:text-on-accent")} onClick={() => setSurfaceSnapAlignNormal((prev: boolean) => !prev)}>
                      법선 정렬
                    </button>
                  </StudioToolHintTarget>
                  <StudioToolHintTarget hint={BG3D_VIEWPORT_HINTS.focus} disabled={Boolean(focusSelectionDisabledReason)} unavailableReason={focusSelectionDisabledReason ?? undefined} preferredSide="right">
                    <button type="button" aria-label="선택 객체 화면 맞춤" disabled={Boolean(focusSelectionDisabledReason)} className={cx(VIEWPORT_BTN, "disabled:cursor-not-allowed disabled:opacity-40")} onClick={focusSelectedEntity}>
                      <ScanLine size={16} aria-hidden />
                    </button>
                  </StudioToolHintTarget>
                  </div>
                </div>

                <div
                  data-bg3d-viewport-control="true"
                  inert={placementActive || undefined}
                  className={cx(
                    "max-sm:hidden",
                    "absolute right-2 top-2 z-10 grid grid-cols-2 gap-1.5 sm:right-2.5 sm:top-2.5 sm:flex sm:flex-col",
                    immersiveSceneActive && "hidden",
                  )}
                >
                  <StudioToolHintTarget hint={BG3D_VIEWPORT_HINTS.zoomIn} preferredSide="left">
                    <button
                      type="button"
                      aria-label="확대"
                      className={VIEWPORT_BTN}
                      onClick={() => zoomCameraBy(0.82)}
                    >
                      <ZoomIn size={16} aria-hidden />
                    </button>
                  </StudioToolHintTarget>
                  <StudioToolHintTarget hint={BG3D_VIEWPORT_HINTS.zoomOut} preferredSide="left">
                    <button
                      type="button"
                      aria-label="축소"
                      className={VIEWPORT_BTN}
                      onClick={() => zoomCameraBy(1.22)}
                    >
                      <ZoomOut size={16} aria-hidden />
                    </button>
                  </StudioToolHintTarget>
                  <StudioToolHintTarget hint={BG3D_VIEWPORT_HINTS.resetView} preferredSide="left">
                    <button
                      type="button"
                      aria-label="시점 초기화"
                      className={VIEWPORT_BTN}
                      onClick={() => applyCameraPreset("default")}
                    >
                      <Maximize2 size={16} aria-hidden />
                    </button>
                  </StudioToolHintTarget>
                  <StudioToolHintTarget hint={lineArtPreviewHint} preferredSide="left">
                    <button
                      type="button"
                      aria-label={lineArtPreview ? STUDIO_3D_ACTION_LABELS.extractLineToneOff : STUDIO_3D_ACTION_LABELS.extractLineToneOn}
                      aria-pressed={lineArtPreview}
                      className={cx(VIEWPORT_BTN, lineArtPreview && "border-accent/60 bg-accent text-on-accent hover:bg-accent/90 hover:text-on-accent")}
                      onClick={() => setLineArtPreview((v: boolean) => !v)}
                    >
                      <Boxes size={16} aria-hidden />
                    </button>
                  </StudioToolHintTarget>
                  <div className={extraCanvasToolsOpen ? "col-span-2 flex flex-col gap-1.5" : "hidden"}>
                  <StudioToolHintTarget hint={{ id: "bg3d:viewport:composition-guide", title: "구도 가이드", description: "웹툰 컷 프레임, 3분할 황금비율 격자, 황금나선, 소점 중심선 가이드를 순환 전환해요.", preview: "camera-orbit" }} preferredSide="left">
                    <button type="button" aria-label={`구도 가이드 전환 · 현재 ${guide.label}`} aria-pressed={compositionGuideMode !== "none"} data-testid="bg3d-composition-guide-toggle" className={cx(VIEWPORT_BTN, compositionGuideMode !== "none" && "border-accent/60 bg-accent text-on-accent hover:bg-accent/90 hover:text-on-accent")} onClick={cycleCompositionGuide}>
                      <Aperture size={16} aria-hidden />
                    </button>
                  </StudioToolHintTarget>
                  <StudioToolHintTarget hint={proSuiteHint} preferredSide="left">
                    <button type="button" aria-label="웹툰 프로 툴 열기" data-testid="bg3d-prosuite-quick-open" className={cx(VIEWPORT_BTN, activePanelTab === "view" && viewEditorSection === "prosuite" && "border-accent/60 bg-accent text-on-accent hover:bg-accent/90 hover:text-on-accent")} onClick={() => { handlePanelTabChange("view"); setViewEditorSection("prosuite"); onOpenProSuite?.(); }}>
                      <SlidersVertical size={16} aria-hidden />
                    </button>
                  </StudioToolHintTarget>
                  </div>
                </div>

                <StudioBg3dPhysicsTransport
                  currentActionRef={physicsTransportActionRef}
                  phase={physicsPhase}
                  progress={physicsProgress}
                  currentSeconds={physicsCurrentSeconds}
                  durationSeconds={physicsSessionRef.current?.timeline.durationSeconds ?? physicsDurationSeconds}
                  onPause={pausePhysicsPreview}
                  onResume={resumePhysicsPreview}
                  onReset={() => resetPhysicsPreview()}
                  onBake={bakePhysicsPreview}
                />
                <output
                  aria-live="polite"
                  aria-atomic="true"
                  data-testid="bg3d-physics-status"
                  data-state={physicsPhase}
                  data-preview-revision={physicsPreviewRevision}
                  data-dynamic-count={physicsSessionRef.current?.timeline.nodeIds.length ?? 0}
                  data-sample-count={latestPhysicsSamplesRef.current.length}
                  data-preview-node-id={latestPhysicsSamplesRef.current[0]?.nodeId ?? ""}
                  data-preview-y={latestPhysicsSamplesRef.current[0]?.position[1] ?? ""}
                  className="sr-only"
                >
                  {describeStudioBg3dPhysicsStatus(physicsPhase, physicsError)}
                </output>
              </div>
            </div>
            {!preview.active && !immersiveSceneActive && !placementActive ? (
              <StudioBg3dMobileViewportToolbar
                transformMode={transformMode} transformSpace={transformSpace}
                lineArtPreview={Boolean(lineArtPreview)}
                snapEnabled={Boolean(snapSettings.enabled)}
                compositionGuideActive={compositionGuideMode !== "none"}
                isQuadView={Boolean(effectiveIsQuadView)}
                {...createStudioBg3dMobileViewportControls({ canUndo, canRedo, doUndo, doRedo, physicsInteractionLocked, placementActive, isCapturing, isRestoringScene, isBatchRenderingShots, objectClipboard: h.objectClipboard })}
                groundDisabledReason={groundSelectionDisabledReason ?? null}
                focusDisabledReason={focusSelectionDisabledReason ?? null}
                onSelectTransformMode={setTransformMode}
                onToggleTransformSpace={() =>
                  setTransformSpaceOverride((current) => {
                    const effective = current ?? (transformMode === "rotate" ? "local" : "world");
                    return effective === "local" ? "world" : "local";
                  })
                }
                onResetCamera={() => applyCameraPreset("default")}
                onToggleLineArtPreview={() => setLineArtPreview((v: boolean) => !v)}
                onGroundSelected={groundSelectedEntity}
                onFocusSelected={focusSelectedEntity}
                onToggleSnap={() => setSnapSettings((s) => ({ ...s, enabled: !s.enabled }))}
                onCycleCompositionGuide={cycleCompositionGuide}
                onToggleQuadView={() => setIsQuadView((v: boolean) => !v)}
              />
            ) : null}
            <div data-bg3d-viewport-notices="true" className="mx-auto flex w-full max-w-[min(92vw,960px)] shrink-0 flex-col gap-2 px-2 pb-2 sm:px-5 sm:pb-5">
                {h.cameraNavigation ? <StudioBg3dCameraNavigationPanel navigation={h.cameraNavigation} dollyZoom={h.dollyZoom} /> : null}
                {h.smartPlacement ? <StudioBg3dSmartPlacementButton active={placementActive} disabledReason={h.smartPlacementDisabledReason} viewportRef={viewportHostRef} begin={h.beginSelectedSmartPlacement} /> : null}
                {sharedCharacters.length > 0 && !isCapturing && !immersiveSceneActive ? (
                  <div className="[&>div]:static [&>div]:max-w-none">
                    <StudioBg3dSharedCharacterStatusOverlay
                      totalCount={sharedCharacters.length}
                      readyCount={sharedCharacterReadyCount}
                      unavailableCount={sharedCharacterUnavailableCount}
                      previewOmissionCount={sharedCharacterPreviewOmissionCount}
                      capacityOmissionCount={sharedSceneSession?.omittedCharacterCount ?? 0}
                      includeInCapture={includeSharedCharactersInCapture}
                      relationshipLabel={sharedCharacterRelationshipLabel}
                      stageResolution={sharedStageResolution}
                    />
                  </div>
                ) : null}

                {sharedCharacters.length === 0
                && sharedStageResolution
                && sharedStageResolution.phase !== "unlinked"
                && !isCapturing
                && !immersiveSceneActive ? (
                  <div
                    role={sharedStageResolution.phase === "ready" ? "status" : "alert"}
                    data-testid="studio-bg3d-shared-stage-status"
                    className="rounded-lg border border-line bg-panel/95 px-2.5 py-2 text-xs font-semibold leading-relaxed text-fg-2 shadow-sm"
                  >
                    {sharedStageResolution.message}
                  </div>
                ) : null}

                {surfaceSnapStatus && !immersiveSceneActive && !(placementActive && surfaceSnapStatus.tone === "info") ? (
                  <div
                    role="status"
                    aria-live="polite"
                    data-testid="bg3d-surface-snap-status"
                    data-tone={surfaceSnapStatus.tone}
                    className={cx(
                      "rounded-xl border px-3 py-2 text-center text-xs font-semibold leading-relaxed shadow-sm",
                      surfaceSnapStatus.tone === "error"
                        ? "border-bad/50 bg-panel/95 text-bad"
                        : surfaceSnapStatus.tone === "success"
                          ? "border-good/50 bg-panel/95 text-good"
                          : "border-accent/50 bg-panel/95 text-accent",
                    )}
                  >
                    {surfaceSnapStatus.message}
                  </div>
                ) : null}

                {!immersiveSceneActive
                && (measurementActive || measurementStartWorld || measurementDraft) ? (
                  <output
                    aria-live="polite"
                    aria-atomic="true"
                    data-testid="bg3d-measurement-status"
                    className="rounded-xl border border-accent/50 bg-panel/95 px-3 py-2 text-center text-xs font-semibold leading-relaxed text-accent shadow-sm"
                  >
                    {measurementStatus}
                  </output>
                ) : null}

                {/* 추론 HUD: 현재 추론·잠금 배지·방향키 잠금 버튼·길이 직접 입력·키보드 점 고르기.
                    live region은 항상 마운트되어 잠금·취소·오류 안내를 스크린리더가 읽는다. */}
                {!immersiveSceneActive && h.inferenceService ? (
                  <StudioBg3dInferenceHud
                    service={h.inferenceService}
                    onPickPoint={(point) => h.pickInferencePoint?.(point)}
                  />
                ) : null}

                {!simplified && !immersiveSceneActive && !sceneIsEmpty && !placementActive ? (
                  <div className="flex flex-col items-center gap-1.5 sm:flex-row sm:justify-between">
                    <div className="pointer-events-auto">
                      <Suspense
                        fallback={
                          <div role="status" aria-label={frozenStatus5Text("studio.frozenStatus5.bg3dViewport.turntableLoading", "턴테이블 컨트롤을 불러오는 중이에요.")}
                            className="h-14 w-60 rounded-lg border border-line bg-card/60" />
                        }
                      >
                        <StudioBg3dTurntableController
                          isRotating={turntableRunning}
                          speedRpm={turntableSpeedRpm}
                          onToggleRotation={setTurntableRunning}
                          onSpeedChange={setTurntableSpeedRpm}
                          disabled={turntablePaused}
                        />
                      </Suspense>
                    </div>
                    {!viewportHinted ? (
                      <span className="rounded-lg border border-line bg-panel/95 px-3 py-1 text-center text-xs font-medium text-fg-3 shadow-sm">
                        끌어서 회전하고 오른쪽 버튼으로 끌어 이동해요. 휠이나 핀치로 확대하고, 도형을 누르면 선택돼요.
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {sceneIsEmpty && !placementActive ? (
                  <div
                    data-testid="studio-bg3d-empty-scene-guide"
                    className="flex justify-center"
                  >
                    {/* 컨트롤 패널은 lg 미만에서 뷰포트 "아래"에 쌓인다(lg:border-l). 방향을
                        말하면 휴대폰과 태블릿에서 틀린 안내가 되므로 탭 이름만 부른다. */}
                    <span className="rounded-lg border border-line bg-panel/95 px-3 py-1 text-center text-xs font-semibold text-fg-2 shadow-sm sm:hidden">
                      템플릿, 도형, 소재 탭에서 장면을 채워 보세요
                    </span>
                    <div className="hidden max-w-[18rem] rounded-xl border border-line bg-panel/95 px-4 py-4 text-center shadow-sm sm:block">
                      <div className="mx-auto grid size-12 place-items-center rounded-xl border border-accent/35 bg-accent-soft text-accent">
                        <Boxes size={22} aria-hidden />
                      </div>
                      <p className="mt-3 text-sm font-bold leading-relaxed text-fg">
                        &ldquo;템플릿&rdquo; 탭에서 완성된 공간을 통째로,
                        &ldquo;도형&rdquo; 탭에서 상자나 원기둥, 평면을 하나씩,
                        &ldquo;소재&rdquo; 탭에서 캐릭터와 소품을 놓아 장면을 잡아 보세요.
                      </p>
                    </div>
                  </div>
                ) : null}
            </div>
          </section>

  );
}
