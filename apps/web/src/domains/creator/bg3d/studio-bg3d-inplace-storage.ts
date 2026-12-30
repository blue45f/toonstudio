import { Scene3dInplaceError } from "../scene-3d/core-runtime/integration/scene3d-inplace-contract";
import { loadStudioBg3dModelLibraryModule } from "./studio-bg3d-model-library-loader";
import {
  admitAndCacheStudioBg3dModel,
  bindModelAttachment,
  withStudioGeneric3dWorkflowMetadata,
} from "./studio-bg3d-model-runtime-admission";
import {
  mergeStudioGeneric3dWorkflowMaps,
  parseStudioGeneric3dWorkflowMetadata,
} from "../workspace/generic-3d-workflow-metadata";
import {
  assertStudioBg3dModelAttachmentAdmission,
  calculateStudioBg3dPlacedModelBytes,
} from "./studio-bg3d-model-placement-admission";
import { deriveStudioBg3dSessionGlbValidationPolicy } from "./studio-bg3d-session-glb-policy";
import { studioBg3dModalOperationCoordinator } from "./studio-bg3d-modal-operation-coordinator";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { tryAdaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS } from "./studio-bg3d-scene-document";
import { resolveStudioBg3dModelExportProvenance, assertStudioBg3dModelExportReceiptCurrent } from "./studio-bg3d-model-export-provenance";
import { fingerprintStudioBg3dModelSourceRestriction, readStudioBg3dEffectiveModelSourceRestriction } from "./studio-bg3d-model-source-restriction";
import type {
  Scene3dInplacePrepared,
  Scene3dInplaceSelection,
} from "../scene-3d/core-runtime/integration/scene3d-inplace-controller";
import type { SpecialistArtifact } from "../scene-3d/core-runtime/specialists/specialist-contract";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import type { Bg3dModelAtomicImportDispositionV12 } from "./bg3d-model-library";
import type { StudioBg3dInplaceToolsContext } from "./studio-bg3d-inplace-tools-context";
import { readStudioBg3dModelCacheEntry, resolveStudioBg3dMaterialBackend, studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { measureBg3dObjectSize } from "../workspace/background-3d-model";
import type { Object3D } from "three";

function isSourceHash(value: string): value is `sha256:${string}` {
  return /^sha256:[a-f0-9]{64}$/u.test(value);
}

/** 캐시 정규화 배율이 아니라 배치된 모델의 실제 외곽 길이를 비교한다. */
function resolveInplaceDisplayScale(
  originalScale: readonly [number, number, number], originalRoot: Object3D, derivativeRoot: Object3D,
): [number, number, number] {
  // 캐시 루트는 정규화·회전·하위 변환을 포함한다. 바깥 인스턴스의 축별 배율을
  // 반영한 가장 긴 변으로 비교하고, 균일 보정으로 기존 비균일 배율의 비율은 유지한다.
  const displayedExtent = (root: Object3D) => Math.max(...measureBg3dObjectSize(root)
    .map((size, axis) => size * Math.abs(originalScale[axis]!)));
  const before = displayedExtent(originalRoot), after = displayedExtent(derivativeRoot);
  const scale = originalScale.map(value => value * before / after) as [number, number, number];
  if (!Number.isFinite(before) || !Number.isFinite(after) || before <= 0 || after <= 0
    || scale.some(value => !Number.isFinite(value) || value < 0.001 || value > 1000)) {
    throw new Scene3dInplaceError("unsupported", "원래 크기를 보존할 수 없어 모델 교체를 중단했어요.");
  }
  return scale;
}

/** Existing SQLite/OPFS CAS + exact-disposition compensation. No new persistence authority. */
export async function prepareStudioBg3dInplaceDerivative(
  getContext: () => StudioBg3dInplaceToolsContext,
  selected: Scene3dInplaceSelection,
  artifact: SpecialistArtifact,
  commandId: string,
  assertCurrent: () => void,
  signal?: AbortSignal,
): Promise<Scene3dInplacePrepared> {
  assertCurrent();
  const ctx = getContext();
  const session = ctx.session!;
  const originalModel = ctx.live.current.customModels.find(
    ({ id }) => id === selected.entityId,
  )!;
  const backend = resolveStudioBg3dMaterialBackend(ctx), renderer = ctx.renderer, isMaterialBackendCurrent = ctx.isMaterialBackendCurrent;
  const assertRuntimeCurrent = () => {
    assertCurrent();
    const live = getContext();
    if (isMaterialBackendCurrent?.() === false || live.renderer !== renderer || resolveStudioBg3dMaterialBackend(live) !== backend)
      throw new Scene3dInplaceError("stale", "모델 캐시가 갱신되어 이전 결과를 적용하지 않았어요.");
  };
  const originalEntry = readStudioBg3dModelCacheEntry(ctx.cache, originalModel.modelId, backend)!;
  const library = await loadStudioBg3dModelLibraryModule();
  assertRuntimeCurrent();
  if (originalEntry.record.id !== originalModel.modelId || !isSourceHash(originalEntry.record.contentHash)) {
    throw new Scene3dInplaceError("stale", "선택 모델의 저장 원본 연결이 달라 파생본을 만들지 않았어요.");
  }
  // 서비스 내 가공은 유지한다. 파생본의 파일 제한은 실제 저장/카탈로그 권위에서 이어받는다.
  const provenance = await resolveStudioBg3dModelExportProvenance(originalEntry.record, { signal, assertCurrent: assertRuntimeCurrent });
  assertRuntimeCurrent();
  const policy = deriveStudioBg3dSessionGlbValidationPolicy(
    ctx.live.current.document,
    ctx.quality,
  );
  let disposition: Bg3dModelAtomicImportDispositionV12 | undefined;
  let ownedEntry: StudioBg3dModelRootCacheEntry | undefined;
  let committed = false;
  let rolledBack = false;
  const rollback = async () => {
    if (committed || rolledBack) return;
    rolledBack = true;
    // Only the private staging cache is ours. Shared source resources stay alive for Undo/Redo.
    let disposalFailed = false;
    try {
      ownedEntry?.dispose();
    } catch {
      disposalFailed = true;
    }
    // A staged row may have been adopted after a modal/session change. Prefer a retained
    // artifact over deleting bytes referenced by a newer scene or another cache owner.
    if (disposition?.created.length) {
      const current = getContext();
      const adopted = !current.isSessionCurrent(session) || disposition.created.some(({ id }) =>
        [...current.cache.values()].some((entry) => entry.record.id === id) || current.attachments.has(id) || current.live.current.customModels.some((model) => model.modelId === id));
      if (adopted) throw new Scene3dInplaceError("persistence", "원본은 유지했어요. 새 장면이 참조할 수 있는 파생본은 삭제하지 않고 보관함에 남겼어요.");
    }
    const compensated =
      !disposition ||
      (await library.compensateImportedBg3dModelsIfCreationMatchesV12(
        disposition,
      ));
    if (!compensated)
      throw new Scene3dInplaceError(
        "persistence",
        "원본과 장면은 유지했어요. 다른 저장 작업이 있어 임시 파생본을 보관함에 남겼어요.",
      );
    if (disposalFailed)
      throw new Scene3dInplaceError(
        "persistence",
        "원본과 장면은 유지했지만 임시 렌더 자원 해제를 확인하지 못했어요.",
      );
  };
  try {
    disposition =
      await library.importVerifiedBg3dModelsAtomicallyWithDispositionV12(
        [
          {
            file: new File([artifact.bytes], artifact.name, {
              type: "model/gltf-binary",
            }),
            rights: originalEntry.record.rights,
            expectedSha256: artifact.sha256,
            sourceReceipt: {
              sourceRecordId: originalEntry.record.id,
              sourceContentHash: originalEntry.record.contentHash,
              sourceRestrictionFingerprint: fingerprintStudioBg3dModelSourceRestriction(provenance.sourceRestriction),
            },
          },
        ],
        {
          executionBackend: "worker",
          profile: policy.profile,
          budgets: policy.budgets,
          signal,
        },
      );
    assertRuntimeCurrent();
    const record = disposition.records[0];
    if (
      !record ||
      record.contentHash !== artifact.sha256 ||
      record.byteSize !== artifact.bytes.length
    )
      throw new Scene3dInplaceError(
        "invalid-result",
        "저장된 파생본을 검증하지 못했어요.",
      );
    const baseAttachment =
      ctx.attachments.get(record.id) ??
      library.createStudioBg3dModelAttachment(record);
    const sourceWorkflow = parseStudioGeneric3dWorkflowMetadata(
      ctx.attachments.get(originalModel.modelId),
    );
    const derivativeClassification =
      ctx.genericModelClassifications?.get(originalModel.modelId) ??
      sourceWorkflow?.classification ??
      null;
    const derivativeSourceFormat =
      ctx.genericModelSourceFormats?.get(originalModel.modelId) ??
      sourceWorkflow?.sourceFormat ??
      null;
    const attachment =
      derivativeClassification || derivativeSourceFormat
        ? withStudioGeneric3dWorkflowMetadata(baseAttachment, {
            classification: derivativeClassification,
            sourceFormat: derivativeSourceFormat,
          })
        : baseAttachment;
    const beforeModels = ctx.live.current.customModels;
    const unaffectedModels = beforeModels.filter(
      ({ id }) => id !== selected.entityId,
    );
    const stagedCache = new Map(ctx.cache);
    const entry = await admitAndCacheStudioBg3dModel({
      record,
      document: ctx.live.current.document,
      quality: ctx.quality,
      cumulativeUsedBytes: calculateStudioBg3dPlacedModelBytes(
        unaffectedModels,
        ctx.attachments,
      ),
      renderer,
      materialBackend: backend,
      cache: stagedCache,
      pending: new Map(),
      isActive: () => {
        try {
          assertRuntimeCurrent();
          return true;
        } catch {
          return false;
        }
      },
      signal,
      onCacheEntryCreated: (_id, value) => {
        ownedEntry = value;
      },
    });
    assertRuntimeCurrent();
    if (
      entry.metrics.animations ||
      entry.metrics.skins ||
      entry.metrics.morphTargets
    )
      throw new Scene3dInplaceError(
        "unsupported",
        "변형된 리깅 결과는 정적 모델에 적용할 수 없어요.",
      );
    const scale = resolveInplaceDisplayScale(originalModel.scale, originalEntry.root, entry.root);
    return {
      rollback,
      async commit() {
        if (committed || rolledBack)
          throw new Scene3dInplaceError("stale", "종료된 적용 작업이에요.");
        const mutation =
          await studioBg3dModalOperationCoordinator.runSceneMutation(
            session,
            async (lease) => {
              lease.throwIfRevoked();
              assertRuntimeCurrent();
              await assertStudioBg3dModelExportReceiptCurrent(provenance);
              lease.throwIfRevoked();
              assertRuntimeCurrent();
              const persisted = await library.getStoredBg3dModelV12(record.id, {
                signal: lease.signal,
              });
              lease.throwIfRevoked();
              assertRuntimeCurrent();
              if (
                !persisted ||
                persisted.contentHash !== record.contentHash ||
                persisted.byteSize !== record.byteSize ||
                fingerprintStudioBg3dModelSourceRestriction(readStudioBg3dEffectiveModelSourceRestriction(persisted))
                  !== fingerprintStudioBg3dModelSourceRestriction(readStudioBg3dEffectiveModelSourceRestriction(record))
              )
                throw new Scene3dInplaceError(
                  "persistence",
                  "파생본 저장을 다시 확인하지 못해 장면을 변경하지 않았어요.",
                );
              return persisted;
            },
            (persisted) => {
              assertRuntimeCurrent();
              const liveContext = getContext();
              const live = liveContext.live.current;
              if (
                liveContext.cache.has(studioBg3dModelCacheKey(record.id, backend)) &&
                readStudioBg3dModelCacheEntry(liveContext.cache, record.id, backend) !== entry
              )
                throw new Scene3dInplaceError(
                  "stale",
                  "모델 캐시가 갱신되어 이전 결과를 적용하지 않았어요.",
                );
              const nextAttachments = new Map(liveContext.attachments);
              const nextStorageIds = new Map(liveContext.storageIds);
              if (
                !bindModelAttachment(
                  {
                    attachmentByStorageModelId: nextAttachments,
                    storageModelIdByAttachmentId: nextStorageIds,
                  },
                  persisted,
                  attachment,
                )
              )
                throw new Scene3dInplaceError(
                  "invalid-result",
                  "자산 참조를 연결하지 못했어요.",
                );
              const models = live.customModels.map((model) => {
                if (model.id !== selected.entityId) return model;
                const edited = { ...model, modelId: record.id, scale };
                // 같은 원본을 다시 연결할 때만 자동 배치 표시를 유지한다.
                if (record.contentHash !== originalEntry.record.contentHash) delete edited.stagePlacement;
                return edited;
              });
              assertStudioBg3dModelAttachmentAdmission({
                models,
                attachments: nextAttachments,
                candidateAttachments: [],
                maximumAttachments: STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
                maximumCumulativeBytes:
                  live.document.budgets.complexity.maxModelBytes,
              });
              const projection = tryAdaptStudioBg3dRuntimeToDocument({
                primitives: live.primitives,
                customModels: models,
                attachmentByStorageModelId: nextAttachments,
                baseDocument: live.document,
              });
              if (
                !projection.ok ||
                projection.value.diagnostics.length ||
                projection.value.omittedDiagnosticCount ||
                projection.value.counts.droppedPrimitives ||
                projection.value.counts.droppedCustomModels
              ) {
                throw new Scene3dInplaceError(
                  "invalid-result",
                  "저장 가능한 장면으로 변환할 수 없어 결과를 적용하지 않았어요.",
                );
              }
              const before = createStudioBg3dHistorySnapshot(live);
              // 재개방한 장면의 노드에도 이전 첨부와 배치 표시가 남지 않도록 이력과 정본을 함께 갱신한다.
              const document = projection.value.document;
              liveContext.commitHistory(
                live.primitives,
                models,
                document,
                before,
                {
                  commandId,
                  label: "Apply 3D asset derivative",
                  source: "inspector",
                },
              );
              liveContext.attachments.set(record.id, attachment);
              liveContext.storageIds.set(attachment.id, record.id);
              liveContext.cache.set(studioBg3dModelCacheKey(record.id, backend), entry);
              liveContext.replace({ customModels: models, document });
              committed = true;
              // UI notification is not the commit authority and cannot roll back a completed transaction.
              try {
                if (derivativeClassification) {
                  liveContext.setGenericModelClassifications?.((previous) =>
                    mergeStudioGeneric3dWorkflowMaps(
                      previous,
                      new Map([[record.id, derivativeClassification]]),
                    ),
                  );
                }
                if (derivativeSourceFormat) {
                  liveContext.setGenericModelSourceFormats?.((previous) =>
                    mergeStudioGeneric3dWorkflowMaps(
                      previous,
                      new Map([[record.id, derivativeSourceFormat]]),
                    ),
                  );
                }
                liveContext.notify();
              } catch {
                /* React will read the committed live snapshot on its next render. */
              }
            },
          );
        if (mutation.status !== "committed")
          throw new Scene3dInplaceError(
            "stale",
            "닫히거나 교체된 장면에 결과를 적용하지 않았어요.",
          );
        const refreshedContext = getContext();
        if (refreshedContext.refreshLibrary) {
          try {
            await refreshedContext.refreshLibrary(() => {
              const latest = getContext();
              if (
                !latest.isSessionCurrent(session) ||
                latest.isMaterialBackendCurrent?.() === false ||
                latest.renderer !== renderer ||
                resolveStudioBg3dMaterialBackend(latest) !== backend
              ) {
                throw new Scene3dInplaceError(
                  "stale",
                  "세션이 바뀌어 모델 보관함 갱신을 건너뛰었어요.",
                );
              }
            });
          } catch {
            /* 커밋 완료 후 보관함 목록 갱신 실패가 커밋 결과를 되돌리지는 않는다. */
          }
        }
      },
    };
  } catch (error) {
    await rollback();
    throw error;
  }
}
