import { applyStudioBg3dImageCharacterDefaults, readStudioBg3dImageCharacterSource } from "./studio-bg3d-image-character-source";
import {
  createBgCustomModelInstance,
  type BgCustomModelInstance,
} from "../studio-background-3d-model";
import { isStudioLocalDatabaseSoftDegradeError } from "../studio-local-database-ownership";
import {
  mergeStudioGeneric3dWorkflowMaps,
  normalizeStudioGeneric3dSourceFormat,
} from "../studio-generic-3d-workflow-metadata";

import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import { nameNewStudioBg3dCustomModel } from "./studio-bg3d-instance-naming";
import type { Bg3dModelUploadSource } from "./bg3d-model-library";
import type { StudioBg3dGlbValidationPolicy } from "./studio-bg3d-device-quality";
import {
  createStudioBg3dModelAttachment, type Bg3dModelImportItem,
  type Bg3dVerifiedStoredRecord,
} from "./studio-bg3d-model-library-loader";
import {
  placeStudioBg3dCatalogFurniture,
  resolveStudioBg3dMetricPlacementScale,
  type StudioBg3dCatalogMount,
} from "./studio-bg3d-model-metric-placement";
import {
  assertStudioBg3dModelAttachmentAdmission,
  calculateStudioBg3dPlacedModelBytes,
} from "./studio-bg3d-model-placement-admission";
import {
  admitAndCacheStudioBg3dModel as admitAndCacheModel,
  bindModelAttachment,
  withStudioGeneric3dWorkflowMetadata,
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
  type StudioBg3dModelAttachment,
} from "./studio-bg3d-scene-document";
import type { StudioGeneric3dSourceFormat } from "../studio-generic-3d-model-mode";

export interface SessionFallbackPlacementParams {
  readonly ctx: Pick<
    StudioBg3dModelImportActionsContext,
    | "attachmentByStorageModelIdRef"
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
    | "setRefTick"
    | "setSelectedIds"
    | "setSurfaceSnapStatus"
    | "storageModelIdByAttachmentIdRef"
  >;
  readonly cause: unknown;
  readonly canonicalInputs: readonly Bg3dModelUploadSource[] | null;
  readonly rights: NonNullable<Bg3dModelImportItem["rights"]>;
  readonly policy: StudioBg3dGlbValidationPolicy;
  readonly session: StudioBg3dModalSession;
  readonly importSignal: AbortSignal;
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
  for (const file of canonicalInputs) {
    assertImportCurrent();
    const record = await libraryModule.prepareVerifiedBg3dModelRecord(
      { file, rights, ingress: { kind: "user-file" as const, modelFileExport: "allowed" as const } },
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
      const liveScene = ctx.physicsRuntimeSourceRef.current;
      const liveModels = liveScene.customModels;
      const nodeLimit = Math.min(
        STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES,
        liveScene.document.budgets.complexity.maxNodes,
      );
      if (liveScene.primitives.length + liveModels.length > nodeLimit - saved.length) {
        throw new Error("node-budget-exceeded");
      }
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

      const stagedAttachments = new Map<string, StudioBg3dModelAttachment>();
      const stagedPlacements: BgCustomModelInstance[] = [];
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

      for (let index = 0; index < saved.length; index += 1) {
        const record = saved[index]!;
        const existing = ctx.attachmentByStorageModelIdRef.current.get(record.id);
        const sourceFormat =
          normalizeStudioGeneric3dSourceFormat(plannedSourceFormats[index] ?? "glb") ?? "glb";
        const baseAttachment = existing ?? await createStudioBg3dModelAttachment(record);
        lease.throwIfRevoked();
        assertImportCurrent();
        const workflowAttachment = withStudioGeneric3dWorkflowMetadata(baseAttachment, {
          sourceFormat,
          classification: ctx.genericModelClassifications.get(record.id) ?? null,
        });
        let mount = sourceFormat === "glb" ? catalogMount : undefined;
        let attachment: StudioBg3dModelAttachment =
          sourceFormat === "skp" || (mount && !existing)
            ? { ...workflowAttachment, metricPolicy: "authored-metres" }
            : workflowAttachment;

        const cached = await admitAndCacheModel({
          record,
          document: ctx.sceneBaseDocument,
          quality: ctx.deviceQuality,
          cumulativeUsedBytes: stagedBytes,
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
        if (imageSource) { mount ??= "floor"; attachment = { ...attachment, metricPolicy: "authored-metres" }; }
        const instance = createBgCustomModelInstance(
          record.id,
          liveModels.length + index,
          resolveStudioBg3dMetricPlacementScale(sourceFormat === "skp" || imageSource ? attachment : {}, cached),
        );
        const placedRaw = applyStudioBg3dImageCharacterDefaults(mount ? placeStudioBg3dCatalogFurniture(instance, cached, mount) : instance, cached.root);
        stagedPlacements.push(nameNewStudioBg3dCustomModel(placedRaw, record.name, {
          primitives: liveScene.primitives,
          customModels: [...liveModels, ...stagedPlacements],
        }));
        stagedAttachments.set(record.id, attachment);
        if (!seenHashes.has(record.contentHash)) {
          seenHashes.add(record.contentHash);
          stagedBytes += record.byteSize;
        }
      }

      const nextAttachmentByStorageId = new Map(ctx.attachmentByStorageModelIdRef.current);
      const nextStorageIdByAttachment = new Map(ctx.storageModelIdByAttachmentIdRef.current);
      for (const record of saved) {
        const attachment = stagedAttachments.get(record.id);
        if (!attachment || !bindModelAttachment({
          attachmentByStorageModelId: nextAttachmentByStorageId,
          storageModelIdByAttachmentId: nextStorageIdByAttachment,
        }, record, attachment)) {
          throw new Error("attachment-binding");
        }
      }
      lease.throwIfRevoked();
      assertImportCurrent();
      return { nextAttachmentByStorageId, nextStorageIdByAttachment, placements: stagedPlacements };
    },
    ({ nextAttachmentByStorageId, nextStorageIdByAttachment, placements }) => {
      if (!isImportCurrent()) throw new StudioBg3dStaleModalOperationError();
      const current = ctx.physicsRuntimeSourceRef.current;
      const nodeLimit = Math.min(
        STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES,
        current.document.budgets.complexity.maxNodes,
      );
      if (current.primitives.length + current.customModels.length > nodeLimit - placements.length) {
        throw new Error("node-budget-exceeded");
      }
      assertStudioBg3dModelAttachmentAdmission({
        models: current.customModels,
        attachments: nextAttachmentByStorageId,
        candidateAttachments: placements.map((placement) => {
          const attachment = nextAttachmentByStorageId.get(placement.modelId);
          if (!attachment) throw new Error("attachment-binding");
          return attachment;
        }),
        maximumAttachments: STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
        maximumCumulativeBytes: current.document.budgets.complexity.maxModelBytes,
      });
      ctx.attachmentByStorageModelIdRef.current.clear();
      ctx.storageModelIdByAttachmentIdRef.current.clear();
      for (const [id, attachment] of nextAttachmentByStorageId) {
        ctx.attachmentByStorageModelIdRef.current.set(id, attachment);
      }
      for (const [attachmentId, id] of nextStorageIdByAttachment) {
        ctx.storageModelIdByAttachmentIdRef.current.set(attachmentId, id);
      }
      const importedFormats = new Map<string, StudioGeneric3dSourceFormat>();
      for (let index = 0; index < saved.length; index += 1) {
        importedFormats.set(
          saved[index]!.id,
          normalizeStudioGeneric3dSourceFormat(plannedSourceFormats[index] ?? "glb") ?? "glb",
        );
      }
      ctx.setGenericModelSourceFormats((previous) =>
        mergeStudioGeneric3dWorkflowMaps(previous, importedFormats),
      );
      if (placements.length > 0) {
        const nextCustomModels = [...current.customModels, ...placements];
        ctx.commitImmediateHistoryTransition(
          current.primitives,
          nextCustomModels,
          current.document,
          current,
          { commandId: "studio.bg3d.model.import", label: "3D 모델 가져오기", source: "menu" },
        );
        ctx.replaceCanonicalDocumentState({ customModels: nextCustomModels });
        ctx.setSelectedIds(new Set([placements[placements.length - 1]!.id]));
        ctx.setRefTick((n) => n + 1);
      }
    },
  );

  if (placementResult.status !== "committed" || !isImportCurrent() || importSignal.aborted) return false;
  ctx.setSurfaceSnapStatus?.({
    tone: "info",
    message: "다른 작업 창이 저장소를 사용 중이라 이번 3D 장면(메모리)에만 배치했어요.",
  });
  return true;
}
