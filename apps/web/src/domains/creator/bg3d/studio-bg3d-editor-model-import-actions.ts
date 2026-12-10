import { applyStudioBg3dImageCharacterDefaults, readStudioBg3dImageCharacterSource } from "./studio-bg3d-image-character-source";
import { StudioBg3dPersonalMaterialSourceInUseError } from "./studio-bg3d-model-delete-receipt";
import {
  createBgCustomModelInstance,
  StudioBg3dThreeOperationError,
  type BgCustomModelInstance,
} from "../studio-background-3d-model";
import {
  mergeStudioGeneric3dWorkflowMaps,
  normalizeStudioGeneric3dSourceFormat,
} from "../studio-generic-3d-workflow-metadata";

import type { StudioBg3dEditorRecipeHost } from "./studio-bg3d-editor-recipe-run";
import type { Bg3dModelUploadSource } from "./bg3d-model-library";
import type {
  StudioBg3dGlbValidationPolicy,
  StudioBg3dResolvedDeviceQuality,
} from "./studio-bg3d-device-quality";
import { nameNewStudioBg3dCustomModel } from "./studio-bg3d-instance-naming";
import {
  StudioBg3dStaleModalOperationError,
  studioBg3dModalOperationCoordinator,
  type StudioBg3dModalSession,
} from "./studio-bg3d-modal-operation-coordinator";
import {
  createStudioBg3dModelAttachment,
  deleteStoredBg3dModelV12 as deleteStoredBg3dModel,
  getStoredBg3dModelV12 as getStoredBg3dModel,
  importVerifiedBg3dModelsAtomicallyV12 as importVerifiedBg3dModelsAtomically,
  listBg3dModelLibraryEntriesV12 as listBg3dModelLibraryEntries,
  type Bg3dModelImportItem,
  type Bg3dModelLibraryEntry,
  type Bg3dVerifiedStoredRecord,
} from "./studio-bg3d-model-library-loader";
import {
  assertStudioBg3dModelAttachmentAdmission,
  calculateStudioBg3dPlacedModelBytes,
  StudioBg3dModelPlacementAdmissionError,
} from "./studio-bg3d-model-placement-admission";
import {
  combineStudioBg3dImportAiUseStatus,
  describeStudioBg3dImportAiUseNotice,
  hasStudioBg3dImportAiUse,
  readStudioBg3dImportAiUse,
} from "./studio-bg3d-import-ai-use";
import {
  admitAndCacheStudioBg3dModel as admitAndCacheModel,
  bindModelAttachment,
  withStudioGeneric3dWorkflowMetadata,
  type StudioBg3dModelRootCacheEntry as ModelRootCacheEntry,
} from "./studio-bg3d-model-runtime-admission";
import {
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES,
  type StudioBg3dModelAttachment,
  type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import {
  preflightAndDeleteStudioBg3dPersistedModel,
  type StudioBg3dSceneRemovalSuccess,
} from "./studio-bg3d-scene-removal";
import {
  deriveStudioBg3dSessionGlbValidationPolicy as deriveStudioBg3dGlbValidationPolicy,
} from "./studio-bg3d-session-glb-policy";
import { tryPlaceVerifiedSessionMemoryModelsOnStorageDegrade } from "./studio-bg3d-session-model-fallback";
import { linkStudioBg3dSkpPlacement } from "./studio-bg3d-skp-sidecar";
import { placeStudioBg3dCatalogFurniture, resolveStudioBg3dMetricPlacementScale, studioBg3dModelMetricPolicyMessage, type StudioBg3dCatalogMount } from "./studio-bg3d-model-metric-placement";
import { StudioBg3dModelMetricPolicyError } from "./studio-bg3d-model-metric-policy";
import { beginCurrentStudioBg3dSkpImportRun } from "./studio-bg3d-skp-import-run-loader";
import { deleteStudioBg3dModelCacheVariants, deleteStudioBg3dOwnedModelCacheEntry, isStudioBg3dOwnedModelCacheEntry, type StudioBg3dMaterialBackend } from "./studio-bg3d-model-material-variant";
import { prepareStageModelFilesWithVrmSupport } from "./studio-stage-actor-spawner";

import type { BgPrimitive } from "../studio-background-3d-primitives";
import type {
  StudioGeneric3dClassification,
  StudioGeneric3dSourceFormat,
} from "../studio-generic-3d-model-mode";
import type { StudioBg3dDestructiveMutationGuard } from "./studio-bg3d-destructive-mutation-guard";
import type { StudioBg3dImportAiUseNotice, StudioBg3dImportAiUseStatus } from "./studio-bg3d-import-ai-use";
import type { StudioBg3dKtx2Renderer } from "./studio-bg3d-ktx2-renderer-runtime";
import type { StudioBg3dImportProgress } from "./studio-bg3d-model-import";
import type { StudioBg3dSkpImportRun } from "./studio-bg3d-skp-import-run";
import type { StudioBg3dPlacementSessionState } from "./studio-bg3d-placement-session";
import type {
  StudioBg3dCanonicalDocumentMutation,
  StudioBg3dCanonicalDocumentSnapshot,
} from "./useStudioBg3dCanonicalDocumentState";
import type { ChangeEvent, Dispatch, RefObject, SetStateAction } from "react";

/** Authoritative live scene the editor advances between an event and React's next render. */
interface StudioBg3dLiveSceneSnapshotRef {
  current: {
    primitives: BgPrimitive[];
    customModels: BgCustomModelInstance[];
    document: StudioBg3dSceneDocument;
  };
}

/**
 * Every editor local the model-library import/delete actions read, under the exact names the
 * original `StudioBackground3D` body used. Refs stay refs so reads and mutations keep identity.
 */
export interface StudioBg3dModelImportActionsContext {
  readonly attachmentByStorageModelIdRef: RefObject<Map<string, StudioBg3dModelAttachment>>;
  readonly captureInFlightRef: RefObject<boolean>;
  readonly destructiveMutationGuardRef: RefObject<StudioBg3dDestructiveMutationGuard>;
  readonly modalAssetSessionRef: RefObject<StudioBg3dModalSession | null>;
  readonly modelImportAbortRef: RefObject<AbortController | null>;
  readonly modelLoadPendingRef: RefObject<Map<string, Promise<ModelRootCacheEntry>>>;
  readonly modelRootCacheRef: RefObject<Map<string, ModelRootCacheEntry>>;
  readonly physicsRuntimeSourceRef: StudioBg3dLiveSceneSnapshotRef;
  readonly placementSessionRef: RefObject<StudioBg3dPlacementSessionState>;
  readonly sceneRestoreAbortRef: RefObject<AbortController | null>;
  readonly storageModelIdByAttachmentIdRef: RefObject<Map<string, string>>;

  readonly deviceQuality: StudioBg3dResolvedDeviceQuality;
  readonly genericModelClassifications: ReadonlyMap<string, StudioGeneric3dClassification>;
  readonly isRestoringScene: boolean;
  readonly modelRenderer: StudioBg3dKtx2Renderer | null;
  readonly materialBackend?: StudioBg3dMaterialBackend;
  readonly isMaterialBackendCurrent?: () => boolean;
  readonly isSceneEditBlocked?: () => boolean;
  readonly sceneBaseDocument: StudioBg3dSceneDocument;

  readonly setCustomModels: Dispatch<SetStateAction<BgCustomModelInstance[]>>;
  readonly commitImmediateHistoryTransition: StudioBg3dEditorRecipeHost["commitImmediateHistoryTransition"];
  readonly replaceCanonicalDocumentState: (
    mutation: StudioBg3dCanonicalDocumentMutation,
  ) => StudioBg3dCanonicalDocumentSnapshot;
  readonly setDeletingModelId: Dispatch<SetStateAction<string | null>>;
  readonly setError: Dispatch<SetStateAction<string | null>>;
  readonly setGenericModelClassifications: Dispatch<
    SetStateAction<ReadonlyMap<string, StudioGeneric3dClassification>>
  >;
  readonly setGenericModelSourceFormats: Dispatch<
    SetStateAction<ReadonlyMap<string, StudioGeneric3dSourceFormat>>
  >;
  readonly setIsUploadingModel: Dispatch<SetStateAction<boolean>>;
  readonly setModelImportProgress: Dispatch<SetStateAction<StudioBg3dImportProgress | null>>;
  readonly setModelLibrary: Dispatch<SetStateAction<Bg3dModelLibraryEntry[]>>;
  readonly setModelLibraryStatus: Dispatch<
    SetStateAction<"idle" | "loading" | "ready" | "degraded" | "error">
  >;
  readonly setRefTick: Dispatch<SetStateAction<number>>;
  readonly setSelectedIds: Dispatch<SetStateAction<Set<string>>>;
  /** 화면 읽기 프로그램에도 전달되는 상태 안내 줄. 없으면 오류 줄로 대신 보인다. */
  readonly setSurfaceSnapStatus?: (status: StudioBg3dImportAiUseNotice) => void;

  readonly canAdmitSceneNodes: (additionalNodeCount: number) => boolean;
  readonly cancelCustomModelPlacement: (message?: string) => void;
  readonly commitSceneEntityRemoval: (
    plan: StudioBg3dSceneRemovalSuccess,
    options?: { readonly resetHistory?: boolean },
  ) => void;
  readonly invalidateModelThumbnailCaptures: () => Promise<void> | null;
  readonly isModalAssetSessionCurrent: (session: StudioBg3dModalSession) => boolean;
  readonly startModelThumbnailCaptureBatch: (
    records: readonly Bg3dVerifiedStoredRecord[],
    session: StudioBg3dModalSession,
  ) => void;
}

/** The two model-library actions the asset library panel drives, bound to one editor context. */
export interface StudioBg3dModelImportActions {
  readonly importModelFiles: (
    files: readonly File[],
    rights: NonNullable<Bg3dModelImportItem["rights"]>,
    signal?: AbortSignal,
    catalogMount?: StudioBg3dCatalogMount,
  ) => Promise<boolean>;
  readonly handleUploadModelFiles: (
    event: ChangeEvent<HTMLInputElement>,
    rights: NonNullable<Bg3dModelImportItem["rights"]>,
  ) => Promise<void>;
  readonly handleDeleteModelFromLibrary: (id: string) => Promise<void>;
}

// 완료 후 ref가 null이 되어도 이전 요청의 AI 안내·후속 UI 작업이 다시 유효해지지 않게 한다.
const modelImportUiOwners = new WeakMap<StudioBg3dModelImportActionsContext["modelImportAbortRef"], AbortController>();

/**
 * Binds the verified-import and persistent-delete actions to one explicit editor context. Nothing
 * runs until an action is invoked, so both keep the "read the live render scope at event time"
 * semantics the inline handlers had.
 */
export function createStudioBg3dModelImportActions(
  ctx: StudioBg3dModelImportActionsContext,
): StudioBg3dModelImportActions {
  const {
    attachmentByStorageModelIdRef,
    canAdmitSceneNodes,
    cancelCustomModelPlacement,
    captureInFlightRef,
    commitSceneEntityRemoval,
    destructiveMutationGuardRef,
    deviceQuality,
    genericModelClassifications,
    invalidateModelThumbnailCaptures,
    isModalAssetSessionCurrent,
    isRestoringScene,
    modalAssetSessionRef,
    modelImportAbortRef,
    modelLoadPendingRef,
    modelRenderer,
    materialBackend,
    isMaterialBackendCurrent,
    isSceneEditBlocked,
    modelRootCacheRef,
    physicsRuntimeSourceRef,
    replaceCanonicalDocumentState,
    placementSessionRef,
    sceneBaseDocument,
    sceneRestoreAbortRef,
    setDeletingModelId,
    setError,
    setGenericModelClassifications,
    setGenericModelSourceFormats,
    setIsUploadingModel,
    setModelImportProgress,
    setModelLibrary,
    setModelLibraryStatus,
    setRefTick,
    setSelectedIds,
    setSurfaceSnapStatus,
    startModelThumbnailCaptureBatch,
    storageModelIdByAttachmentIdRef,
  } = ctx;

  async function handleUploadModelFiles(
    event: ChangeEvent<HTMLInputElement>,
    rights: NonNullable<Bg3dModelImportItem["rights"]>,
  ) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = ""; // StudioVrmPoser.tsx handleFileChange와 동일 — 같은 파일 재선택 허용
    await importModelFiles(files, rights);
  }

  async function importModelFiles(
    rawFiles: readonly File[],
    rights: NonNullable<Bg3dModelImportItem["rights"]>,
    signal?: AbortSignal,
    catalogMount?: StudioBg3dCatalogMount,
  ): Promise<boolean> {
    if (rawFiles.length === 0 || signal?.aborted || isSceneEditBlocked?.() || isMaterialBackendCurrent?.() === false) return false;
    const { files, hadVrm } = await prepareStageModelFilesWithVrmSupport(rawFiles);
    if (isSceneEditBlocked?.()) return false;
    if (placementSessionRef.current.phase === "preview") cancelCustomModelPlacement();
    const session = modalAssetSessionRef.current;
    if (!session || !isModalAssetSessionCurrent(session)) return false;

    // A new import supersedes only thumbnail post-processing. Verified model import itself proceeds
    // even while another non-thumbnail capture owns the renderer and may leave placeholders.
    invalidateModelThumbnailCaptures();
    modelImportAbortRef.current?.abort();
    const importController = new AbortController();
    const abortImport = () => importController.abort();
    signal?.addEventListener("abort", abortImport, { once: true });
    modelImportAbortRef.current = importController;
    modelImportUiOwners.set(modelImportAbortRef, importController);
    const ownsImportUi = () => modelImportUiOwners.get(modelImportAbortRef) === importController
      && isModalAssetSessionCurrent(session);
    const isImportCurrent = () => ownsImportUi() && !isSceneEditBlocked?.() && isMaterialBackendCurrent?.() !== false
      && !importController.signal.aborted && signal?.aborted !== true;
    const assertImportCurrent = () => {
      if (!isImportCurrent()) throw new StudioBg3dStaleModalOperationError();
    };
    setIsUploadingModel(true);
    setError(null);
    const uploadOwnedCacheEntries = new Map<string, ModelRootCacheEntry>();
    let uploadCommitted = false;
    let libraryImported = false;
    let thumbnailCandidates: readonly Bg3dVerifiedStoredRecord[] = [];
    let plannedSourceFormats: readonly StudioGeneric3dSourceFormat[] = [];
    // .skp 가져오기만 변환 보고서·단위 확인 화면과 이어진다(다른 형식은 이 모듈을 불러오지도 않는다).
    let skpRun: StudioBg3dSkpImportRun | null = null;
    let plannedSkpSourcePaths: readonly (string | null)[] = [];
    let skpFailureMessage: string | null = null;
    // 가져오기 권리 폼의 AI 사용 표기. 라이브러리 레코드가 담을 수 없어 메타데이터 저장소에 따로 남기고, 결과는 숨기지 않고 알린다.
    // 저장은 장면 반영·썸네일 시작이 끝난 뒤에 한다(저장이 느려도 가져오기가 멈추지 않는다). .skp 는 변환 보고서와 같은 기록이라
    // 마무리(complete)가 저장하고 그 결과를 돌려준다.
    const importAiUse = readStudioBg3dImportAiUse(rights);
    let skpAiUseStatus: StudioBg3dImportAiUseStatus = "skipped";
    let modelImportRuntime: typeof import("./studio-bg3d-model-import") | null = null;
    let fallbackPolicy: StudioBg3dGlbValidationPolicy | null = null;
    let canonicalInputsForSessionFallback: readonly Bg3dModelUploadSource[] | null = null;
    let sessionFallbackUsed = false;
    const cleanupUncommittedUploadCache = () => {
      const liveStorageIds = new Set(
        physicsRuntimeSourceRef.current.customModels.map((model) => model.modelId),
      );
      for (const [storageId, ownedEntry] of uploadOwnedCacheEntries) {
        if (liveStorageIds.has(storageId)) continue;
        if (!isStudioBg3dOwnedModelCacheEntry(modelRootCacheRef.current, storageId, ownedEntry)) continue;
        ownedEntry.dispose();
        deleteStudioBg3dOwnedModelCacheEntry(modelRootCacheRef.current, storageId, ownedEntry);
      }
      uploadOwnedCacheEntries.clear();
    };
    /** AI 사용 표기를 저장하고(.skp 가 아닌 소재) 결과를 상태 줄로 알린다. 던지지 않는다. */
    const saveAndAnnounceImportAiUse = async (): Promise<void> => {
      if (!isImportCurrent()) return;
      let status = skpAiUseStatus;
      const plainRecords = hasStudioBg3dImportAiUse(importAiUse)
        ? thumbnailCandidates.filter((_, index) => plannedSkpSourcePaths[index] == null)
        : [];
      if (plainRecords.length > 0) {
        try {
          // 저장 본체는 asset-metadata(zod)를 끌어오므로 AI 답이 있을 때만 불러온다.
          const { persistStudioBg3dImportedAiUse } = await import("./studio-bg3d-import-asset-metadata");
          if (!isImportCurrent()) return;
          status = combineStudioBg3dImportAiUseStatus(
            status,
            await persistStudioBg3dImportedAiUse(plainRecords, importAiUse, { signal: importController.signal }),
          );
        } catch {
          status = combineStudioBg3dImportAiUseStatus(status, "failed");
        }
      }
      const notice = describeStudioBg3dImportAiUseNotice(status);
      if (!notice || !isImportCurrent()) return;
      if (setSurfaceSnapStatus) setSurfaceSnapStatus(notice);
      else setError(notice.message);
    };
    try {
      const policy = deriveStudioBg3dGlbValidationPolicy(sceneBaseDocument, deviceQuality);
      fallbackPolicy = policy;
      modelImportRuntime = await import("./studio-bg3d-model-import");
      const loadedModelImportRuntime = modelImportRuntime;
      if (!isImportCurrent()) throw new StudioBg3dStaleModalOperationError();
      if (importController.signal.aborted) {
        throw new modelImportRuntime.StudioBg3dModelImportError("aborted");
      }
      const importPlan = modelImportRuntime.planStudioBg3dModelImports(files, { profile: policy.profile });
      if (!canAdmitSceneNodes(importPlan.items.length)) {
        throw new modelImportRuntime.StudioBg3dModelImportError("node-budget-exceeded");
      }
      const hasSelectedMtl = [...importPlan.resources.keys()].some((path) =>
        path.toLocaleLowerCase("en-US").endsWith(".mtl")
      );
      plannedSourceFormats = Object.freeze(importPlan.items.map((item) => {
        if (item.format === "obj") return hasSelectedMtl ? "obj-mtl" : "obj";
        // STUDIO_GENERIC_3D_SOURCE_FORMATS가 임포트 1차 포맷 9종을 전부 포함하게
        // 확장됐으므로, 나머지 포맷은 원래 포맷 그대로 보존한다. 이전에는 열거에
        // 없어 전부 "glb"로 뭉개졌다 (감사 §8-4). glb/gltf/obj의 기존 결과는 동일하다.
        return item.format;
      }));
      plannedSkpSourcePaths = Object.freeze(
        importPlan.items.map((item) => (item.format === "skp" ? item.primaryPath : null)),
      );
      if (plannedSkpSourcePaths.some((path) => path !== null)) {
        skpRun = await beginCurrentStudioBg3dSkpImportRun(() => isImportCurrent() && !importController.signal.aborted);
        assertImportCurrent();
      }
      const canonicalInputs = await modelImportRuntime.convertStudioBg3dModelFilesToGlb(files, {
        executionBackend: "worker",
        profile: policy.profile,
        budgets: policy.budgets,
        signal: importController.signal,
        skp: skpRun?.options,
        onProgress: (progress) => {
          studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
            if (isImportCurrent() && !importController.signal.aborted) setModelImportProgress(progress);
          });
        },
      });
      canonicalInputsForSessionFallback = canonicalInputs;
      if (!isImportCurrent()) throw new StudioBg3dStaleModalOperationError();
      const imported = await importVerifiedBg3dModelsAtomically(
        canonicalInputs.map((file) => ({ file, rights, ingress: { kind: "user-file" as const, modelFileExport: "allowed" as const } })),
        {
          executionBackend: "worker",
          profile: policy.profile,
          budgets: policy.budgets,
          signal: importController.signal,
        },
      );
      // 검증 저장이 끝난 자료는 보존하되 취소 뒤에는 장면 배치와 후속 UI 작업을 시작하지 않는다.
      libraryImported = true;
      assertImportCurrent();
      const saved: Bg3dVerifiedStoredRecord[] = [];
      for (const importedRecord of imported) {
        if (!isImportCurrent()) {
          throw new StudioBg3dStaleModalOperationError();
        }
        const storedRecord = await getStoredBg3dModel(importedRecord.id);
        assertImportCurrent();
        if (
          !storedRecord ||
          storedRecord.contentHash !== importedRecord.contentHash ||
          storedRecord.byteSize !== importedRecord.byteSize
        ) {
          throw new Error("stored-record-mismatch");
        }
        saved.push(storedRecord);
      }
      await studioBg3dModalOperationCoordinator.runSceneMutation(
        session,
        async (lease) => {
          lease.throwIfRevoked();
          assertImportCurrent();
          const libraryEntries = await listBg3dModelLibraryEntries();
          lease.throwIfRevoked();
          assertImportCurrent();
          const liveScene = physicsRuntimeSourceRef.current;
          const liveModels = liveScene.customModels;
          const nodeLimit = Math.min(
            STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES,
            liveScene.document.budgets.complexity.maxNodes,
          );
          if (liveScene.primitives.length + liveModels.length > nodeLimit - saved.length) {
            throw new loadedModelImportRuntime.StudioBg3dModelImportError("node-budget-exceeded");
          }
          assertStudioBg3dModelAttachmentAdmission({
            models: liveModels,
            attachments: attachmentByStorageModelIdRef.current,
            candidateAttachments: saved.map((record) => ({
              hash: record.contentHash,
              byteSize: record.byteSize,
            })),
            maximumAttachments: STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
            maximumCumulativeBytes: liveScene.document.budgets.complexity.maxModelBytes,
          });
          const stagedAttachments = new Map<string, StudioBg3dModelAttachment>();
          const stagedPlacements: BgCustomModelInstance[] = [];
          let cumulativeUsedBytes = calculateStudioBg3dPlacedModelBytes(
            liveModels,
            attachmentByStorageModelIdRef.current,
          );
          const countedHashes = new Set(
            liveModels.flatMap((model) => {
              const attachment = attachmentByStorageModelIdRef.current.get(model.modelId);
              return attachment ? [attachment.hash] : [];
            }),
          );
          for (let index = 0; index < saved.length; index += 1) {
            const record = saved[index]!;
            const existing = attachmentByStorageModelIdRef.current.get(record.id);
            const sourceFormat =
              normalizeStudioGeneric3dSourceFormat(plannedSourceFormats[index] ?? "glb") ?? "glb";
            const modelAttachment = existing ?? await createStudioBg3dModelAttachment(record);
            lease.throwIfRevoked();
            assertImportCurrent();
            const workflowAttachment = withStudioGeneric3dWorkflowMetadata(
              modelAttachment,
              {
                sourceFormat,
                classification: genericModelClassifications.get(record.id) ?? null,
              },
            );
            let mount = sourceFormat === "glb" ? catalogMount : undefined;
            let attachment: StudioBg3dModelAttachment = sourceFormat === "skp" || (mount && !existing)
              ? { ...workflowAttachment, metricPolicy: "authored-metres" } : workflowAttachment;
            const cached = await admitAndCacheModel({
              record,
              document: sceneBaseDocument,
              quality: deviceQuality,
              cumulativeUsedBytes,
              renderer: modelRenderer, materialBackend,
              cache: modelRootCacheRef.current,
              pending: modelLoadPendingRef.current,
              isActive: () => isImportCurrent() && lease.isCurrent(),
              signal: lease.signal,
              onCacheEntryCreated: (storageId, cacheEntry) => {
                uploadOwnedCacheEntries.set(storageId, cacheEntry);
              },
            });
            // 취소를 무시한 decoder가 늦게 끝나도 소유 캐시 정리 전에 장면으로 전달하지 않는다.
            lease.throwIfRevoked();
            assertImportCurrent();
            const imageSource = readStudioBg3dImageCharacterSource(cached.root);
            if (imageSource) { mount ??= "floor"; attachment = { ...attachment, metricPolicy: "authored-metres" }; }
            const instance = createBgCustomModelInstance(record.id, liveModels.length + index,
              resolveStudioBg3dMetricPlacementScale(sourceFormat === "skp" || imageSource ? attachment : {}, cached));
            const placedRaw = linkStudioBg3dSkpPlacement(
              applyStudioBg3dImageCharacterDefaults(mount ? placeStudioBg3dCatalogFurniture(instance, cached, mount) : instance, cached.root),
              plannedSkpSourcePaths[index] == null ? null : { contentHash: record.contentHash, name: record.name },
            );
            stagedPlacements.push(nameNewStudioBg3dCustomModel(placedRaw, record.name, {
              primitives: liveScene.primitives,
              customModels: [...liveModels, ...stagedPlacements],
            }));
            stagedAttachments.set(record.id, attachment);
            if (!countedHashes.has(record.contentHash)) {
              countedHashes.add(record.contentHash);
              cumulativeUsedBytes += record.byteSize;
            }
          }

          // 모든 업로드가 검증·파싱된 뒤에 임시 Map에서 충돌까지 검사하고, 그 다음에만 실제 매핑과
          // 배치 배열을 한 번에 commit한다.
          const nextAttachmentByStorageId = new Map(attachmentByStorageModelIdRef.current);
          const nextStorageIdByAttachment = new Map(storageModelIdByAttachmentIdRef.current);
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
          return {
            libraryEntries,
            nextAttachmentByStorageId,
            nextStorageIdByAttachment,
            placements: stagedPlacements,
          };
        },
        ({
          libraryEntries,
          nextAttachmentByStorageId,
          nextStorageIdByAttachment,
          placements,
        }) => {
          if (!isImportCurrent()) throw new StudioBg3dStaleModalOperationError();
          const current = physicsRuntimeSourceRef.current;
          const nodeLimit = Math.min(
            STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES,
            current.document.budgets.complexity.maxNodes,
          );
          if (current.primitives.length + current.customModels.length > nodeLimit - placements.length) {
            throw new loadedModelImportRuntime.StudioBg3dModelImportError("node-budget-exceeded");
          }
          const candidateAttachments = placements.map((placement) => {
            const attachment = nextAttachmentByStorageId.get(placement.modelId);
            if (!attachment) throw new Error("attachment-binding");
            return attachment;
          });
          assertStudioBg3dModelAttachmentAdmission({
            models: current.customModels,
            attachments: nextAttachmentByStorageId,
            candidateAttachments,
            maximumAttachments: STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
            maximumCumulativeBytes: current.document.budgets.complexity.maxModelBytes,
          });
          attachmentByStorageModelIdRef.current.clear();
          storageModelIdByAttachmentIdRef.current.clear();
          for (const [id, attachment] of nextAttachmentByStorageId) {
            attachmentByStorageModelIdRef.current.set(id, attachment);
          }
          for (const [attachmentId, id] of nextStorageIdByAttachment) {
            storageModelIdByAttachmentIdRef.current.set(attachmentId, id);
          }
          setModelLibrary(libraryEntries);
          const importedFormats = new Map<string, StudioGeneric3dSourceFormat>();
          for (let index = 0; index < saved.length; index += 1) {
            importedFormats.set(
              saved[index]!.id,
              normalizeStudioGeneric3dSourceFormat(plannedSourceFormats[index] ?? "glb") ?? "glb",
            );
          }
          setGenericModelSourceFormats((previous) =>
            mergeStudioGeneric3dWorkflowMaps(previous, importedFormats),
          );
          if (hadVrm) {
            const characterMap = new Map<string, StudioGeneric3dClassification>();
            for (const record of saved) characterMap.set(record.id, "character");
            setGenericModelClassifications((previous) =>
              mergeStudioGeneric3dWorkflowMaps(previous, characterMap),
            );
          }
          if (placements.length > 0) {
            const nextCustomModels = [...current.customModels, ...placements];
            ctx.commitImmediateHistoryTransition(current.primitives, nextCustomModels, current.document, current, {
              commandId: "studio.bg3d.model.import", label: "3D 모델 가져오기", source: "menu",
            });
            replaceCanonicalDocumentState({ customModels: nextCustomModels });
            setSelectedIds(new Set([placements[placements.length - 1].id]));
            setRefTick((n) => n + 1);
          }
          uploadCommitted = true;
        },
      );
      thumbnailCandidates = saved;
    } catch (importFailure) {
      // 저장은 atomic import가 책임지고, 화면 배치는 별도 all-or-none이다. 이번 시도에서 처음 로드한
      // 캐시만 되돌려 기존 장면 인스턴스가 공유 중인 자원은 건드리지 않는다.
      if (!ownsImportUi() || isMaterialBackendCurrent?.() === false) return false;
      if (importController.signal.aborted || signal?.aborted) {
        skpFailureMessage = libraryImported
          ? "3D 모델 가져오기를 취소해 장면에 배치하지 않았어요. 검증·저장된 모델은 보관함에 남아 있어요."
          : "3D 모델 가져오기를 취소했어요. 장면과 라이브러리는 변경하지 않았어요.";
        setError(skpFailureMessage);
        return false;
      }
      const fallbackPlaced = fallbackPolicy && await tryPlaceVerifiedSessionMemoryModelsOnStorageDegrade({
        ctx,
        cause: importFailure,
        canonicalInputs: canonicalInputsForSessionFallback,
        rights,
        policy: fallbackPolicy,
        session,
        importSignal: importController.signal,
        plannedSourceFormats,
        catalogMount,
        isImportCurrent,
        uploadOwnedCacheEntries,
      }).catch((error: unknown) => {
        if (!isImportCurrent()) return false;
        throw error;
      });
      if (!isImportCurrent()) return false;
      if (fallbackPlaced) {
        uploadCommitted = true;
        sessionFallbackUsed = true;
        setError(null);
      } else {
      skpFailureMessage =
        modelImportRuntime && importFailure instanceof modelImportRuntime.StudioBg3dModelImportError
          ? importFailure.message
          : importFailure instanceof StudioBg3dModelMetricPolicyError
            ? studioBg3dModelMetricPolicyMessage()
          : importFailure instanceof StudioBg3dModelPlacementAdmissionError
            ? importFailure.message
          : importFailure instanceof StudioBg3dThreeOperationError
            ? importFailure.message
          : importController.signal.aborted
            ? "3D 모델 가져오기를 취소했어요. 장면과 라이브러리는 변경하지 않았어요."
            : "선택한 모델 중 하나가 변환·안전 검사 또는 기기 복잡도 기준을 통과하지 못해 아무 모델도 배치하지 않았어요.";
      setError(skpFailureMessage);
      try {
        const entries = await listBg3dModelLibraryEntries();
        studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
          if (isImportCurrent()) setModelLibrary(entries);
        });
      } catch {
        studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
          if (isImportCurrent()) setModelLibraryStatus("error");
        });
      }
      }
    } finally {
      signal?.removeEventListener("abort", abortImport);
      if (!uploadCommitted) cleanupUncommittedUploadCache();
      if (modelImportAbortRef.current === importController) {
        modelImportAbortRef.current = null;
        studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
          // backend가 폐기돼도 후속 요청이 없는 자기 작업의 busy 표시는 정리한다.
          if (ownsImportUi()) { setModelImportProgress(null); setIsUploadingModel(false); }
        });
      }
      skpAiUseStatus = (await skpRun?.complete(
        !isModalAssetSessionCurrent(session)
          ? { status: "abandoned" }
          : uploadCommitted
            ? {
              status: "imported",
              records: thumbnailCandidates,
              sourcePaths: plannedSkpSourcePaths,
              aiUse: importAiUse,
              signal: importController.signal,
            }
            : {
              status: "failed",
              reason: skpFailureMessage ?? "편집 상태가 바뀌어 모델을 장면에 배치하지 않았어요.",
            },
      )) ?? "skipped";
    }
    if (uploadCommitted && thumbnailCandidates.length > 0 && isImportCurrent()) {
      startModelThumbnailCaptureBatch(thumbnailCandidates, session);
    }
    if (uploadCommitted && !sessionFallbackUsed) await saveAndAnnounceImportAiUse();
    return uploadCommitted;

  }
  async function handleDeleteModelFromLibrary(id: string) {
    const session = modalAssetSessionRef.current;
    if (!session || !isModalAssetSessionCurrent(session) || isSceneEditBlocked?.()) return;
    if (isRestoringScene || sceneRestoreAbortRef.current !== null) {
      setError("장면을 복원하는 중에는 모델을 삭제할 수 없어요. 복원이 끝난 뒤 다시 시도해 주세요.");
      return;
    }
    if (modelImportAbortRef.current !== null) {
      setError("모델을 가져오는 중이에요. 가져오기가 끝난 뒤 삭제해 주세요.");
      return;
    }
    if (placementSessionRef.current.phase === "preview") cancelCustomModelPlacement();
    try {
      const thumbnailLeaseReleased = invalidateModelThumbnailCaptures();
      if (thumbnailLeaseReleased) await thumbnailLeaseReleased;
    } catch {
      if (isModalAssetSessionCurrent(session)) {
        setError("모델 미리보기 작업을 정리하지 못해 삭제를 시작하지 않았어요. 다시 시도해 주세요.");
      }
      return;
    }
    if (!isModalAssetSessionCurrent(session) || isSceneEditBlocked?.()) return;
    if (captureInFlightRef.current || sceneRestoreAbortRef.current !== null) {
      setError("렌더링 또는 장면 복원이 진행 중이에요. 작업이 끝난 뒤 삭제해 주세요.");
      return;
    }
    const destructiveLease = destructiveMutationGuardRef.current.begin();
    if (!destructiveLease) {
      setError("다른 변경 작업이 진행 중이라 삭제를 시작하지 않았어요. 잠시 후 다시 시도해 주세요.");
      return;
    }
    let removalPreflightFailed: string | null = null;
    let deletionCommitted = false;
    setDeletingModelId(id);
    setError(null);
    try {
      const mutation = await studioBg3dModalOperationCoordinator.runSceneMutation(
        session,
        async (lease) => {
          lease.throwIfRevoked();
          const attachment = attachmentByStorageModelIdRef.current.get(id);
          const plan = await preflightAndDeleteStudioBg3dPersistedModel({
            snapshot: physicsRuntimeSourceRef.current,
            storageModelId: id,
            ...(attachment ? { attachmentId: attachment.id } : {}),
            deletePersistedModel: (storageModelId) =>
              deleteStoredBg3dModel(storageModelId, { signal: lease.signal }),
          });
          if (!plan.ok) {
            removalPreflightFailed = plan.reason === "material-source-in-use" ? "다른 표면에서 이 원본의 재질을 사용하고 있어 삭제하지 않았어요. 해당 표면의 재질을 먼저 바꿔 주세요." : "자식 객체의 월드 변환을 보존할 수 없어 모델 원본 삭제를 시작하지 않았어요.";
            throw new Error("scene-removal-preflight-failed");
          }
          deletionCommitted = true;
          return { attachment, plan };
        },
        ({ attachment, plan }) => {
          // Persistence already committed: do not depend on a second storage read to remove the row.
          setModelLibrary((current) => current.filter((entry) => entry.id !== id));
          setModelLibraryStatus("ready");
          commitSceneEntityRemoval(plan, { resetHistory: true });
          attachmentByStorageModelIdRef.current.delete(id);
          if (attachment) storageModelIdByAttachmentIdRef.current.delete(attachment.id);
          const cacheEntries = deleteStudioBg3dModelCacheVariants(modelRootCacheRef.current, id);
          if (cacheEntries.length) {
            let disposed = false;
            let frame = 0;
            let fallback: ReturnType<typeof setTimeout> | null = null;
            const dispose = () => {
              if (disposed) return;
              disposed = true;
              if (frame !== 0) cancelAnimationFrame(frame);
              if (fallback !== null) clearTimeout(fallback);
              for (const cacheEntry of cacheEntries) {
                try { cacheEntry.dispose(); }
                catch { setError("모델 원본 삭제는 완료했지만 화면 자원을 모두 정리하지 못했어요."); }
              }
            };
            // Prefer the next frame so the active render can release references,
            // but guarantee disposal when background-tab rAF is heavily throttled.
            frame = requestAnimationFrame(dispose);
            fallback = setTimeout(dispose, 250);
          }
          setSelectedIds((current) => new Set(
            [...current].filter((entityId) => !plan.removedEntityIds.has(entityId)),
          ));
          setGenericModelSourceFormats((previous) => {
            if (!previous.has(id)) return previous;
            const next = new Map(previous);
            next.delete(id);
            return next;
          });
          setGenericModelClassifications((previous) => {
            if (!previous.has(id)) return previous;
            const next = new Map(previous);
            next.delete(id);
            return next;
          });
          setRefTick((n) => n + 1);
        },
        { timeoutMs: 10 * 60_000, authoritativePersistence: true },
      );
      if (mutation.status === "stale") return;
      try {
        const entries = await listBg3dModelLibraryEntries();
        studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
          setModelLibrary(entries);
          setModelLibraryStatus("ready");
        });
      } catch {
        studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
          setModelLibraryStatus("degraded");
          setError("3D 모델 원본 삭제는 완료했지만 보관함 목록을 새로고침하지 못했어요. 보관함을 다시 열어 주세요.");
        });
      }
    } catch (cause) {
      if (!isModalAssetSessionCurrent(session)) return;
      if (deletionCommitted) {
        setModelLibrary((current) => current.filter((entry) => entry.id !== id));
        setModelLibraryStatus("degraded");
      }
      setError(cause instanceof StudioBg3dPersonalMaterialSourceInUseError ? cause.message : removalPreflightFailed
        ? removalPreflightFailed
        : deletionCommitted
          ? "3D 모델 원본은 삭제했지만 장면 동기화를 완료하지 못했어요. 보관함을 다시 열어 상태를 확인해 주세요."
          : "3D 모델을 삭제하지 못했어요. 원본을 유지했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      destructiveMutationGuardRef.current.finish(destructiveLease);
      studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => setDeletingModelId(null));
    }
  }

  return { handleDeleteModelFromLibrary, handleUploadModelFiles, importModelFiles };
}
