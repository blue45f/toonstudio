"use no memo";
import { createRef } from "react";
import { excludeStudioBg3dBatch } from "./studio-bg3d-three-instancing";
import { stageActorArtworkViews } from "./studio-stage-actor-artwork";
import { stageConeStandWorldMatrix } from "./studio-stage-cone-stand";
import type { Group } from "three";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { gizmoDragSpaceIds, sceneObjectPreviewRestoreRef } from "./studio-bg3d-scene-object-preview";
import { StudioBg3dObjectClipboardPreview } from "./StudioBg3dObjectClipboardPreview";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import { StudioStageAlleyView } from "./StudioStageAlleyView";
import { findStageAlley } from "./studio-stage-location-light";
import { StudioStageModelContacts } from "./StudioStageModelContacts";
import { StudioBg3dStageOrigin, StudioBg3dStagePlane } from "./StudioBg3dStageSurfaces";
import { StudioStageSurroundings } from "./StudioStageSurroundings";
import { studioStageMountainScale } from "./studio-stage-surroundings";
import { getStudioBg3dBundledAssetKind, getStudioBg3dEnvironmentAssetByHash } from "./studio-bg3d-environment-catalog";
import { isStudioStageSky, studioStageFloor } from "./studio-stage-sky";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import { StudioBg3dSetSelection } from "./StudioBg3dSetSelection";
import { isWholeStudioBg3dSet } from "./studio-bg3d-set-selection";
import { StudioBg3dSmartPlacementPreview } from "./StudioBg3dSmartPlacementPreview";
import {
  resolveStudioBg3dMinimumOrbitDistance,
} from "./studio-bg3d-camera-application";
import { createStudioBg3dCameraMountUpdater } from "./studio-bg3d-camera-mount";
import { CaptureBridge } from "./StudioBg3dCaptureBridge";
import { StudioBg3dInferenceController } from "./StudioBg3dInferenceController";
import { StudioBg3dInferenceOverlay } from "./StudioBg3dInferenceOverlay";
import { StudioBg3dBackplate } from "./StudioBg3dBackplate";
import { StudioBg3dLocalLights } from "./StudioBg3dLocalLights";
import { StudioBg3dOutputScope } from "./StudioBg3dOutputScope";
import { StudioBg3dSectionPlanes } from "./StudioBg3dSectionPlanes";
import { StudioBg3dSectionPointer } from "./StudioBg3dSectionPointer";
import { StudioBg3dDollyZoomPointer } from "./StudioBg3dDollyZoomPointer";
import { StudioBg3dSectionGizmo } from "./StudioBg3dSectionGizmo";
import { StudioBg3dRenderEffects } from "./StudioBg3dRenderEffects";
import { StudioBg3dSceneEnvironment } from "./StudioBg3dSceneEnvironment";
import { createStudioBg3dCaptureEnvironmentIntent } from "./studio-bg3d-capture-environment-intent";
import {
  resolveStudioBg3dEnvironmentSettings,
} from "./studio-bg3d-hdri-environment";
import { StudioBg3dTrackCamera } from "./StudioBg3dTrackCamera";
import { hasStudioBg3dEntityTransformChanged } from "./studio-bg3d-multi-transform";
import { markStudioBg3dShadowMapDirty } from "./studio-bg3d-shadow-dirty";
import { StudioBg3dAttachedTransformControls } from "./StudioBg3dAttachedTransformControls";
import { StudioBg3dSharedCharacterGizmoBridge } from "./StudioBg3dSharedCharacterGizmoBridge";
import { canUseStudioBg3dOrbit } from "./useStudioBg3dCameraFrameLock";
import { StudioBg3dWallCutawayController } from "./StudioBg3dWallCutawayController";
import { DEFAULT_BG3D_WALL_CUTAWAY_CONFIG } from "./studio-bg3d-wall-cutaway-runtime";
import {
  publishLocalStudioBg3dSelectedSceneObjectGizmoPoses,
  StudioBg3dGizmoDragCleanup,
  StudioBg3dSceneObjectLiveGizmoBridge,
} from "./useStudioBg3dLiveSceneObjectGizmoSync";

const ignoreSelection = () => undefined;
const EMPTY_DRAGGING_ENTITY_IDS: ReadonlySet<string> = new Set();
const draggingEntityIdsRefByObjects = new WeakMap<object, { current: ReadonlySet<string> }>();
function getDraggingEntityIdsRef(objectsRef: object): { current: ReadonlySet<string> } {
  let ref = draggingEntityIdsRefByObjects.get(objectsRef);
  if (!ref) {
    ref = { current: EMPTY_DRAGGING_ENTITY_IDS };
    draggingEntityIdsRefByObjects.set(objectsRef, ref);
  }
  return ref;
}
export function bindStudioBg3dEditorSceneGraph(h: StudioBg3dEditorHostBag) {
  const {
    OrbitControls, PerspectiveCamera, Fragment, getSkyPreset,
    registerStudioBg3dCaptureExcludedObject, createStudioBg3dHistorySnapshot,
    STUDIO_BG3D_PHYSICS_PROJECTION_ROOT_USER_DATA_KEY, EMPTY_THREE_ANIMATION_CLIPS,
    StudioBg3dDirectionalShadowLight, StudioBg3dMeasurementViewport, StudioBg3dSceneFog,
    BgCustomModelInstanceBatch, BgCustomModelMesh, BgGroundHelper, BgPlacementPreview, BgPrimitiveMesh,
    BgScaleGuide, SkyClearColorController, StudioBg3dThreeRenderSettingsController,
    StudioBg3dSharedCharacterSceneContent, primitiveGeometryPool, updateSharedCharacterStatusWithCaptureFence,
    primitives, selectedIds, setSelectedIds, transformMode, lineArtPreview, setIsTransforming,
    isCapturing, setError, setActivePanelTab, scaleGuideVisible, measurementActive, snapSettings,
    surfaceSnapArmed, customModels, placementSession, setExcludedBatchKeys, sceneBaseDocument, skyPresetId,
    transparentInsert, viewportBoxSize, primitiveObjectsRef, dragInitialSelectedTransformsRef,
    dragInitialFirstTransformRef, modelRootCacheRef, physicsRuntimeSourceRef, deviceQuality,
    physicsInteractionLocked, commitImmediateHistoryTransition, applyMultiSelectDelta,
    registerModelAnimationTime, registerModelRigBake, finishModelAnimation, registerPrimitiveRef,
    cameraLensInteractionLocked, firstSelectedId, selectedIsLocked, sceneHierarchy, effectivelyVisibleLayerIds,
    updateMeasurementPreview, pickMeasurementPoint, handleMeasurementSurfacePreview, handleSurfaceSnapPick,
    immersiveSceneActive, effectiveIsQuadView, mainViewTrackRef, isMainOrtho, renderedSkyPresetId,
    selectSceneEntity, updateModelCloneStatuses, primitiveById, customModelById, batchedNodeIds, shadowMapSize,
    keyShadowFit, fillShadowFit, mainCameraNearClip, commitSharedCharacterTransform,
    effectiveSelectedSharedCharacter, effectiveSelectedSharedCharacterElementId,
    includeSharedCharactersInCapture, setSelectedSharedCharacterElementId, sharedCharacterGroundings,
    sharedCharacterStatuses, sharedCharacters, updateSharedCharacterGrounding, placementActive,
    renderedPanoramaRotation, renderedBackgroundSettings, sharedCharacterGroundSurfaceRevision,
    staticModelBatches, mainCameraFarClip, mainCameraMaxOrbitDistance, captureBackgroundSnapshot,
    immersiveStagePlan, measurementDocument, measurementDraft, measurementStartWorld, placementPreviewAsset,
    transformSpace,
  } = readStudioBg3dEditorBindings(R, h);
  const editingPlacement = !h.hidePlacementTools || placementActive;
  // 자세를 볼 때도 다른 물체를 눌러 편집할 수 있도록 선택과 조작기 표시를 분리한다.
  const showTransform = editingPlacement && !h.actorDetailPreview;
  const outlineSet = editingPlacement && !isCapturing && !immersiveSceneActive && !physicsInteractionLocked && !lineArtPreview
    && isWholeStudioBg3dSet(selectedIds, primitives);
  const selectForEditing = editingPlacement ? selectSceneEntity : ignoreSelection;
  const draggingEntityIdsRef = getDraggingEntityIdsRef(primitiveObjectsRef);
  const cancelAndRestoreSelectedRef = sceneObjectPreviewRestoreRef(primitiveObjectsRef);
  const findParent = (id: string) => primitiveById.get(id) ?? customModelById.get(id);
  const { heldProps, heldIds } = stageActorArtworkViews(h);
  const renderSceneEntity = (id: string): React.ReactNode => {
    if (batchedNodeIds.has(id)) return null;
    const children = (sceneHierarchy.childrenByParent.get(id) ?? []).map(renderSceneEntity);
    const primitive = primitiveById.get(id);
    if (primitive) {
      return (
        <BgPrimitiveMesh
          key={id}
          prim={primitive}
          geometryPool={primitiveGeometryPool}
          lineArt={lineArtPreview}
          showEdges={editingPlacement && !isCapturing && !outlineSet}
          selected={editingPlacement && selectedIds.has(id)}
          onSelect={selectForEditing}
          onSurfacePick={handleSurfaceSnapPick}
          onSurfacePreview={
            measurementActive ? handleMeasurementSurfacePreview : undefined
          }
          onPaintPointer={
            // 1단계(도형 표면 그리기) 호스트 핸들러가 있을 때만 연결한다 — 없으면 기존 동선 그대로.
            typeof h.handlePrimitiveTexturePaintPointer === "function"
              ? h.handlePrimitiveTexturePaintPointer
              : undefined
          }
          registerRef={registerPrimitiveRef}
        >
          {children}
        </BgPrimitiveMesh>
      );
    }
    const instance = customModelById.get(id);
    if (!instance) return null;
    const entry = R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, instance.modelId, h.engineRuntime?.plan?.backend);
    return (
      <BgCustomModelMesh
        key={id}
        instance={heldIds.has(id) ? { ...instance, visible: false } : instance}
        cachedRoot={entry?.root}
        contentHash={entry?.record.contentHash}
        coneStandWorld={instance.parentId ? stageConeStandWorldMatrix(entry?.record.contentHash, instance, findParent) : null}
        materialRendering={h.materialEditor?.rendering}
        animations={entry?.animations ?? EMPTY_THREE_ANIMATION_CLIPS}
        selected={editingPlacement && selectedIds.has(id)}
        hideSelectionOutline={Boolean(h.actorDetailPreview)}
        ignorePointer={heldIds.has(id) || Boolean(!effectiveIsQuadView && instance.handGrip && h.actorDetailPreview?.portrait?.propIds.includes(id))}
        capturing={isCapturing}
        lineArt={lineArtPreview}
        targetFps={deviceQuality.targetFps}
        lodBias={deviceQuality.lodBias}
        onSelect={selectForEditing}
        onSurfacePick={(entityId, event) => h.materialEditor?.pickSurface(entityId, event) || handleSurfaceSnapPick(entityId, event)}
        onComponentInteract={(entityId, object) => {
          if (!editingPlacement) return false;
          const handled = Boolean(h.skpInteractions?.pick(entityId, object));
          if (handled) selectSceneEntity(entityId, false);
          return handled;
        }}
        onSurfacePreview={
          measurementActive ? handleMeasurementSurfacePreview : undefined
        }
        onPaintPointer={
          // 2단계(GLB 텍스처 페인트) 호스트 핸들러가 있을 때만 연결한다 — 없으면 기존 동선 그대로.
          typeof h.handleModelTexturePaintPointer === "function"
            ? h.handleModelTexturePaintPointer
            : undefined
        }
        registerRef={registerPrimitiveRef}
        registerAnimationTime={registerModelAnimationTime}
        registerRigBake={registerModelRigBake}
        onAnimationComplete={finishModelAnimation}
        onCloneStatus={updateModelCloneStatuses}
        missingTextureState={h.missingTextures?.overridesByInstanceId?.get?.(instance.id)}
      >
        {children}
      </BgCustomModelMesh>
    );
  };
  const renderedEnvironmentSettings = resolveStudioBg3dEnvironmentSettings(sceneBaseDocument.lighting);
  const renderedTransparentBackground =
    renderedBackgroundSettings.mode === "transparent"
    || (captureBackgroundSnapshot ? captureBackgroundSnapshot.transparent : transparentInsert);
  const clearViewportTransparent =
    immersiveStagePlan?.mode === "immersive-ar" || renderedTransparentBackground;
  const hideScenery = clearViewportTransparent || lineArtPreview
    || (renderedEnvironmentSettings.source === "hdri" && renderedEnvironmentSettings.useAsBackground);
  const stageFloor = studioStageFloor(renderedBackgroundSettings, renderedSkyPresetId, hideScenery);
  const alley = !hideScenery && !sceneBaseDocument.output.objectScope && renderedBackgroundSettings.stageScenery === "street"
    ? findStageAlley(h, renderedBackgroundSettings) : undefined;
  const showContacts = !lineArtPreview && immersiveStagePlan?.mode !== "immersive-ar"
    && !sceneBaseDocument.output.objectScope && sceneBaseDocument.render.shadows && sceneBaseDocument.lighting.key.castsShadow;
  const selectedCharacterGroup = createRef<Group>();
  const sharedCharacterSceneContent = (
    <StudioBg3dSharedCharacterSceneContent
      key={h.castLeadGeneration}
      characters={sharedCharacters}
      heldProps={heldProps}
      capturing={isCapturing}
      includeInCapture={includeSharedCharactersInCapture}
      contactShadows={!showContacts ? "off" : stageFloor ? "all" : "background"}
      groundingResults={sharedCharacterGroundings}
      surfaceRevision={sharedCharacterGroundSurfaceRevision}
      selectedElementId={showTransform ? effectiveSelectedSharedCharacterElementId : null}
      selectedGroupRef={selectedCharacterGroup}
      painting={Boolean(h.handlePrimitiveTexturePaintPointer || h.handleModelTexturePaintPointer)}
      onSelect={(elementId: string) => {
        if (!editingPlacement) return;
        setSelectedSharedCharacterElementId(elementId);
        setSelectedIds(new Set());
        setActivePanelTab("layers");
      }}
      onStatus={updateSharedCharacterStatusWithCaptureFence}
      onGrounding={updateSharedCharacterGrounding}
    />
  );
  const renderedBackgroundColor = renderedBackgroundSettings.mode === "color" ? renderedBackgroundSettings.color : undefined;
  // 품질 프로파일 판정과 같은 기준: 모바일 프로파일이면 1k, 아니면 2k HDRI를 씁니다.
  const hdriFileTier = deviceQuality.profile === "mobile" ? "1k" : "2k";
  const scenery = renderedBackgroundSettings.stageScenery;
  let backdropScale = 1;
  if (stageFloor && scenery === "mountains" && !sceneBaseDocument.output.objectScope) {
    for (const model of customModels) {
      if (model.visible === false || h.effectivelyVisibleLayerIds?.has(model.id) === false) continue;
      const hash = h.attachmentByStorageModelIdRef.current.get(model.modelId)?.hash;
      const asset = hash && getStudioBg3dEnvironmentAssetByHash(hash);
      if (!asset || getStudioBg3dBundledAssetKind(asset.id) !== "environment") continue;
      const cached = R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, model.modelId, h.engineRuntime?.plan?.backend);
      if (!cached) continue;
      backdropScale = Math.max(backdropScale,
        studioStageMountainScale(asset.bounds, model, cached.normalizationScale ?? cached.root.scale.x));
    }
  }
  const sceneContent = (
    <Fragment>
      {h.objectClipboard?.preview ? <StudioBg3dObjectClipboardPreview key={h.objectClipboard.preview.id} preview={h.objectClipboard.preview} geometryPool={primitiveGeometryPool} /> : null}
      <StudioBg3dThreeRenderSettingsController render={sceneBaseDocument.render} />
      <SkyClearColorController
        clearColor={clearViewportTransparent
          ? "#000000"
          : renderedBackgroundColor ?? getSkyPreset(renderedSkyPresetId).clearColor}
        alpha={renderedTransparentBackground ? 0 : (immersiveStagePlan?.mode === "immersive-ar" ? 0 : 1)}
      />
      <StudioBg3dSceneEnvironment intent={createStudioBg3dCaptureEnvironmentIntent({ settings: renderedEnvironmentSettings,
        fileTier: hdriFileTier, skyPresetId: renderedSkyPresetId, panoramaRotationDegrees: renderedPanoramaRotation,
        immersiveAr: immersiveStagePlan?.mode === "immersive-ar", ...(renderedTransparentBackground ? { transparentBackground: true } : {}),
        backplate: renderedBackgroundSettings.backplate, backplateColor: renderedBackgroundSettings.color,
        localLights: sceneBaseDocument.lighting.localLights, renderEffects: sceneBaseDocument.render.effects,
        objectScope: sceneBaseDocument.output.objectScope, sectionPlanes: sceneBaseDocument.render.sectionPlanes,
        ...(renderedBackgroundColor !== undefined ? { backgroundColor: renderedBackgroundColor } : {}),
      })}>
        {immersiveStagePlan?.mode !== "immersive-ar" && <StudioBg3dSceneFog background={renderedBackgroundSettings} />}
        <StudioBg3dBackplate settings={renderedBackgroundSettings.backplate} color={renderedBackgroundSettings.color} onError={setError} />
        <StudioBg3dOutputScope settings={sceneBaseDocument.output.objectScope} />
        <StudioBg3dLocalLights lights={sceneBaseDocument.lighting.localLights} shadows={deviceQuality.shadows && sceneBaseDocument.render.shadows} shadowMapSize={deviceQuality.shadowMapSize} onError={setError} />
        <StudioBg3dRenderEffects settings={sceneBaseDocument.render.effects} onError={setError} />
        <StudioBg3dSectionPlanes planes={h.sectionAuthoring.previewPlanes ?? sceneBaseDocument.render.sectionPlanes} transient={h.sectionAuthoring.ports.editor?.dragging} points={h.sectionAuthoring.points} onStatus={h.sectionAuthoring.onStatus} />
      </StudioBg3dSceneEnvironment>
      <ambientLight
        color={sceneBaseDocument.lighting.ambientColor}
        intensity={sceneBaseDocument.lighting.ambientIntensity}
      />
      <StudioBg3dDirectionalShadowLight
        fit={keyShadowFit}
        castShadow={
          immersiveStagePlan?.mode !== "immersive-ar"
          && deviceQuality.shadows
          && sceneBaseDocument.lighting.key.castsShadow
        }
        color={sceneBaseDocument.lighting.key.color}
        intensity={sceneBaseDocument.lighting.key.intensity}
        radius={1.5}
        slot="key"
        liveSyncEnabled={!isCapturing && !immersiveSceneActive}
      />
      <StudioBg3dDirectionalShadowLight
        fit={fillShadowFit}
        castShadow={false}
        color={sceneBaseDocument.lighting.fill.color}
        intensity={sceneBaseDocument.lighting.fill.intensity}
        radius={1.25}
        slot="fill"
        liveSyncEnabled={!isCapturing && !immersiveSceneActive}
      />
      {alley && <StudioStageAlleyView anchorId={alley} objects={primitiveObjectsRef} />}
      {stageFloor && scenery && scenery !== "plain" && !sceneBaseDocument.output.objectScope && isStudioStageSky(renderedSkyPresetId) ? (
        <StudioStageSurroundings backdropScale={backdropScale} kind={scenery} sky={renderedSkyPresetId} floor={stageFloor} rotation={renderedPanoramaRotation} />
      ) : stageFloor ? (
        <StudioBg3dStagePlane color={stageFloor} />
      ) : <BgGroundHelper visible={!immersiveSceneActive && !lineArtPreview && !isCapturing} />}
      {!immersiveSceneActive && !effectiveIsQuadView && h.dollyZoom ? <StudioBg3dDollyZoomPointer dollyZoom={h.dollyZoom} objectsRef={primitiveObjectsRef} viewportRef={mainViewTrackRef} planes={sceneBaseDocument.render.sectionPlanes ?? []} /> : null}
      {!immersiveSceneActive ? <StudioBg3dSectionPointer active={Boolean(h.sectionAuthoring.ports.pick) && !effectiveIsQuadView} floor={h.sectionAuthoring.ports.pick?.mode === "three-points"} objectsRef={primitiveObjectsRef} viewportRef={mainViewTrackRef} planes={sceneBaseDocument.render.sectionPlanes ?? []} onPoint={h.sectionAuthoring.onPoint} onCancel={h.sectionAuthoring.cancelPick} /> : null}
      {h.sectionAuthoring.active && !h.sectionAuthoring.ports.pick && h.sectionAuthoring.selectedPlane && !isCapturing && !immersiveSceneActive && !effectiveIsQuadView ? (
        <StudioBg3dSectionGizmo plane={h.sectionAuthoring.selectedPlane} mode={h.sectionAuthoring.ports.editor?.mode ?? "translate"} transform={h.sectionAuthoring.transform} orbitRef={h.mainOrbitControlsRef}
          restoreOrbitAllowed={() => !h.cameraLensInteractionLocked() && canUseStudioBg3dOrbit(h, false)} />
      ) : null}
      {!immersiveSceneActive ? (
        <StudioBg3dWallCutawayController
          attachments={h.attachmentByStorageModelIdRef.current}
          readyCloneIds={h.readyCloneIds}
          models={customModels}
          cutawayConfig={h.wallCutawayConfig ?? DEFAULT_BG3D_WALL_CUTAWAY_CONFIG}
          target={sceneBaseDocument.camera.target}
        />
      ) : null}
      <BgScaleGuide visible={!immersiveSceneActive && scaleGuideVisible && !isCapturing} />
      {!immersiveSceneActive ? (
        <StudioBg3dMeasurementViewport
          active={measurementActive && !effectiveIsQuadView}
          capturing={isCapturing}
          document={measurementDocument}
          draftMeasurement={measurementDraft}
          startWorld={measurementStartWorld}
          onPointPick={pickMeasurementPoint}
          onPointPreview={updateMeasurementPreview}
        />
      ) : null}
      {!immersiveSceneActive && h.inferenceService ? (
        <Fragment>
          {/* View 포털 안에서 실제 렌더 카메라로 포인터를 레이로 바꾼다. 사면 뷰는 카메라가 여럿이라 알리지 않는다. */}
          <StudioBg3dInferenceController
            service={h.inferenceService}
            active={Boolean(h.inferencePointerToolActive) && !effectiveIsQuadView}
            objectsRef={primitiveObjectsRef}
            {...(effectiveIsQuadView ? {} : { onCameraChange: h.handleInferenceCameraChange })}
          />
          <StudioBg3dInferenceOverlay service={h.inferenceService} capturing={isCapturing} />
        </Fragment>
      ) : null}
      {!immersiveSceneActive && placementSession.phase === "preview" && placementPreviewAsset ? (
        <BgPlacementPreview asset={placementPreviewAsset} preview={placementSession} />
      ) : null}
      {!immersiveSceneActive && h.selectedSmartPlacementPreview ? <StudioBg3dSmartPlacementPreview preview={h.selectedSmartPlacementPreview} /> : null}
      {staticModelBatches.map((batch) => (
        <BgCustomModelInstanceBatch
          key={`${batch.modelId}:${batch.key}`}
          batchKey={batch.key}
          sourceRoot={batch.sourceRoot}
          attachmentHash={h.materialEditor?.rendering.attachmentHashes.get(batch.modelId)}
          instances={batch.instances}
          framingObjectsRef={primitiveObjectsRef}
          onSelect={selectForEditing}
          onSurfacePick={handleSurfaceSnapPick}
          onSurfacePreview={
            measurementActive ? handleMeasurementSurfacePreview : undefined
          }
          onCloneStatus={updateModelCloneStatuses}
          onUnavailable={problem => {
            setExcludedBatchKeys(current => excludeStudioBg3dBatch(current, batch.sourceRoot, problem));
          }}
        />
      ))}
      {sceneHierarchy.roots.map(renderSceneEntity)}
      {outlineSet && <StudioBg3dSetSelection primitives={primitives} objects={primitiveObjectsRef}
        pool={primitiveGeometryPool} moving={h.isTransforming} />}
      {showContacts && customModels.length > 0 && (
        <StudioStageModelContacts models={heldIds.size ? customModels.filter(model => !heldIds.has(model.id)) : customModels} objects={primitiveObjectsRef} stagePlane={stageFloor !== null}
          attachments={h.attachmentByStorageModelIdRef} visibleIds={effectivelyVisibleLayerIds}
          classes={h.genericModelClassifications} softOnly={!deviceQuality.shadows || deviceQuality.profile === "mobile"} />
      )}
      {showTransform && !immersiveSceneActive &&
      !isCapturing &&
      !physicsInteractionLocked &&
      !surfaceSnapArmed &&
      !measurementActive &&
      !placementActive &&
              !h.sectionAuthoring.active && !h.dollyZoom?.active &&
      firstSelectedId &&
      !selectedIsLocked &&
      effectivelyVisibleLayerIds.has(firstSelectedId) &&
      primitiveObjectsRef.current.get(firstSelectedId) ? (
        <group ref={registerStudioBg3dCaptureExcludedObject}>
          {(() => {
            const targetObject = primitiveObjectsRef.current.get(firstSelectedId);
            if (!targetObject) return null;
            const dragSelection = () => gizmoDragSpaceIds(firstSelectedId, selectedIds, sceneHierarchy.parentById);
            const gizmoAxes = R.resolveStudioBg3dGizmoAxes(snapSettings);
            const translationSnap =
              snapSettings.enabled && snapSettings.translateAxes !== "none" && snapSettings.translateStep > 0
                ? snapSettings.translateStep
                : null;
            const rotationSnap =
              snapSettings.enabled && snapSettings.rotateStepDegrees > 0
                ? (snapSettings.rotateStepDegrees * Math.PI) / 180
                : null;
            return (
              <Fragment>
                <StudioBg3dGizmoDragCleanup draggingEntityIdsRef={draggingEntityIdsRef} />
                <StudioBg3dAttachedTransformControls
                  object={targetObject}
                  mode={transformMode}
                  space={transformSpace}
                  showX={gizmoAxes.showX}
                  showY={gizmoAxes.showY}
                  showZ={gizmoAxes.showZ}
                  translationSnap={translationSnap}
                  rotationSnap={rotationSnap}
                  onBeforePointerDown={() => cancelAndRestoreSelectedRef.current?.(dragSelection())}
                  onDraggingChanged={(dragging) => {
                    if (dragging) {
                      draggingEntityIdsRef.current = dragSelection();
                    } else {
                      draggingEntityIdsRef.current = EMPTY_DRAGGING_ENTITY_IDS;
                    }
                    if (h.mainOrbitControlsRef?.current) {
                      h.mainOrbitControlsRef.current.enabled = canUseStudioBg3dOrbit(h, dragging);
                    }
                    setIsTransforming(dragging);
                  }}
                  onMouseDown={() => {
                    const activeDragIds = dragSelection();
                    cancelAndRestoreSelectedRef.current?.(activeDragIds);
                    draggingEntityIdsRef.current = activeDragIds;
                    if (h.mainOrbitControlsRef?.current) h.mainOrbitControlsRef.current.enabled = false;
                    setIsTransforming(true);
                    if (!h.gizmoDragBeforeHistoryRef) {
                      h.gizmoDragBeforeHistoryRef = { current: null };
                    }
                    h.gizmoDragBeforeHistoryRef.current = createStudioBg3dHistorySnapshot(
                      h.physicsRuntimeSourceRef.current,
                    );
                    if (!firstSelectedId) return;
                    const firstObj = primitiveObjectsRef.current.get(firstSelectedId);
                    if (firstObj) {
                      firstObj.updateWorldMatrix(true, false);
                      dragInitialFirstTransformRef.current = {
                        worldMatrix: firstObj.matrixWorld.clone(),
                      };
                      // 이동 모드: 끝점·중간점·중심·상자 면 스냅 세션을 연다 (Alt = 스냅 끄기).
                      if (transformMode === "translate") h.inferenceDrag?.begin(firstObj);
                    }
                    dragInitialSelectedTransformsRef.current.clear();
                    for (const id of selectedIds) {
                      const obj = primitiveObjectsRef.current.get(id);
                      if (obj) {
                        obj.updateWorldMatrix(true, false);
                        dragInitialSelectedTransformsRef.current.set(id, {
                          worldMatrix: obj.matrixWorld.clone(),
                        });
                      }
                    }
                  }}
                  onMouseUp={() => {
                    draggingEntityIdsRef.current = EMPTY_DRAGGING_ENTITY_IDS;
                    if (h.mainOrbitControlsRef?.current) {
                      h.mainOrbitControlsRef.current.enabled = canUseStudioBg3dOrbit(h, false);
                    }
                    setIsTransforming(false);
                    const dragEnd = h.inferenceDrag?.end();
                    // 기하 스냅으로 맞춘 위치를 눈금 증분 스냅이 다시 흩트리지 않게 한다.
                    if (snapSettings.enabled && !dragEnd?.lastSnapped) {
                      applyMultiSelectDelta(true);
                    }
                    const before = h.gizmoDragBeforeHistoryRef?.current ?? null;
                    if (h.gizmoDragBeforeHistoryRef) {
                      h.gizmoDragBeforeHistoryRef.current = null;
                    }
                    if (before) {
                      const live = h.physicsRuntimeSourceRef.current;
                      if (hasStudioBg3dEntityTransformChanged(before, live)) {
                        h.commitImmediateHistoryTransition?.(
                          live.primitives,
                          live.customModels,
                          live.document,
                          before,
                          {
                            commandId: "studio.bg3d.gizmo.transform",
                            label: "오브젝트 변형",
                            source: "canvas",
                          },
                        );
                      }
                    }
                    dragInitialFirstTransformRef.current = null;
                    dragInitialSelectedTransformsRef.current.clear();
                  }}
                  onBeforeDragCancel={() => {
                    h.inferenceDrag?.end();
                  }}
                  onDragCancel={() => {
                    draggingEntityIdsRef.current = EMPTY_DRAGGING_ENTITY_IDS;
                    setIsTransforming(false);
                    markStudioBg3dShadowMapDirty(h.modelRendererRef?.current);
                    if (h.gizmoDragBeforeHistoryRef) {
                      h.gizmoDragBeforeHistoryRef.current = null;
                    }
                    dragInitialFirstTransformRef.current = null;
                    dragInitialSelectedTransformsRef.current.clear();
                  }}
                  onObjectChange={(event) => {
                    const target = event?.target as { readonly axis?: string | null } | undefined;
                    if (transformMode === "translate") h.inferenceDrag?.update(target?.axis ?? null);
                    applyMultiSelectDelta(false);
                    markStudioBg3dShadowMapDirty(h.modelRendererRef?.current);
                    if (selectedIds.size >= 1 && firstSelectedId) {
                      publishLocalStudioBg3dSelectedSceneObjectGizmoPoses(
                        selectedIds,
                        firstSelectedId,
                        primitiveObjectsRef.current,
                        targetObject,
                      );
                    }
                  }}
                />
              </Fragment>
            );
          })()}
        </group>
      ) : showTransform && !immersiveSceneActive &&
        !isCapturing &&
        !physicsInteractionLocked &&
        !surfaceSnapArmed &&
        !measurementActive &&
        !placementActive &&
                !h.sectionAuthoring.active && !h.dollyZoom?.active &&
        !firstSelectedId &&
        effectiveSelectedSharedCharacter ? (
        <StudioBg3dSharedCharacterGizmoBridge
          character={effectiveSelectedSharedCharacter}
          selectedGroupRef={selectedCharacterGroup}
          mode={transformMode}
          space={transformSpace}
          translationSnap={
            snapSettings.enabled && snapSettings.translateAxes !== "none" && snapSettings.translateStep > 0
              ? snapSettings.translateStep
              : null
          }
          rotationSnap={
            snapSettings.enabled && snapSettings.rotateStepDegrees > 0
              ? (snapSettings.rotateStepDegrees * Math.PI) / 180
              : null
          }
          disabled={sharedCharacterStatuses[effectiveSelectedSharedCharacter.runtimeKey] === "unavailable"}
          onDraggingChanged={(dragging) => {
            if (h.mainOrbitControlsRef?.current) {
              h.mainOrbitControlsRef.current.enabled = canUseStudioBg3dOrbit(h, dragging);
            }
            setIsTransforming(dragging);
          }}
          onCommitTransform={commitSharedCharacterTransform}
        />
      ) : null}
    </Fragment>
  );
  const mainViewportSize = viewportBoxSize;
  const applyLensShift = createStudioBg3dCameraMountUpdater(() => ({
    view: h.sceneBaseDocument.camera,
    viewport: h.viewportBoxSize,
  }));
  const mainCameraNode = (
    <StudioBg3dTrackCamera
      view={sceneBaseDocument.camera}
      viewport={mainViewportSize}
      orthographic={isMainOrtho}
      near={mainCameraNearClip}
      far={mainCameraFarClip}
      onUpdate={applyLensShift}
    />
  );
  const immersiveCameraNode = immersiveStagePlan ? (
    <group
      key={`studio-bg3d-xr-camera-${immersiveStagePlan.mode}`}
      position={[...immersiveStagePlan.cameraRigTransform.position] as [number, number, number]}
      quaternion={[...immersiveStagePlan.cameraRigTransform.quaternion] as [number, number, number, number]}
      scale={immersiveStagePlan.cameraRigTransform.uniformScale}
    >
      <PerspectiveCamera
        makeDefault
        fov={sceneBaseDocument.camera.fovDegrees}
        position={[0, 0, 0]}
        near={immersiveStagePlan.mode === "immersive-ar" ? 0.01 : mainCameraNearClip}
        far={mainCameraFarClip}
      />
    </group>
  ) : null;
  const mainScenePresentationNode = (
    <group
      position={(immersiveStagePlan
        ? [...immersiveStagePlan.stageRootTransform.position]
        : [0, 0, 0]) as [number, number, number]}
      quaternion={(immersiveStagePlan
        ? [...immersiveStagePlan.stageRootTransform.quaternion]
        : [0, 0, 0, 1]) as [number, number, number, number]}
      scale={immersiveStagePlan?.stageRootTransform.uniformScale ?? 1}
    >
      <StudioBg3dStageOrigin
        position={(immersiveStagePlan ? [...immersiveStagePlan.contentOffset] : [0, 0, 0]) as [number, number, number]}
        marker={STUDIO_BG3D_PHYSICS_PROJECTION_ROOT_USER_DATA_KEY}
      >
        {sceneContent}
        {sharedCharacterSceneContent}
        <StudioBg3dSceneObjectLiveGizmoBridge
          primitiveObjectsRef={primitiveObjectsRef}
          draggingEntityIdsRef={draggingEntityIdsRef}
          primitives={primitives}
          customModels={customModels}
          cancelAndRestoreRef={cancelAndRestoreSelectedRef}
          enabled={!isCapturing && !immersiveSceneActive && !physicsInteractionLocked}
        />
      </StudioBg3dStageOrigin>
    </group>
  );
  if (!h.mainOrbitControlsRef) h.mainOrbitControlsRef = { current: null };
  const commonOrbitControls = (
    <OrbitControls
      ref={(instance) => {
        h.mainOrbitControlsRef!.current = instance;
      }}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      enablePan={!h.cameraFrameLocked}
      enableZoom={!h.cameraFrameLocked}
      // 붓질 중에는 회전만 막고, 구도를 고정하면 확대·이동까지 막는다.
      enableRotate={typeof h.handlePrimitiveTexturePaintPointer !== "function" && typeof h.handleModelTexturePaintPointer !== "function" && !h.cameraFrameLocked}
      enabled={canUseStudioBg3dOrbit(h)}
      minDistance={resolveStudioBg3dMinimumOrbitDistance(mainCameraNearClip)}
      maxDistance={mainCameraMaxOrbitDistance}
    />
  );
  Object.assign(h, {
    renderSceneEntity, sharedCharacterSceneContent, sceneContent, applyLensShift,
    mainCameraNode, immersiveCameraNode, mainScenePresentationNode, commonOrbitControls,
  });
}
