/** 보관함의 실제 GLB를 임시 캐시에 준비하고, 검증된 모든 표면을 한 장면 명령으로 교체한다. */
import { createStudioBg3dModelAttachment, type Bg3dVerifiedStoredRecord } from "./bg3d-model-library";
import { assertStudioBg3dMaterialEditorCurrent, commitStudioBg3dMaterialPlan, readStudioBg3dMaterialEditorScene,
  type StudioBg3dMaterialEditorContext } from "./studio-bg3d-material-editor-controller";
import { planStudioBg3dMaterialEdit } from "./studio-bg3d-material-editing-plan";
import { loadStudioBg3dMaterialImages } from "./studio-bg3d-material-images";
import { admitAndCacheStudioBg3dModel, attachmentMatchesRecord, bindModelAttachment,
  type StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import { assertStudioBg3dModelAttachmentAdmission, totalStudioBg3dModelAttachmentBytes } from "./studio-bg3d-model-placement-admission";
import { readStudioBg3dModelCacheEntry, studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { readStudioBg3dEffectiveModelSourceRestriction } from "./studio-bg3d-model-source-restriction";
import { STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS } from "./studio-bg3d-scene-document";
import { deriveStudioBg3dSessionGlbValidationPolicy } from "./studio-bg3d-session-glb-policy";
import type { StudioBg3dResolvedDeviceQuality } from "./studio-bg3d-device-quality";
import type { StudioBg3dKtx2Renderer } from "./studio-bg3d-ktx2-renderer-runtime";
import type { StudioBg3dMaterialLibraryOperation, StudioBg3dPersonalMaterialSource } from "./studio-bg3d-material-library-repository";
import type { StudioBg3dModelAttachment } from "./studio-bg3d-scene-document-types";

export interface StudioBg3dMaterialLibraryRuntime {
  readonly renderer: StudioBg3dKtx2Renderer | null;
  readonly quality: StudioBg3dResolvedDeviceQuality;
  readonly cache: Map<string, StudioBg3dModelRootCacheEntry>;
  readonly attachments: Map<string, StudioBg3dModelAttachment>;
  readonly storageIds: Map<string, string>;
  notify(): void;
  refreshLibrary?(assertCurrent: () => void): Promise<void>;
}

function freshId(context: StudioBg3dMaterialEditorContext): string {
  const ids = new Set(context.live.current.document.materialEditing?.definitions.map(value => value.id));
  let index = 1; while (ids.has(`local:${index}`)) index += 1;
  return `local:${index}`;
}
function sharesOrigin(left: Bg3dVerifiedStoredRecord, right: Bg3dVerifiedStoredRecord): boolean {
  const a = readStudioBg3dEffectiveModelSourceRestriction(left), b = readStudioBg3dEffectiveModelSourceRestriction(right);
  if (a.modelFileExport !== b.modelFileExport) return false;
  if (a.origin || b.origin) return JSON.stringify(a.origin) === JSON.stringify(b.origin);
  return (a.parent?.recordId === right.id && a.parent.sha256 === right.contentHash)
    || (b.parent?.recordId === left.id && b.parent.sha256 === left.contentHash)
    || Boolean(a.parent && b.parent && JSON.stringify(a.parent) === JSON.stringify(b.parent));
}

export async function applyStudioBg3dPersonalMaterial(
  context: StudioBg3dMaterialEditorContext, runtime: StudioBg3dMaterialLibraryRuntime,
  source: StudioBg3dPersonalMaterialSource, operation: StudioBg3dMaterialLibraryOperation = {},
): Promise<void> {
  const revision = context.live.current.revision, session = context.sessionKey;
  const assertCurrent = () => {
    operation.signal?.throwIfAborted(); operation.assertCurrent?.();
    assertStudioBg3dMaterialEditorCurrent(context, revision, session);
    if (runtime.cache !== context.cache || runtime.attachments !== context.attachments)
      throw new Error("모델 원본의 소유자가 바뀌어 재질을 적용하지 않았어요.");
  };
  assertCurrent();
  const scene = readStudioBg3dMaterialEditorScene(context);
  if (scene.missingSources) throw new Error("현재 장면의 원본 재질을 모두 불러온 뒤 적용해 주세요.");
  const { record, entry } = source;
  if (!attachmentMatchesRecord(entry.source.attachment, record) || entry.definition.source.attachmentHash !== record.contentHash)
    throw new Error("개인 재질과 원본 모델의 연결이 달라 적용하지 않았어요.");
  const sameHash = scene.document.attachments.find(attachment => attachment.hash === record.contentHash);
  if (sameHash && !attachmentMatchesRecord(sameHash, record)) throw new Error("같은 원본에 다른 이용 권리가 있어 재질을 적용하지 않았어요.");
  let renderRecord = record;
  const boundId = sameHash && runtime.storageIds.get(sameHash.id);
  if (sameHash && (!boundId || runtime.attachments.get(boundId)?.id !== sameHash.id))
    throw new Error("기존 원본의 저장소 연결이 달라 재질을 적용하지 않았어요.");
  if (sameHash && boundId && boundId !== record.id) {
    const alias = readStudioBg3dModelCacheEntry(runtime.cache, boundId, context.materialBackend);
    // 배포 source와 그 sourceReceipt 복사본만 공유한다. 같은 bytes라도 별도 출처의 권한을 가져다 쓰지 않는다.
    if (!alias || !attachmentMatchesRecord(sameHash, alias.record) || !sharesOrigin(record, alias.record))
      throw new Error("같은 바이트의 원본 출처가 달라 기존 장면 연결을 변경하지 않았어요.");
    renderRecord = alias.record;
  }
  const storageId = renderRecord.id, existing = runtime.attachments.get(storageId);
  if (existing && !attachmentMatchesRecord(existing, renderRecord)) throw new Error("장면에 연결된 원본의 이용 권리가 달라요.");
  const attachment = existing ?? sameHash ?? createStudioBg3dModelAttachment(record);
  const stagedBindings = { attachmentByStorageModelId: new Map(runtime.attachments), storageModelIdByAttachmentId: new Map(runtime.storageIds) };
  if (!bindModelAttachment(stagedBindings, renderRecord, attachment)) throw new Error("개인 재질 원본의 장면 연결이 겹쳐 적용하지 않았어요.");
  const attachments = sameHash ? scene.document.attachments : [...scene.document.attachments, attachment];
  const policy = deriveStudioBg3dSessionGlbValidationPolicy(scene.document, runtime.quality);
  assertStudioBg3dModelAttachmentAdmission({ models: scene.live.customModels, attachments: runtime.attachments,
    candidateAttachments: attachments, maximumAttachments: STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
    maximumCumulativeBytes: policy.budgets[policy.profile].complexity.maxModelBytes });
  const stagedCache = new Map(runtime.cache), cacheKey = studioBg3dModelCacheKey(storageId, context.materialBackend);
  const beforeCache = runtime.cache.get(cacheKey), beforeStorageId = runtime.storageIds.get(attachment.id);
  let owned: StudioBg3dModelRootCacheEntry | undefined, installed = false, committed = false;
  try {
    if (entry.definition.image) {
      const decoded = await loadStudioBg3dMaterialImages({ version: 1, definitions: [entry.definition] });
      decoded.dispose(); assertCurrent();
    }
    const admitted = await admitAndCacheStudioBg3dModel({ record: renderRecord, document: scene.document, quality: runtime.quality,
      cumulativeUsedBytes: totalStudioBg3dModelAttachmentBytes(attachments.filter(value => value.hash !== record.contentHash)),
      renderer: runtime.renderer, materialBackend: context.materialBackend, cache: stagedCache, pending: new Map(),
      isActive: () => { try { assertCurrent(); return true; } catch { return false; } }, signal: operation.signal,
      onCacheEntryCreated: (_id, value) => { owned = value; } });
    assertCurrent();
    if (!attachmentMatchesRecord(attachment, admitted.record) || runtime.cache.get(cacheKey) !== beforeCache
      || runtime.attachments.get(storageId) !== existing || runtime.storageIds.get(attachment.id) !== beforeStorageId)
      throw new Error("준비하는 동안 원본 캐시가 바뀌어 재질을 적용하지 않았어요.");
    const sources = new Map(scene.sources); sources.set(record.contentHash, admitted.root);
    const plan = planStudioBg3dMaterialEdit({ ...scene.document, attachments }, sources,
      { type: "paint-selection", nodeIds: [...context.selectedIds], material: { ...entry.definition, id: freshId(context) } });
    assertCurrent();
    // 이 지점부터 await가 없다. 실패 시 우리 작업이 설치한 정확한 binding/cache만 복구한다.
    runtime.cache.set(cacheKey, admitted); runtime.attachments.set(storageId, attachment); runtime.storageIds.set(attachment.id, storageId); installed = true;
    commitStudioBg3dMaterialPlan(context, scene, { ...plan, label: "개인 재질을 선택 모델 전체에 적용" }, "library", session);
    committed = true; runtime.notify();
  } finally {
    if (!committed) {
      if (installed) {
        if (runtime.cache.get(cacheKey) === stagedCache.get(cacheKey)) {
          if (beforeCache) runtime.cache.set(cacheKey, beforeCache); else runtime.cache.delete(cacheKey);
        }
        if (runtime.attachments.get(storageId) === attachment) {
          if (existing) runtime.attachments.set(storageId, existing); else runtime.attachments.delete(storageId);
        }
        if (runtime.storageIds.get(attachment.id) === storageId) {
          if (beforeStorageId) runtime.storageIds.set(attachment.id, beforeStorageId); else runtime.storageIds.delete(attachment.id);
        }
      }
      // 다른 작업에 채택된 자원은 해제하지 않는다. 원본 캐시와 이전 프로젝트 자료는 항상 보존한다.
      if (owned && readStudioBg3dModelCacheEntry(runtime.cache, storageId, context.materialBackend) !== owned) owned.dispose();
    }
  }
}
