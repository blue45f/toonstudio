import { readStudioBg3dImageCharacterSource } from "./studio-bg3d-image-character-source";
import { StudioBg3dThreeOperationError, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { isStudioLocalDatabaseSoftDegradeError } from "../workspace/local-database-ownership";
import { mergeStudioGeneric3dWorkflowMaps } from "../workspace/generic-3d-workflow-metadata";
import { bindStudioBg3dImageCharacterScale, planStudioBg3dImportBindings, studioBg3dPlacementName } from "./studio-bg3d-import-source-binding";

import { stageImportScene, type StudioStageImportReplacement } from "./studio-bg3d-selected-model-replacement";
import { planStageRecast } from "./studio-stage-recast";
import { commitStudioBg3dModelImport, commitWithStageModelBindings, planImportedStageGrip, stageOpeningView, type StudioStageInitialCamera } from "./studio-bg3d-stage-import";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import {
  createStudioBg3dImportedInstances, faceImportedStagePair,
  snapshotStudioBg3dImportPlacements, studioBg3dPlacementIngress,
  studioBg3dExtraPropCount,
  studioBg3dImportedWorkflowMaps,
  type StudioBg3dImportPlacements,
} from "./studio-bg3d-import-placement";
import { nameNewStudioBg3dCustomModel } from "./studio-bg3d-instance-naming";
import type { Bg3dModelUploadSource } from "./bg3d-model-library";
import type { StudioBg3dGlbValidationPolicy } from "./studio-bg3d-device-quality";
import type { Bg3dModelImportItem, Bg3dVerifiedStoredRecord } from "./studio-bg3d-model-library-loader";
import {
  resolveStudioBg3dMetricPlacementScale,
  type StudioBg3dCatalogMount,
} from "./studio-bg3d-model-metric-placement";
import {
  assertStudioBg3dModelAttachmentAdmission,
  calculateStudioBg3dPlacedModelBytes,
} from "./studio-bg3d-model-placement-admission";
import {
  admitAndCacheStudioBg3dModel as admitAndCacheModel,
  type StudioBg3dModelRootCacheEntry as ModelRootCacheEntry,
} from "./studio-bg3d-model-runtime-admission";
import {
  StudioBg3dStaleModalOperationError,
  studioBg3dModalOperationCoordinator,
  type StudioBg3dModalSession,
} from "./studio-bg3d-modal-operation-coordinator";
import {
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES,
} from "./studio-bg3d-scene-document";
import type { StudioGeneric3dSourceFormat } from "../workspace/generic-3d-model-mode";
import type { StudioBg3dImportAiUse } from "./studio-bg3d-import-ai-use";
import { rememberSessionModelAiUse } from "./studio-bg3d-session-model-storage";

export interface SessionFallbackPlacementParams {
  readonly ctx: Pick<
    StudioBg3dModelImportActionsContext,
    | "attachmentByStorageModelIdRef"
    | "canRecastStageFamily"
    | "historyRef"
    | "historyCommandTimelineRef"
    | "commitImmediateHistoryTransition"
    | "deviceQuality"
    | "genericModelClassifications"
    | "materialBackend"
    | "modelLoadPendingRef"
    | "modelRenderer"
    | "modelRootCacheRef"
    | "physicsRuntimeSourceRef"
    | "replaceCanonicalDocumentState"
    | "sceneBaseDocument"
    | "setGenericModelSourceFormats"
    | "setGenericModelClassifications"
    | "setRefTick"
    | "setSelectedIds"
    | "setSurfaceSnapStatus"
    | "stageCamera"
    | "storageModelIdByAttachmentIdRef"
  > & Partial<Pick<StudioBg3dModelImportActionsContext, "captureInFlightRef" | "sceneRestoreAbortRef" | "destructiveMutationGuardRef">>;
  readonly cause: unknown;
  readonly canonicalInputs: readonly Bg3dModelUploadSource[] | null;
  readonly rights: NonNullable<Bg3dModelImportItem["rights"]>;
  readonly rightsByIndex?: readonly NonNullable<Bg3dModelImportItem["rights"]>[];
  readonly aiUse?: StudioBg3dImportAiUse | ((record: Bg3dVerifiedStoredRecord) => StudioBg3dImportAiUse);
  readonly policy: StudioBg3dGlbValidationPolicy;
  readonly session: StudioBg3dModalSession;
  readonly importSignal: AbortSignal;
  readonly plannedPlacements?: StudioBg3dImportPlacements;
  readonly initialCamera?: StudioStageInitialCamera;
  readonly replacement?: StudioStageImportReplacement;
  readonly placementIsCurrent?: () => boolean;
  readonly plannedSourceFormats: readonly StudioGeneric3dSourceFormat[];
  readonly catalogMount?: StudioBg3dCatalogMount;
  readonly isImportCurrent: () => boolean;
  readonly uploadOwnedCacheEntries: Map<string, ModelRootCacheEntry>;
}

/**
 * 다른 탭의 OPFS/SQLite 잠금 등으로 영구 저장소만 일시 사용 불가일 때
 * 검증 완료된 GLB를 메모리 전용 레코드로 검사·배치해 작업 흐름을 끊지 않는다.
 */
export async function tryPlaceVerifiedSessionMemoryModelsOnStorageDegrade(
  params: SessionFallbackPlacementParams,
): Promise<boolean> {
  const {
    cause,
    canonicalInputs,
    catalogMount,
    ctx,
    importSignal,
    isImportCurrent,
    plannedSourceFormats,
    policy,
    rights,
    session,
    uploadOwnedCacheEntries,
  } = params;

  if (!canonicalInputs || canonicalInputs.length === 0 || !isStudioLocalDatabaseSoftDegradeError(cause)) {
    return false;
  }

  const perFile = params.rightsByIndex;
  if (perFile && (perFile.length !== canonicalInputs.length || canonicalInputs.some((_, i) => !perFile[i]))) return false;
  const plannedPlacements = snapshotStudioBg3dImportPlacements(params.plannedPlacements ?? [], plannedSourceFormats);
  let openingView: StudioStageInitialCamera | undefined;
  const extraNodes = studioBg3dExtraPropCount(plannedPlacements, Boolean(params.replacement));
  const assertNodeBudget = (scene: typeof ctx.physicsRuntimeSourceRef.current, count: number) => {
    const limit = Math.min(STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES, scene.document.budgets.complexity.maxNodes);
    if (scene.primitives.length + scene.customModels.length > limit - count) {
      throw new StudioBg3dThreeOperationError("node-budget-exceeded");
    }
  };
  if (extraNodes) {
    if (plannedPlacements.length !== canonicalInputs.length) throw new Error("import-placement-count");
    assertNodeBudget(ctx.physicsRuntimeSourceRef.current, canonicalInputs.length + extraNodes);
  }
  const libraryModule = await import("./bg3d-model-library");
  if (typeof libraryModule.prepareVerifiedBg3dModelRecord !== "function") {
    return false;
  }

  const assertImportCurrent = () => {
    if (!isImportCurrent()) throw new StudioBg3dStaleModalOperationError();
  };

  let cumulativeUsedBytes = 0;
  const countedHashes = new Set<string>();
  const saved: Bg3dVerifiedStoredRecord[] = [];
  for (const [index, file] of canonicalInputs.entries()) {
    assertImportCurrent();
    const record = await libraryModule.prepareVerifiedBg3dModelRecord(
      { file, rights: perFile?.[index] ?? rights, ingress: studioBg3dPlacementIngress(plannedPlacements[index]) },
      {
        profile: policy.profile,
        budgets: policy.budgets,
        cumulativeUsedBytes,
        signal: importSignal,
        executionBackend: "worker",
      },
    );
    saved.push(record);
    if (!countedHashes.has(record.contentHash)) {
      countedHashes.add(record.contentHash);
      cumulativeUsedBytes += record.byteSize;
    }
  }

  const placementResult = await studioBg3dModalOperationCoordinator.runSceneMutation(
    session,
    async (lease) => {
      lease.throwIfRevoked();
      assertImportCurrent();
      const liveScene = stageImportScene(ctx, params.replacement, plannedPlacements);
      const liveModels = liveScene.customModels;
      assertNodeBudget(liveScene, saved.length + extraNodes);
      assertStudioBg3dModelAttachmentAdmission({
        models: liveModels,
        attachments: ctx.attachmentByStorageModelIdRef.current,
        candidateAttachments: saved.map((record) => ({
          hash: record.contentHash,
          byteSize: record.byteSize,
        })),
        maximumAttachments: STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
        maximumCumulativeBytes: liveScene.document.budgets.complexity.maxModelBytes,
      });

      const { bindings, nextAttachmentByStorageId, nextStorageIdByAttachment, assertBindingsCurrent } = await planStudioBg3dImportBindings({
        ctx, records: saved, formats: plannedSourceFormats, placements: plannedPlacements, catalogMount, sessionPolicy: policy,
        assertCurrent: () => { lease.throwIfRevoked(); assertImportCurrent(); },
      });
      const stagedPlacements: BgCustomModelInstance[] = [];
      const gazeActors = new Map<string, ModelRootCacheEntry>();
      let stagedBytes = calculateStudioBg3dPlacedModelBytes(
        liveModels,
        ctx.attachmentByStorageModelIdRef.current,
      );
      const seenHashes = new Set(
        liveModels.flatMap((model) => {
          const attachment = ctx.attachmentByStorageModelIdRef.current.get(model.modelId);
          return attachment ? [attachment.hash] : [];
        }),
      );

      for (const [index, binding] of bindings.entries()) {
        const { record, sourceFormat } = binding;
        let { attachment, mount } = binding;
        const placement = plannedPlacements[index];
        const cached = await admitAndCacheModel({
          record,
          document: ctx.sceneBaseDocument,
          quality: ctx.deviceQuality,
          cumulativeUsedBytes: seenHashes.has(record.contentHash) ? stagedBytes - record.byteSize : stagedBytes,
          renderer: ctx.modelRenderer,
          materialBackend: ctx.materialBackend,
          cache: ctx.modelRootCacheRef.current,
          pending: ctx.modelLoadPendingRef.current,
          isActive: () => isImportCurrent() && lease.isCurrent(),
          signal: lease.signal,
          onCacheEntryCreated: (storageId, cacheEntry) => {
            uploadOwnedCacheEntries.set(storageId, cacheEntry);
          },
        });
        lease.throwIfRevoked();
        assertImportCurrent();
        const imageSource = readStudioBg3dImageCharacterSource(cached.root);
        if (imageSource) {
          mount ??= "floor";
          attachment = bindStudioBg3dImageCharacterScale(nextAttachmentByStorageId, record.id, attachment);
        }
        const scale = resolveStudioBg3dMetricPlacementScale(sourceFormat === "skp" || imageSource ? attachment : {}, cached);
        const instances = createStudioBg3dImportedInstances(
          record.id, liveModels.length + stagedPlacements.length, scale, cached, mount, placement,
          !params.initialCamera && plannedPlacements.length === 1 ? view => { openingView = view; } : undefined,
        );
        const name = placement?.label ?? studioBg3dPlacementName(record.id, record.name, attachment);
        for (const instance of instances) {
          if (placement?.mutualGaze) gazeActors.set(instance.id, cached);
          stagedPlacements.push(nameNewStudioBg3dCustomModel(instance, name, {
            primitives: liveScene.primitives, customModels: [...liveModels, ...stagedPlacements],
          }));
        }
        if (!seenHashes.has(record.contentHash)) {
          seenHashes.add(record.contentHash);
          stagedBytes += record.byteSize;
        }
      }

      lease.throwIfRevoked();
      assertImportCurrent();
      return {
        nextAttachmentByStorageId, nextStorageIdByAttachment, assertBindingsCurrent,
        placements: faceImportedStagePair(stagedPlacements, gazeActors), records: bindings.map(({ record }) => record),
      };
    },
    ({ nextAttachmentByStorageId, nextStorageIdByAttachment, assertBindingsCurrent, placements, records }) => {
      if (!isImportCurrent()) throw new StudioBg3dStaleModalOperationError();
      assertBindingsCurrent();
      const current = stageImportScene(ctx, params.replacement, plannedPlacements, params.placementIsCurrent, records);
      assertNodeBudget(current, placements.length);
      assertStudioBg3dModelAttachmentAdmission({
        models: current.customModels,
        attachments: nextAttachmentByStorageId,
        candidateAttachments: records.map(({ id }) => {
          const attachment = nextAttachmentByStorageId.get(id);
          if (!attachment) throw new Error("attachment-binding");
          return attachment;
        }),
        maximumAttachments: STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
        maximumCumulativeBytes: current.document.budgets.complexity.maxModelBytes,
      });
      params.replacement?.assertSettingFit?.(ctx, placements);
      const recast = planStageRecast(ctx, params.replacement, placements, nextAttachmentByStorageId, nextStorageIdByAttachment);
      const grip = planImportedStageGrip(ctx, plannedPlacements, placements,
        Boolean(params.placementIsCurrent && !params.replacement && !params.initialCamera));
      const { importedFormats, importedClassifications } = studioBg3dImportedWorkflowMaps(
        records, nextAttachmentByStorageId, plannedSourceFormats,
      );
      commitWithStageModelBindings(ctx, nextAttachmentByStorageId, nextStorageIdByAttachment, () => {
        commitStudioBg3dModelImport(ctx, current, placements, params.initialCamera ?? stageOpeningView(ctx, plannedPlacements, openingView),
          params.replacement ? ctx.physicsRuntimeSourceRef.current : undefined, grip, recast);
      });
      // 장면에 들어간 원본만 기록한다. 모찌와 인물의 표기는 검증된 해시로 구별하고 SKP는 변환 보고서가 맡는다.
      for (const [index, record] of records.entries()) {
        if (!params.aiUse || plannedSourceFormats[index] === "skp") continue;
        const choice = typeof params.aiUse === "function" ? params.aiUse(record) : params.aiUse;
        rememberSessionModelAiUse(nextAttachmentByStorageId.get(record.id), record, choice);
      }
      ctx.setGenericModelSourceFormats(previous => mergeStudioGeneric3dWorkflowMaps(previous, importedFormats));
      if (importedClassifications.size) {
        ctx.setGenericModelClassifications(previous => mergeStudioGeneric3dWorkflowMaps(previous, importedClassifications));
      }
    },
  );

  if (placementResult.status !== "committed" || !isImportCurrent() || importSignal.aborted) return false;
  ctx.setSurfaceSnapStatus?.({
    tone: "info",
    message: "다른 작업 창이 보관함을 사용 중이라 모델을 임시로 열었어요. 원고에 넣을 때 저장을 다시 시도해요.",
  });
  return true;
}
