"use no memo";
import { getLang } from "@/shared/lib/i18n";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { offerStudioBg3dInitialLocation, offerStudioBg3dLocationAlignment, offerStudioBg3dLocationChange } from "./studio-bg3d-location-offer";
import { offerStagePropSwap } from "./studio-stage-prop-swap-offer";
import { firstStudioLocationLight, frameFirstStudioLocation } from "./studio-bg3d-stage-import";
import { captureStudioBg3dPlacementRequest } from "./studio-bg3d-placement-request";
import { captureStudioBg3dOpeningProp } from "./studio-bg3d-opening-prop";
import { suggestStudioBg3dDeskFloorPoint } from "./studio-bg3d-desk-placement";
import { resolveStudioBg3dLibrarySource, studioBg3dPlacementName } from "./studio-bg3d-import-source-binding";
import { readSessionModelSource } from "./studio-bg3d-session-model-storage";
import { createStudioBg3dAssetPlacementActions } from "./studio-bg3d-asset-placement-actions";
import { applyStudioBg3dImageCharacterDefaults } from "./studio-bg3d-image-character-source";
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import type { Bg3dTemplateLibraryEntry, Bg3dVerifiedStoredRecord, BgCustomModelInstance, BgPrimitive, ModelRootCacheEntry, StudioBg3dModalSession, StudioBg3dPlacementPreviewAsset, StudioBg3dPlacementSessionState, StudioBg3dSceneDocument, StudioGeneric3dSourceFormat } from "./studio-bg3d-editor-runtime-bindings";
import { orderStudioBg3dHierarchySelectionRootsFirst } from "./studio-bg3d-template-instance";
import { nameNewStudioBg3dCustomModel } from "./studio-bg3d-instance-naming";
import { reuseVerifiedSceneAttachmentId } from "./studio-bg3d-verified-scene-placement";
import { frozenStatus6Text } from "../status-i18n/studio-runtime-ops-status-i18n";
import { loadStudioBg3dMetricAttachment, measureStudioBg3dPlacementAsset, scaleStudioBg3dMetricPlacementAsset, studioBg3dModelMetricPolicyMessage } from "./studio-bg3d-model-metric-placement";
import { StudioBg3dModelMetricPolicyError } from "./studio-bg3d-model-metric-policy";
import {
  allocateStudioBg3dMeasurementTemplateNodeIds, assertStudioBg3dTemplateHydration,
  hasStudioBg3dTemplateContent, mergeStudioBg3dTemplateAttachmentMaps, prepareStudioBg3dMeasurementTemplateInsertion,
} from "./studio-bg3d-measurement-template";

// 미리보기 동안 호스트가 다시 연결돼도 해당 소품의 첫 화면만 기억한다.
const openingProps = new WeakMap<StudioBg3dPlacementPreviewAsset, NonNullable<ReturnType<typeof captureStudioBg3dOpeningProp>>>();

export function attachStudioBg3dEditorPlacementHost(h: StudioBg3dEditorHostBag) {
  const {
    createBgCustomModelInstance, StudioBg3dThreeOperationError, mergeStudioGeneric3dWorkflowMaps,
    normalizeStudioGeneric3dClassification, normalizeStudioGeneric3dSourceFormat,
    parseStudioGeneric3dWorkflowMetadata, applyOrDeferStudioBg3dHistoryCamera, resolveDeviceQuality,
    studioBg3dHistoryDocumentAtView, StudioBg3dStaleModalOperationError, studioBg3dModalOperationCoordinator,
    createStudioBg3dModelAttachment, getStoredBg3dModel, resolveBg3dModelHash,
    assertStudioBg3dModelAttachmentAdmission, calculateStudioBg3dPlacedModelBytes,
    StudioBg3dModelPlacementAdmissionError, admitAndCacheModel, attachmentMatchesRecord, bindModelAttachment,
    withStudioGeneric3dWorkflowMetadata, isStudioBg3dPhysicsTransientPhase, createStudioBg3dPlacementSession,
    transitionStudioBg3dPlacementSession, STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
    STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES, hydrateStudioBg3dDocumentToRuntime, instantiateBg3dTemplateDocument,
    primitives, setSelectedIds, isQuadView, isCapturing, error, setError, isBatchRenderingShots,
    setSurfaceSnapStatus, customModels, setPlacementSession, placementSessionRef, placementTokenSequenceRef,
    modelRenderer, isUploadingModel, deletingModelId, isRestoringScene, applyingTemplateId,
    setApplyingTemplateId, generateId, viewportApiRef, pendingInitialCameraRef, viewportHostRef,
    surfaceSnapArmedRef, modelRootCacheRef, modelLoadPendingRef, attachmentByStorageModelIdRef,
    storageModelIdByAttachmentIdRef, modalAssetSessionRef, captureInFlightRef, physicsPhaseRef,
    physicsRuntimeSourceRef, replaceCanonicalDocumentState, isModalAssetSessionCurrent, cancelSurfaceSnap,
    materialBackend, isMaterialBackendCurrent, commitImmediateHistoryTransition, canAdmitSceneNodes,
    genericModelClassifications, genericModelSourceFormats, placementPreviewAsset,
    setGenericModelSourceFormats, setPlacementPreviewAsset, setRefTick,
  } = readStudioBg3dEditorBindings(R, h);
  async function ensureModelRootCached(
    requestedId: string,
    session: StudioBg3dModalSession,
    isOperationCurrent: () => boolean,
    signal: AbortSignal,
  ): Promise<Bg3dVerifiedStoredRecord | null> {
    const assertCurrent = () => {
      if (signal.aborted || !isOperationCurrent() || isMaterialBackendCurrent?.() === false) throw new StudioBg3dStaleModalOperationError();
    };
    const requested = attachmentByStorageModelIdRef.current.get(requestedId);
    const stored = (requested && readSessionModelSource(requested, requestedId)) ?? await getStoredBg3dModel(requestedId);
    assertCurrent();
    if (!stored || stored.id !== requestedId) return null;
    const record = await resolveStudioBg3dLibrarySource({
      attachmentByStorageModelIdRef, storageModelIdByAttachmentIdRef, genericModelClassifications,
      modelRootCacheRef, materialBackend,
    }, stored, genericModelSourceFormats, assertCurrent);
    assertCurrent();
    const modelId = record.id;
    const existingAttachment = attachmentByStorageModelIdRef.current.get(modelId);
    let sourceFormat = normalizeStudioGeneric3dSourceFormat(genericModelSourceFormats.get(modelId))
      ?? parseStudioGeneric3dWorkflowMetadata(existingAttachment)?.sourceFormat
      ?? "glb";
    const classification = normalizeStudioGeneric3dClassification(genericModelClassifications.get(modelId))
      ?? parseStudioGeneric3dWorkflowMetadata(existingAttachment)?.classification
      ?? null;
    let attachment = existingAttachment && readSessionModelSource(existingAttachment, modelId) === record
      ? existingAttachment
      : withStudioGeneric3dWorkflowMetadata(existingAttachment ?? await createStudioBg3dModelAttachment(record),
        { sourceFormat, classification });
    assertCurrent();
    const live = physicsRuntimeSourceRef.current;
    assertStudioBg3dModelAttachmentAdmission({
      models: live.customModels,
      attachments: attachmentByStorageModelIdRef.current,
      candidateAttachments: [attachment],
      maximumAttachments: STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
      maximumCumulativeBytes: live.document.budgets.complexity.maxModelBytes,
    });
    const cumulativeUsedBytes = calculateStudioBg3dPlacedModelBytes(
      live.customModels,
      attachmentByStorageModelIdRef.current,
      modelId
    );
    const cached = await admitAndCacheModel({
      record,
      document: live.document,
      quality: resolveDeviceQuality(live.document, viewportHostRef.current, "edit", h.recoveryQuality?.active === true),
      cumulativeUsedBytes,
      renderer: modelRenderer, materialBackend,
      cache: modelRootCacheRef.current,
      pending: modelLoadPendingRef.current,
      isActive: () => isModalAssetSessionCurrent(session) && isOperationCurrent() && isMaterialBackendCurrent?.() !== false,
      signal,
    });
    attachment = await loadStudioBg3dMetricAttachment(attachment, existingAttachment, record.contentHash, cached);
    sourceFormat = parseStudioGeneric3dWorkflowMetadata(attachment)?.sourceFormat ?? sourceFormat;
    assertCurrent();
    if (attachmentByStorageModelIdRef.current.get(modelId) !== existingAttachment) throw new StudioBg3dStaleModalOperationError();
    if (!bindModelAttachment({
      attachmentByStorageModelId: attachmentByStorageModelIdRef.current,
      storageModelIdByAttachmentId: storageModelIdByAttachmentIdRef.current,
    }, record, attachment)) {
      return null;
    }
    setGenericModelSourceFormats((previous: ReadonlyMap<string, StudioGeneric3dSourceFormat>) =>
      previous.get(modelId) === sourceFormat
        ? previous
        : mergeStudioGeneric3dWorkflowMaps(previous, new Map([[modelId, sourceFormat]])),
    );
    return record;
  }
  h.ensureModelRootCached = ensureModelRootCached;
  h.modelPlacementName = studioBg3dPlacementName;
  function publishPlacementSession(next: StudioBg3dPlacementSessionState): void {
    placementSessionRef.current = next;
    setPlacementSession(next);
  }
  h.publishPlacementSession = publishPlacementSession;
  const placementActions = createStudioBg3dAssetPlacementActions({
    readSession: () => placementSessionRef.current,
    readAsset: () => placementPreviewAsset,
    readSmartPlacement: () => h.smartPlacement,
    publishSession: publishPlacementSession,
    clearAsset: () => setPlacementPreviewAsset(null),
    inferTarget: target => h.inferPlacementTarget ? h.inferPlacementTarget(target) : target,
    nextToken: () => `place-${++placementTokenSequenceRef.current}-${Date.now()}`,
    setStatus: (message, tone) => setSurfaceSnapStatus({ message, tone }),
    setError,
    commitInstance(asset, transform) {
      if (!canAdmitSceneNodes(1)) return false;
      const runtime = physicsRuntimeSourceRef.current;
      const attachment = attachmentByStorageModelIdRef.current.get(asset.modelId);
      if (!attachment) {
        setError(frozenStatus6Text("studio.frozenStatus6.placement.attachmentUnknown", "배치할 3D 모델의 장면 연결 정보를 확인할 수 없어 장면을 변경하지 않았어요."));
        return false;
      }
      try {
        assertStudioBg3dModelAttachmentAdmission({ models: runtime.customModels, attachments: attachmentByStorageModelIdRef.current,
          candidateAttachments: [attachment], maximumAttachments: STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
          maximumCumulativeBytes: runtime.document.budgets.complexity.maxModelBytes });
      } catch (error) {
        setError(error instanceof StudioBg3dModelPlacementAdmissionError ? error.message : frozenStatus6Text("studio.frozenStatus6.placement.budgetUnknown", "3D 모델 원본 개수 예산을 확인할 수 없어 장면을 변경하지 않았어요."));
        return false;
      }
      const root = R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, asset.modelId, materialBackend)?.root;
      const next: BgCustomModelInstance = nameNewStudioBg3dCustomModel({
        ...applyStudioBg3dImageCharacterDefaults(createBgCustomModelInstance(asset.modelId, runtime.customModels.length, transform.scale), root),
        position: transform.position, rotation: transform.rotation,
      }, asset.name, runtime, h.stableFallbackLabelByEntityId);
      const nextCustomModels = [...runtime.customModels, next];
      const location = frameFirstStudioLocation(h, runtime, { viewportApiRef, pendingInitialCameraRef }, next, root, attachment.hash);
      const light = firstStudioLocationLight(h, runtime, attachment.hash, location);
      const view = location ?? openingProps.get(asset)?.(h, asset, next, root, attachment);
      const document = view || light
        ? { ...runtime.document, ...light, ...(view && { camera: view.after }) }
        : runtime.document;
      const before = view ? { ...runtime, document: studioBg3dHistoryDocumentAtView(runtime.document, view.before) } : undefined;
      commitImmediateHistoryTransition(runtime.primitives, nextCustomModels, document, before, {
        commandId: "studio.bg3d.model.place", source: "canvas", label: "3D 모델 배치", preserveBeforeCamera: Boolean(view),
      });
      replaceCanonicalDocumentState({ customModels: nextCustomModels, ...((light || view) && { document }) });
      if (view) applyOrDeferStudioBg3dHistoryCamera(viewportApiRef.current, pendingInitialCameraRef, view.after);
      setSelectedIds(new Set([next.id])); setRefTick((revision: number) => revision + 1); setError(null); return true;
    },
  });
  const { cancel: cancelCustomModelPlacement, move: moveCustomModelPlacement, rotate: rotateCustomModelPlacement,
    scale: scaleCustomModelPlacement, offset: offsetCustomModelPlacement, commit: commitCustomModelPlacement } = placementActions;
  Object.assign(h, { cancelCustomModelPlacement, moveCustomModelPlacement, rotateCustomModelPlacement, scaleCustomModelPlacement, offsetCustomModelPlacement, commitCustomModelPlacement });
  async function addCustomModelToScene(modelId: string): Promise<boolean> {
    const session = modalAssetSessionRef.current;
    if (!session || !isModalAssetSessionCurrent(session)) return false;
    if (
      isCapturing || isRestoringScene || isUploadingModel || isBatchRenderingShots || isQuadView ||
      applyingTemplateId !== null || deletingModelId !== null ||
      isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)
    ) return false;
    if (!canAdmitSceneNodes(1)) return false;
    setError(null);
    const current = captureStudioBg3dPlacementRequest(h);
    try {
      const openingProp = captureStudioBg3dOpeningProp(h, modelId);
      let started = false;
      const result = await studioBg3dModalOperationCoordinator.runSceneMutation(
        session,
        async (lease) => {
          lease.throwIfRevoked();
          const record = await ensureModelRootCached(
            modelId,
            session,
            () => lease.isCurrent() && current(),
            lease.signal,
          );
          lease.throwIfRevoked();
          if (!record) throw new Error("model-unavailable");
          const root = R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, record.id, h.engineRuntime?.plan?.backend)?.root;
          if (!root) throw new Error("model-unavailable");
          const attachment = attachmentByStorageModelIdRef.current.get(record.id);
          // 같은 해시로 대신 연결한 임시 모델은 이미 쓰던 이름을 유지한다.
          const name = modelId === record.id && attachment?.hash === record.contentHash && attachment.byteSize === record.byteSize
            ? studioBg3dPlacementName(modelId, record.name, attachment) : record.name;
          return {
            record,
            asset: scaleStudioBg3dMetricPlacementAsset({
              modelId: record.id,
              name,
              ...measureStudioBg3dPlacementAsset(root),
            }, attachment, R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, record.id, materialBackend)),
          };
        },
        ({ record, asset }: { record: Bg3dVerifiedStoredRecord; asset: StudioBg3dPlacementPreviewAsset }) => {
          if (isMaterialBackendCurrent?.() === false) throw new StudioBg3dStaleModalOperationError();
          if (!current()) return;
          const view = viewportApiRef.current?.readView();
          const floor = suggestStudioBg3dDeskFloorPoint(h, asset, view);
          if (floor === "unavailable") {
            setError(getLang() === "ko" ? "인물이 화면에 나타나면 책상을 다시 선택해 주세요."
              : "Select the desk again once the character appears in the scene.");
            return;
          }
          if (surfaceSnapArmedRef.current) cancelSurfaceSnap();
          const initialTarget = view?.target ?? [0, 0, 0];
          const idle = createStudioBg3dPlacementSession();
          const begun = transitionStudioBg3dPlacementSession(idle, {
            type: "begin",
            assetId: record.contentHash,
            storageId: record.id,
            placementToken: `place-${placementTokenSequenceRef.current}-${Date.now()}`,
            sourceKind: "asset-library",
            floorPoint: floor ?? [initialTarget[0], initialTarget[2]],
          });
          if (!begun.ok || begun.state.phase !== "preview") {
            throw new Error("placement-session-unavailable");
          }
          publishPlacementSession(begun.state);
          started = true;
          if (openingProp) openingProps.set(asset, openingProp);
          setPlacementPreviewAsset(asset);
          setSurfaceSnapStatus({
            tone: "info",
            message: `${asset.name} 모델을 원하는 위치에 배치하세요.`,
          });
          setSelectedIds(new Set());
          setRefTick((revision: number) => revision + 1);
        },
      );
      return started && result.status === "committed";
    } catch (modelFailure) {
      if (!current() || !isModalAssetSessionCurrent(session) || isMaterialBackendCurrent?.() === false) return false;
      setError(modelFailure instanceof StudioBg3dModelMetricPolicyError ? studioBg3dModelMetricPolicyMessage() : modelFailure instanceof StudioBg3dThreeOperationError ? modelFailure.message : modelFailure instanceof StudioBg3dModelPlacementAdmissionError ? modelFailure.message : frozenStatus6Text("studio.frozenStatus6.placement.integrityUnknown", "3D 모델의 원본·경계와 무결성을 확인하지 못해 배치 미리보기를 시작하지 않았어요."));
      return false;
    }
  }
  h.addCustomModelToScene = addCustomModelToScene;
  h.readPropSwap = () => offerStagePropSwap(h);
  h.locationChange = offerStudioBg3dLocationChange(h);
  h.initialLocation = offerStudioBg3dInitialLocation(h);
  h.readLocationAlignment = () => offerStudioBg3dLocationAlignment(h);
  async function applyUserTemplate(entry: Bg3dTemplateLibraryEntry, mode?: "verified-scene"): Promise<boolean> {
    if (
      applyingTemplateId !== null ||
      isRestoringScene ||
      isUploadingModel ||
      captureInFlightRef.current ||
      isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)
    ) {
      return false;
    }
    const session = modalAssetSessionRef.current;
    if (!session || !isModalAssetSessionCurrent(session)) return false;
    const templateOwnedCacheEntries = new Map<string, ModelRootCacheEntry>();
    let committed = false;
    const cleanupUncommittedTemplateCache = () => {
      const liveStorageIds = new Set(
        physicsRuntimeSourceRef.current.customModels.map((model: BgCustomModelInstance) => model.modelId),
      );
      for (const [storageId, ownedEntry] of templateOwnedCacheEntries) {
        // 다른 작업에 공개됐거나 교체된 cache는 보존한다.
        if (liveStorageIds.has(storageId)) continue;
        if (!R.isStudioBg3dOwnedModelCacheEntry(modelRootCacheRef.current, storageId, ownedEntry)) continue;
        ownedEntry.dispose();
        R.deleteStudioBg3dOwnedModelCacheEntry(modelRootCacheRef.current, storageId, ownedEntry);
      }
      templateOwnedCacheEntries.clear();
    };
    setApplyingTemplateId(entry.id);
    setError(null);
    try {
      await studioBg3dModalOperationCoordinator.runSceneMutation(
        session,
        async (lease) => {
          lease.throwIfRevoked();
          if (isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) {
            throw new Error("physics-transient");
          }
          const live = physicsRuntimeSourceRef.current;
          const destinationDocument = live.document;
          const nodeLimit = Math.min(
            STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES,
            destinationDocument.budgets.complexity.maxNodes,
          );
          if (live.primitives.length + live.customModels.length + entry.document.nodes.length > nodeLimit) {
            throw new Error("template-node-budget");
          }
          const occupiedNodeIds = new Set<string>([
            ...live.primitives.map((primitive: BgPrimitive) => primitive.id),
            ...live.customModels.map((model: BgCustomModelInstance) => model.id),
          ]);
          const templateNodeIds = allocateStudioBg3dMeasurementTemplateNodeIds({
            document: entry.document,
            sourceId: entry.id,
            occupiedNodeIds,
            createSeed: () => generateId(),
          });
          if (!templateNodeIds) throw new Error("template-instance-id");
          let templateNodeOrdinal = 0;
          const instantiated = await instantiateBg3dTemplateDocument(
            mode === "verified-scene" ? reuseVerifiedSceneAttachmentId(entry.document, attachmentByStorageModelIdRef.current) : entry.document,
            occupiedNodeIds,
            () => templateNodeIds[templateNodeOrdinal++] ?? "",
          );
          if (!instantiated) throw new Error("template-instantiation");

          const nextAttachmentByStorageId = new Map<string, R.StudioBg3dModelAttachment>(attachmentByStorageModelIdRef.current);
          const nextStorageIdByAttachment = new Map<string, string>(storageModelIdByAttachmentIdRef.current);
          const countedHashes = new Set<string>();
          for (const model of live.customModels) {
            const attachment = attachmentByStorageModelIdRef.current.get(model.modelId);
            if (attachment) countedHashes.add(attachment.hash);
          }
          let cumulativeUsedBytes = calculateStudioBg3dPlacedModelBytes(
            live.customModels,
            attachmentByStorageModelIdRef.current,
          );
          const quality = resolveDeviceQuality(
            destinationDocument,
            viewportHostRef.current,
            "edit", h.recoveryQuality?.active === true,
          );

          for (const attachment of instantiated.document.attachments) {
            if (!isModalAssetSessionCurrent(session) || !lease.isCurrent() || isMaterialBackendCurrent?.() === false) {
              throw new StudioBg3dStaleModalOperationError();
            }
            const record = (await resolveBg3dModelHash(attachment.hash, { source: attachment.source === "local-library" ? "local-library" : undefined, signal: lease.signal })).record;
            lease.throwIfRevoked();
            if (!record || !attachmentMatchesRecord(attachment, record)) {
              throw new Error("template-attachment-missing");
            }
            if (
              !countedHashes.has(attachment.hash) &&
              countedHashes.size >= STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS
            ) {
              throw new Error("template-attachment-budget");
            }
            await admitAndCacheModel({
              record,
              document: destinationDocument,
              quality,
              cumulativeUsedBytes,
              renderer: modelRenderer, materialBackend,
              cache: modelRootCacheRef.current,
              pending: modelLoadPendingRef.current,
              isActive: () => isModalAssetSessionCurrent(session) && lease.isCurrent() && isMaterialBackendCurrent?.() !== false,
              signal: lease.signal,
              onCacheEntryCreated: (storageId: string, cacheEntry: ModelRootCacheEntry) => {
                templateOwnedCacheEntries.set(storageId, cacheEntry);
              },
            });
            if (!bindModelAttachment({
              attachmentByStorageModelId: nextAttachmentByStorageId,
              storageModelIdByAttachmentId: nextStorageIdByAttachment,
            }, record, attachment)) {
              throw new Error("template-attachment-binding");
            }
            if (!countedHashes.has(attachment.hash)) {
              countedHashes.add(attachment.hash);
              cumulativeUsedBytes += attachment.byteSize;
            }
          }

          const hydrated = hydrateStudioBg3dDocumentToRuntime({
            document: instantiated.document,
            storageModelIdByAttachmentId: nextStorageIdByAttachment,
          });
          assertStudioBg3dTemplateHydration(instantiated.document, hydrated);
          return {
            primitives: hydrated.primitives,
            customModels: hydrated.customModels,
            nextAttachmentByStorageId,
            nextStorageIdByAttachment,
            nodeLimit,
            templateDocument: instantiated.document,
          };
        },
        (prepared) => {
          if (isMaterialBackendCurrent?.() === false) throw new StudioBg3dStaleModalOperationError();
          if (isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) {
            throw new Error("physics-transient");
          }
          const current = physicsRuntimeSourceRef.current;
          if (
            current.primitives.length + current.customModels.length +
              prepared.primitives.length + prepared.customModels.length > prepared.nodeLimit
          ) {
            throw new Error("template-node-budget");
          }
          const occupiedIds = new Set<string>([
            ...current.primitives.map((primitive: BgPrimitive) => primitive.id),
            ...current.customModels.map((model: BgCustomModelInstance) => model.id),
          ]);
          const insertedIds = [
            ...prepared.primitives.map((primitive: BgPrimitive) => primitive.id),
            ...prepared.customModels.map((model: BgCustomModelInstance) => model.id),
          ];
          if (insertedIds.some((id: string) => occupiedIds.has(id))) {
            throw new Error("template-node-collision");
          }

          const bindings = mergeStudioBg3dTemplateAttachmentMaps({
            currentAttachments: attachmentByStorageModelIdRef.current,
            currentStorageIds: storageModelIdByAttachmentIdRef.current,
            templateAttachments: prepared.nextAttachmentByStorageId,
            insertedModels: prepared.customModels,
          });
          assertStudioBg3dModelAttachmentAdmission({
            models: current.customModels,
            attachments: bindings.attachments,
            candidateAttachments: bindings.candidates,
            maximumAttachments: STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
            maximumCumulativeBytes: current.document.budgets.complexity.maxModelBytes,
          });
          const next = prepareStudioBg3dMeasurementTemplateInsertion({
            current, template: prepared.templateDocument,
            insertedPrimitives: prepared.primitives, insertedModels: prepared.customModels,
            attachmentByStorageModelId: bindings.attachments,
          });
          if (captureInFlightRef.current) throw new Error("template-capture-in-flight");
          const useSceneCamera = mode === "verified-scene" && !hasStudioBg3dTemplateContent(current);
          const document = useSceneCamera ? { ...next.document, camera: prepared.templateDocument.camera }
            : next.includesMeasurements ? next.document : current.document;
          const before = useSceneCamera ? { ...next.before, document: studioBg3dHistoryDocumentAtView(next.before.document,
            viewportApiRef.current?.readView() ?? current.document.camera) } : next.before;
          h.commitImmediateHistoryTransition(next.primitives, next.customModels, document, before, next.includesMeasurements
            ? { commandId: "studio.bg3d.measurements.apply-template", label: "측정 안내선과 템플릿 적용", source: "menu" }
            : { commandId: "studio.bg3d.template.apply-user", label: "사용자 템플릿 배치", source: "menu", ...(useSceneCamera ? { preserveBeforeCamera: true } : {}) });

          attachmentByStorageModelIdRef.current.clear();
          storageModelIdByAttachmentIdRef.current.clear();
          for (const [storageId, attachment] of bindings.attachments) {
            attachmentByStorageModelIdRef.current.set(storageId, attachment);
          }
          for (const [attachmentId, storageId] of bindings.storageIds) {
            storageModelIdByAttachmentIdRef.current.set(attachmentId, storageId);
          }
          replaceCanonicalDocumentState({
            primitives: next.primitives,
            customModels: next.customModels,
            ...(next.includesMeasurements || useSceneCamera ? { document } : {}),
          });
          if (useSceneCamera) applyOrDeferStudioBg3dHistoryCamera(viewportApiRef.current, pendingInitialCameraRef, document.camera);
          if (insertedIds.length > 0) {
            const insertedEntities = [...prepared.primitives, ...prepared.customModels];
            setSelectedIds(new Set(
              orderStudioBg3dHierarchySelectionRootsFirst(insertedEntities),
            ));
          }
          setRefTick((tick: number) => tick + 1);
          setError(null);
          committed = true;
        },
      );
    } catch (templateFailure) {
      if (isModalAssetSessionCurrent(session) && isMaterialBackendCurrent?.() !== false) {
        setError(
          templateFailure instanceof Error &&
            templateFailure.message === "template-attachment-missing"
            ? frozenStatus6Text("studio.frozenStatus6.placement.templateOriginalMissing", "이 템플릿이 참조하는 3D 모델 원본을 현재 기기에서 찾을 수 없어요. 모델 라이브러리에서 원본을 다시 가져온 뒤 재시도해 주세요.")
            : templateFailure instanceof StudioBg3dThreeOperationError
              ? templateFailure.message
              : frozenStatus6Text("studio.frozenStatus6.placement.templateIntegrityUnknown", "템플릿의 모든 모델 원본과 무결성을 확인하지 못해 장면을 변경하지 않았어요."),
        );
      }
    } finally {
      if (!committed) cleanupUncommittedTemplateCache();
      studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
        setApplyingTemplateId(null);
      });
    }
    return committed;
  }
  h.applyUserTemplate = applyUserTemplate;
}
